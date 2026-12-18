// Equirectangular 2D fallback for classroom machines without WebGL 2.
// Positions, velocity, palettes, forecast selection and sampling match the globe.
import { W, H, layers } from './field.js'
import { clamp, flatScale } from './geo.js'
import { paths } from './routes.js'

function buffer() {
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  return canvas.getContext('2d')
}

function palette(layer) {
  const stops = layers[layer].colors.map(c => c.match(/../g).map(s => parseInt(s, 16)))
  return Array.from({ length: 256 }, (_, i) => {
    if (!i) return [5, 18, 34]
    const value = (i - 1) / 254
    const t = value * 5
    const k = Math.min(4, Math.floor(t))
    return stops[k].map((channel, j) => {
      const color = channel + (stops[k + 1][j] - channel) * (t - k)
      return layer === 'flow' ? [3, 15, 36][j] + color * (.29 + .45 * value) : color * .88
    })
  })
}

export function createFlatMap(canvas, land, initial) {
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('浏览器无法初始化地图画布')
  const terrain = buffer()
  terrain.drawImage(land, 0, 0, W, H)
  const coast = terrain.getImageData(0, 0, W, H).data
  const base = buffer(), trails = buffer()
  const colors = palette('flow')
  const inks = Array.from({ length: 16 }, (_, i) =>
    'rgb(' + colors[1 + i * 16].map(v => Math.round(clamp(v * 1.5 + 92, 0, 255))).join(',') + ')')
  const count = 7800
  const xs = new Float32Array(count), ys = new Float32Array(count), age = new Float32Array(count)
  let field, route, cached = '', ratio

  function buildMap(view) {
    const image = base.createImageData(W, H)
    const { data } = image
    const ramp = palette(view.layer)
    const channel = ['flow', 'heat', 'salt'].indexOf(view.layer)
    for (let i = 0; i < data.length; i += 4) {
      const c = ramp[field.pixels[i + channel]]
      const shade = (coast[i + 1] - 207) * .74
      const mask = coast[i] / 255
      data[i] = c[0] * (1 - mask) + mask * (44 + shade)
      data[i + 1] = c[1] * (1 - mask) + mask * (63 + shade)
      data[i + 2] = c[2] * (1 - mask) + mask * (83 + shade)
      data[i + 3] = 255
    }
    base.putImageData(image, 0, 0)
    if (view.lines) {
      base.fillStyle = '#afdef51f'
      for (let i = 0; i < W; i += 60) base.fillRect(i, 0, 1.5, H)
      for (let j = 0; j < H; j += 60) base.fillRect(0, j, W, 1.5)
    }
    if (route) {
      base.lineJoin = base.lineCap = 'round'
      base.beginPath()
      for (const offset of [-W, 0, W]) {
        paths[route].forEach(([lon, lat], i) => {
          const x = (lon + 180) * 4 + offset, y = (90 - lat) * 4
          if (i === 0) base.moveTo(x, y)
          else base.lineTo(x, y)
        })
      }
      base.strokeStyle = '#94fbff60'
      base.lineWidth = 26
      base.stroke()
      base.strokeStyle = '#2398a8ad'
      base.lineWidth = 21
      base.stroke()
    }
    cached = view.layer + view.lines + route
  }

  function step(dt) {
    const { pixels, wet, stepX, stepY } = field
    trails.globalCompositeOperation = 'destination-out'
    trails.fillStyle = 'rgba(0,0,0,' + (1 - Math.pow(.91, dt)) + ')'
    trails.fillRect(0, 0, W, H)
    trails.globalCompositeOperation = 'source-over'
    const strokes = inks.map(() => new Path2D())
    for (let i = 0; i < count; i++) {
      if (age[i] <= 0) {
        const j = wet[Math.floor(Math.random() * wet.length)]
        xs[i] = j % W + Math.random()
        ys[i] = Math.floor(j / W) + Math.random()
        age[i] = 25 + Math.random() * 50
      }
      const x = xs[i], y = ys[i]
      const j = Math.floor(y) * W + Math.floor(x)
      if (!pixels[j * 4] || coast[j * 4] > 128) {
        age[i] = 0
        continue
      }
      const nx = x + stepX[j] * dt, ny = y + stepY[j] * dt
      const path = strokes[pixels[j * 4] >> 4]
      path.moveTo(x, y)
      path.lineTo(nx, ny)
      xs[i] = (nx + W) % W
      ys[i] = ny
      age[i] = ny < 0 || ny >= H ? 0 : age[i] - dt
    }
    trails.lineCap = 'round'
    for (const [index, path] of strokes.entries()) {
      trails.lineWidth = .9 + index * .055
      trails.strokeStyle = inks[index]
      trails.stroke(path)
    }
  }

  function setField(next) {
    field = next
    cached = ''
    age.fill(0)
    trails.clearRect(0, 0, W, H)
    for (let i = 0; i < 7; i++) step(1.5)
  }

  function render(view) {
    if (cached !== view.layer + view.lines + route) buildMap(view)
    ratio = Math.min(2, devicePixelRatio || 1)
    const width = Math.round(view.width * ratio), height = Math.round(view.height * ratio)
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width
      canvas.height = height
    }
    const scale = flatScale(view)
    const left = view.cx - (180 + view.lon) * scale
    const top = view.cy - (90 - view.lat) * scale
    const w = 360 * scale, h = 180 * scale
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
    ctx.clearRect(0, 0, view.width, view.height)
    ctx.save()
    ctx.beginPath()
    ctx.rect(view.cx - w / 2, top, w, h)
    ctx.clip()
    for (const x of [left - w, left, left + w]) {
      if (x >= view.width || x + w < 0) continue
      ctx.globalAlpha = 1
      ctx.drawImage(base.canvas, x, top, w, h)
      ctx.globalAlpha = view.layer === 'flow' ? .95 : .44
      ctx.drawImage(trails.canvas, x, top, w, h)
    }
    ctx.restore()
  }

  setField(initial)
  return { render, setField, step, focus: name => { route = name }, restore: () => setField(field) }
}
