import { assetResponse } from './assets.js'
import { clamp, wrap, RAD } from './geo.js'

export const W = 1440
export const H = 720
const SIZE = W * H
const MISSING = -32768
export const layers = {
  flow: {
    title: '海流速度', short: '流速', unit: 'm/s', digits: 2,
    colors: ['244ab5', '108df4', '12dce6', '67f2ad', 'ffdd64', 'ff6745'],
    ticks: [0, 0.3, 0.6, 0.9, 1.2, 1.5],
  },
  heat: {
    title: '海表温度', short: '水温', unit: '°C', digits: 2,
    colors: ['4235a8', '1d85e2', '1acdc0', 'f1e778', 'ff8b3c', 'df324b'],
    ticks: [-2, 4.8, 11.6, 18.4, 25.2, 32],
  },
  salt: {
    title: '海表盐度', short: '盐度', unit: 'PSU', digits: 2,
    colors: ['202e92', '2f84e3', '4de4d3', 'fff4b2', 'f59c73', 'b73779'],
    ticks: [30, 31.5, 33, 34.5, 36, 37.5],
  },
}

export function fraction(layer, value) {
  const { ticks } = layers[layer]
  return clamp((value - ticks[0]) / (ticks[ticks.length - 1] - ticks[0]), 0, 1)
}

export function indexAt({ lon, lat }) {
  const x = Math.floor((wrap(lon) + 180) * 4) % W
  const y = clamp(Math.floor((90 - lat) * 4), 0, H - 1)
  return y * W + x
}

const directions = ['北', '东北', '东', '东南', '南', '西南', '西', '西北']
export function bearing(u, v) {
  if (u == null || v == null || (!u && !v)) return null
  return (Math.atan2(u, v) / RAD + 360) % 360
}

export function direction({ angle, flow }) {
  if (flow == null) return '缺测'
  if (angle == null) return '静止'
  return '向' + directions[Math.round(angle / 45) % 8] + ' ' + (Math.round(angle) % 360) + '°'
}

export function sample(grid, position, onLand) {
  const j = indexAt(position)
  const i = j * 3
  const land = onLand(position)
  const { data, salt } = grid
  const valid = !land && data[i] !== MISSING && data[i + 1] !== MISSING
  const u = valid ? data[i] / 1000 : null
  const v = valid ? data[i + 1] / 1000 : null
  return {
    ...position, land, u, v, angle: bearing(u, v),
    flow: valid ? Math.hypot(u, v) : null,
    heat: !land && data[i + 2] !== MISSING ? data[i + 2] / 100 : null,
    salt: !land && salt && salt[j] !== MISSING ? salt[j] / 100 : null,
  }
}

export function hasData(p) {
  return p.flow != null || p.heat != null || p.salt != null
}

// Zero means missing for each scalar independently. Valid values occupy 1–255.
// Displacements and speeds are computed once per grid, outside the frame loop.
export function prepare({ data, salt }) {
  const pixels = new Uint8Array(SIZE * 4)
  const wet = new Uint32Array(SIZE)
  const stepX = new Float32Array(SIZE)
  const stepY = new Float32Array(SIZE)
  let count = 0
  for (let row = 0; row < H; row++) {
    const scale = 1 / Math.max(0.35, Math.sin((row + 0.5) * Math.PI / H))
    for (let j = row * W, end = j + W; j < end; j++) {
      const i = 3 * j
      const u = data[i], v = data[i + 1], t = data[i + 2]
      if (u !== MISSING && v !== MISSING) {
        wet[count++] = j
        const speed = Math.sqrt(u * u + v * v) / 1000
        const f = 0.00082 / Math.sqrt(0.025 + speed)
        stepX[j] = u * f * scale
        stepY[j] = -v * f
        pixels[j * 4] = 1 + Math.round(fraction('flow', speed) * 254)
      }
      if (t !== MISSING) pixels[j * 4 + 1] = 1 + Math.round(fraction('heat', t / 100) * 254)
      if (salt && salt[j] !== MISSING) pixels[j * 4 + 2] = 1 + Math.round(fraction('salt', salt[j] / 100) * 254)
      pixels[j * 4 + 3] = 255
    }
  }
  if (!count) throw new Error('预报中没有有效海流向量')
  return { pixels, wet: wet.subarray(0, count), stepX, stepY }
}

function parseTime(value) {
  const iso = value.replace(/ +/g, ' ').replace(' UTC', ':00.000Z').replace(' ', 'T')
  const date = new Date(iso)
  if (!Number.isFinite(date.getTime()) || date.toISOString() !== iso) throw new Error('预报时间无效')
  return date.getTime()
}

export function manifest(meta) {
  const frames = meta.frames ?? [meta]
  if (!Array.isArray(frames) || !frames.length) throw new Error('预报目录为空')
  const files = new Set()
  const cycle = meta.cycle ? parseTime(meta.cycle) : null
  let previous = -Infinity
  for (const frame of frames) {
    if (!/^[\w.-]+\.bin$/.test(frame.file) || (frame.salt && !/^[\w.-]+\.bin$/.test(frame.salt)) ||
        files.has(frame.file) || !/^\d{4}-\d\d-\d\d +\d\d:\d\d UTC$/.test(frame.time) ||
        !/^https:\/\/nomads\.ncep\.noaa\.gov\//.test(frame.url)) {
      throw new Error('预报目录格式有误')
    }
    const stamp = parseTime(frame.time)
    if (stamp <= previous) throw new Error('预报时刻必须按时间先后排列')
    if (cycle != null && (!Number.isInteger(frame.hour) || frame.hour < 0 ||
        stamp !== cycle + frame.hour * 3600000)) {
      throw new Error('预报时刻与起报时间不一致')
    }
    previous = stamp
    files.add(frame.file)
    frame.time = frame.time.replace(/ +/g, ' ')
  }
  const initial = frames.findIndex(f => f.file === meta.file)
  if (initial < 0) throw new Error('缺少默认预报时刻')
  return { frames, cycle: meta.cycle, initial }
}

async function binary(file, expected, digest, signal) {
  const response = await assetResponse(file, { signal })
  if (!response.ok) throw new Error(file + ' 加载失败（' + response.status + '）')
  const buffer = await response.arrayBuffer()
  if (buffer.byteLength !== expected * 2) throw new Error(file + ' 长度不正确')
  if (digest && globalThis.crypto?.subtle) {
    const hash = await crypto.subtle.digest('SHA-256', buffer)
    const hex = Array.from(new Uint8Array(hash), n => n.toString(16).padStart(2, '0')).join('')
    if (hex !== digest) throw new Error(file + ' 校验失败')
  }
  // The file format is always little-endian.
  if (new Uint8Array(new Uint16Array([1]).buffer)[0] === 1) return new Int16Array(buffer)
  const view = new DataView(buffer)
  return Int16Array.from({ length: expected }, (_, i) => view.getInt16(2 * i, true))
}

export async function loadGrid(frame, signal) {
  const [data, salt] = await Promise.all([
    binary(frame.file, SIZE * 3, frame.sha256, signal),
    frame.salt ? binary(frame.salt, SIZE, frame.saltSha256, signal) : null,
  ])
  return { data, salt }
}
