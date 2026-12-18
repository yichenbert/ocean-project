import { clamp, coordinates } from './geo.js'
import { hasData, layers } from './field.js'

const $ = id => document.getElementById(id)
const label = ['A', 'B']
const colors = ['#ffda80', '#5be6df']

export function csv(rows) {
  const header = ['预报有效时间 (UTC)', '点位', '经度 (°E)', '纬度 (°N)', '距 A (km)',
    'U (m/s)', 'V (m/s)', '流速 (m/s)', '流向 (°)', '海表温度 (°C)', '海表盐度 (PSU)', '状态']
  const number = (n, digits) => n == null ? '' : n.toFixed(digits)
  const lines = rows.map(({ time, name, p }) => [
    time, name, number(p.lon, 6), number(p.lat, 6), number(p.km, 3), number(p.u, 3), number(p.v, 3),
    number(p.flow, 4), number(p.angle, 2), number(p.heat, 2), number(p.salt, 2),
    p.land ? '陆地' : hasData(p) ? '有效' : '缺测',
  ])
  return [header, ...lines].map(fields => fields.join(',')).join('\r\n') + '\r\n'
}

export function download(rows, kind) {
  const file = new Blob(['\ufeff', csv(rows)], { type: 'text/csv;charset=utf-8' })
  const link = document.createElement('a')
  link.href = URL.createObjectURL(file)
  link.download = '海流图谱-' + kind + '-' + rows[0].time.slice(0, 13).replace(' ', '-') + '.csv'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}

export function stations(points, frame) {
  return points.map((p, i) => ({ p, name: label[i], time: frame.time }))
}

function displayValue(point, layer) {
  if (point.land) return '陆地'
  if (point[layer] == null) return '缺测'
  return point[layer].toFixed(layers[layer].digits) + ' ' + layers[layer].unit
}

function utcHours(time) {
  return Date.parse(time.slice(0, 10) + 'T' + time.slice(11, 16) + ':00Z') / 3600000
}

function plot(rows, isTime, layer) {
  const n = rows.length
  const { unit } = layers[layer]
  const values = rows.flatMap(row => row.map(({ p }) => p[layer])).filter(v => v != null)
  if (!values.length) {
    $('plot').textContent = '当前指标暂无有效数据'
    return () => {}
  }
  const width = Math.max($('plot').clientWidth, 230)
  const left = 54, right = width - 24, top = 19, bottom = 180
  const positions = rows.map(row => isTime ? utcHours(row[0].time) : row[0].p.km)
  const span = positions[n - 1] - positions[0]
  const x = i => left + (right - left) * (positions[i] - positions[0]) / (span || 1)
  const low = Math.min(...values), high = Math.max(...values)
  const margin = Math.max(.02, (high - low) * .08)
  const min = layer === 'flow' ? Math.max(0, low - margin) : low - margin
  const max = high + margin
  const y = value => bottom - (bottom - top) * (value - min) / (max - min)
  const title = layers[layer].short + '范围 ' + low.toFixed(2) + ' 至 ' + high.toFixed(2) + ' ' + unit
  let svg = '<svg viewBox="0 0 ' + width + ' 218" role="img" aria-label="' + title + '">'
  for (let i = 0; i <= 4; i++) {
    const v = min + (max - min) * i / 4
    svg += '<path class="rule" d="M' + left + ' ' + y(v) + 'H' + right + '"/>' +
      '<text x="' + (left - 8) + '" y="' + (y(v) + 4) + '" text-anchor="end">' +
      v.toFixed(max - min < 1 ? 2 : 1) + '</text>'
  }
  const ticks = Math.min(n, width < 420 ? 3 : 5)
  for (let k = 0; k < ticks; k++) {
    const i = Math.round(k * (n - 1) / (ticks - 1))
    const { p, time } = rows[i][0]
    const tick = isTime
      ? time.slice(5, 10).replace('-', '/') + '</tspan><tspan x="' + x(i) + '" dy="14">' + time.slice(11, 16)
      : (i === 0 ? 'A · 0' : (i === n - 1 ? 'B · ' : '') + Math.round(p.km))
    svg += '<text x="' + x(i) + '" y="199" text-anchor="' + (i === n - 1 && !isTime ? 'end' : 'middle') + '"><tspan>' + tick + '</tspan></text>'
  }
  for (let j = 0; j < rows[0].length; j++) {
    const color = isTime ? colors[j] : colors[1]
    let path = '', dots = '', connected = false
    for (let i = 0; i < n; i++) {
      const v = rows[i][j].p[layer]
      if (v == null) {
        connected = false
        continue
      }
      path += (connected ? 'L' : 'M') + x(i) + ' ' + y(v)
      if (isTime || !connected || rows[i + 1]?.[j].p[layer] == null) {
        dots += '<circle cx="' + x(i) + '" cy="' + y(v) + '" r="3.4" fill="' + color + '"/>'
      }
      connected = true
    }
    svg += '<path d="' + path + '" fill="none" stroke="' + color + '" stroke-width="2" stroke-linejoin="round"/>' + dots
  }
  svg += '<path id="cursorLine" stroke="#c2d8ef" stroke-width="1.2" stroke-dasharray="3 3"/></svg>'
  $('plot').innerHTML = svg
  const select = e => {
    const bounds = $('plot').firstElementChild.getBoundingClientRect()
    const at = clamp((e.clientX - bounds.left) * width / bounds.width, left, right)
    let closest = 0
    for (let i = 1; i < n; i++) {
      if (Math.abs(x(i) - at) < Math.abs(x(closest) - at)) closest = i
    }
    $('scan').value = closest
    $('scan').oninput()
  }
  $('plot').onpointermove = select
  $('plot').onpointerdown = select
  return i => $('cursorLine').setAttribute('d', 'M' + x(i) + ' ' + top + 'V' + bottom)
}

export function createAnalysis() {
  const dialog = $('analysis')
  const scan = $('scan')
  const tabs = dialog.querySelector('.chart-tabs')
  let generation = 0

  function render(rows, isTime, currentLayer, currentIndex) {
    scan.hidden = false
    scan.max = rows.length - 1
    scan.value = currentIndex
    scan.setAttribute('aria-label', isTime ? '查看预报时刻' : '沿线取样位置')
    $('saveChart').disabled = false
    $('saveChart').onclick = () => download(rows.flat(), isTime ? '时次变化' : '沿线剖面')
    $('chartNote').textContent = isTime ? '横轴为 UTC，有效时刻之间的连线仅辅助读图。' : '横轴为距 A 点的球面距离（km）。陆地和缺测处断开。'
    tabs.replaceChildren()
    for (const id of Object.keys(layers)) {
      if (id === 'salt' && !rows.some(row => row.some(({ p }) => p.salt != null))) continue
      const button = document.createElement('button')
      button.textContent = layers[id].short + ' · ' + layers[id].unit
      button.onclick = () => draw(id)
      button.dataset.layer = id
      tabs.append(button)
    }

    function draw(layer) {
      currentLayer = layer
      for (const button of tabs.children) {
        const active = button.dataset.layer === layer
        button.classList.toggle('active', active)
        button.setAttribute('aria-pressed', String(active))
      }
      $('plot').onpointermove = $('plot').onpointerdown = null
      const updateCursor = plot(rows, isTime, layer)
      scan.oninput = () => {
        const i = +scan.value
        updateCursor(i)
        const { p, time } = rows[i][0]
        const caption = isTime ? time : p.km.toFixed(1) + ' km · ' + coordinates(p)
        const values = rows[i].map(({ p }, j) => '<b style="color:' + colors[isTime ? j : 1] + '">' +
          (isTime ? label[j] + ' ' : '') + displayValue(p, layer) + '</b>').join('')
        $('chartReadout').innerHTML = '<span>' + caption + '</span>' + values
        scan.setAttribute('aria-valuetext', $('chartReadout').textContent)
      }
      scan.oninput()
    }
    draw(tabs.querySelector('[data-layer="' + currentLayer + '"]') ? currentLayer : 'flow')
    const observer = new ResizeObserver(() => draw(currentLayer))
    observer.observe(tabs)
    dialog.addEventListener('close', () => observer.disconnect(), { once: true })
  }

  function open(isTime, context) {
    generation++
    $('chartTitle').textContent = isTime ? '预报时次变化' : 'A → B 沿线剖面'
    $('chartContext').textContent = context
    $('plot').textContent = '正在读取预报…'
    $('plot').onpointermove = $('plot').onpointerdown = null
    tabs.replaceChildren()
    $('chartReadout').textContent = $('chartNote').textContent = ''
    scan.hidden = true
    $('saveChart').disabled = true
    dialog.showModal()
    dialog.scrollTop = 0
    return generation
  }

  function profile(section, frame, layer, read) {
    open(false, frame.time + ' · 共 ' + section.samples.length + ' 个采样点')
    const rows = section.samples.map((coords, i) => [{
      name: i === 0 ? 'A' : i === section.samples.length - 1 ? 'B' : String(i + 1),
      time: frame.time, p: read(coords),
    }])
    render(rows, false, layer, 0)
  }

  async function series(pins, frames, layer, currentIndex, pointsAt) {
    const task = open(true, pins.map((p, i) => label[i] + '  ' + coordinates(p)).join('    '))
    try {
      const rows = []
      for (const frame of frames) {
        const points = await pointsAt(frame)
        if (generation !== task || !dialog.open) return
        rows.push(stations(points, frame))
      }
      render(rows, true, layer, currentIndex)
    } catch (error) {
      if (task === generation) $('plot').textContent = '读取时次失败，' + error.message + '。请关闭后重试。'
    }
  }

  return { profile, series }
}
