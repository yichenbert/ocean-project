import { assetURL, assetResponse } from './assets.js'
import { loadGrid, manifest, prepare, layers, sample, hasData } from './field.js'
import { point, transect, unproject } from './geo.js'
import { createProbe } from './probe.js'
import { createOverlays } from './overlays.js'
import { attachControls } from './controls.js'
import { createTeaching } from './teaching.js'
import { createAnalysis, download, stations } from './analysis.js'
import { createTimeline } from './timeline.js'

const $ = id => document.getElementById(id)
const stage = $('stage'), canvas = $('earth')
const params = new URLSearchParams(location.search)
const mobile = matchMedia('(max-width: 900px)')
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')
const home = { lon: 146, lat: 15, zoom: 1, manual: false }
const view = { ...home, layer: 'flow', route: '', lines: true, names: true }
const openDialog = () => document.querySelector('dialog[open]')

function icon(el, name) {
  el.style.setProperty('--icon', 'url(' + assetURL('icons/' + name + '.svg') + ')')
  el.setAttribute('aria-hidden', 'true')
}
function icons() {
  document.querySelectorAll('i[data-i]').forEach(el => icon(el, el.dataset.i))
}
function setButton(el, name, title) {
  el.title = title
  el.setAttribute('aria-label', title)
  icon(el.firstElementChild, name)
}

icons()
$('info').onclick = () => $('detailsBox').showModal()
$('keys').onclick = () => $('shortcuts').showModal()
$('retry').onclick = () => location.reload()
for (const btn of document.querySelectorAll('[data-close]')) btn.onclick = () => btn.closest('dialog').close()
$('fullscreen').hidden = !document.fullscreenEnabled
$('fullscreen').onclick = async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen()
    else await document.documentElement.requestFullscreen()
  } catch {
    notice('浏览器未允许全屏显示')
  }
}
document.onfullscreenchange = () => {
  if (document.fullscreenElement) setButton($('fullscreen'), 'minimize', '退出全屏')
  else setButton($('fullscreen'), 'maximize', '全屏演示')
}

let noticeTimer
function notice(text, permanent = false) {
  clearTimeout(noticeTimer)
  $('mapNotice').textContent = text
  $('mapNotice').hidden = !text
  if (!permanent) noticeTimer = setTimeout(() => { $('mapNotice').hidden = true }, 2800)
}

async function getManifest() {
  const response = await assetResponse('meta.json', { cache: 'no-store' })
  if (!response.ok) throw new Error('无法读取预报目录（' + response.status + '）')
  return manifest(await response.json())
}

async function loadLand() {
  const image = new Image()
  image.src = assetURL('land.png')
  try {
    await image.decode()
  } catch {
    throw new Error('陆地底图加载失败，请检查 land.png')
  }
  return image
}

// Compress the separate coast mask to one bit per texel instead of retaining
// the complete 32 MiB RGBA image for point queries.
function coastMask(image) {
  const { width, height } = image
  const work = document.createElement('canvas')
  work.width = width
  work.height = height
  const ctx = work.getContext('2d', { willReadFrequently: true })
  ctx.drawImage(image, 0, 0)
  const bytes = ctx.getImageData(0, 0, width, height).data
  const mask = new Uint8Array(Math.ceil(width * height / 8))
  for (let i = 0; i < width * height; i++) {
    if (bytes[i * 4] > 128) mask[i >> 3] |= 1 << (i & 7)
  }
  work.width = work.height = 0
  return ({ lon, lat }) => {
    const x = Math.floor((lon + 180) * width / 360) % width
    const y = Math.min(height - 1, Math.floor((90 - lat) * height / 180))
    const i = y * width + x
    return !!(mask[i >> 3] & (1 << (i & 7)))
  }
}

async function start() {
  const forecast = getManifest()
  const resources = Promise.all([forecast, forecast.then(c => loadGrid(c.frames[c.initial])), loadLand()])
  // Paint the shell and begin reading files before the browser creates its GPU context.
  const initSurface = new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve, 0))).then(async () => {
    const context = params.get('map') === 'flat' ? null :
      canvas.getContext('webgl2', { alpha: true, antialias: true })
    const renderer = context ? await import('./globe.js') : await import('./flat.js')
    return { context, renderer }
  })
  const [[catalog, initial, land], { context, renderer }] = await Promise.all([resources, initSurface])
  view.flat = !context
  const onLand = coastMask(land)
  let grid = initial
  const surface = context
    ? renderer.createGlobe(canvas, context, land, prepare(grid), mobile.matches)
    : renderer.createFlatMap(canvas, land, prepare(grid))
  if (view.flat) {
    $('mode').textContent = '平面地图'
    if (params.get('map') !== 'flat') notice('当前浏览器无法使用 WebGL 2，已切换到平面地图')
  }

  const showProbe = createProbe()
  const charts = createAnalysis()
  const read = coords => sample(grid, coords, onLand)
  let pins = [], pairing = false, pointer = null, section = null
  let dirty = true, probeChanged = true, raf = 0, visible = true, lost = false
  let playing = !reducedMotion.matches, rate = 1, lastFrame = 0, lastTick = 0
  const isRunning = () => playing && !openDialog()

  function schedule() {
    if (!raf && (visible || probeChanged) && !document.hidden && !lost) raf = requestAnimationFrame(frame)
  }
  function change() {
    dirty = probeChanged = true
    schedule()
  }
  function resize() {
    view.width = Math.max(1, stage.clientWidth)
    view.height = Math.max(1, stage.clientHeight)
    view.cx = view.width / 2
    const dock = mobile.matches ? 0 : view.height <= 700 ? 86 : 96
    view.cy = (view.height - dock) / 2
    const margin = mobile.matches ? 9 : 20
    view.radius = Math.max(1, Math.min(view.width * .465, view.cy - margin)) * view.zoom
    stage.classList.toggle('zoomed', view.zoom > 1.07 || view.flat)
    $('zoom').textContent = Math.round(view.zoom * 100) + '%'
    $('inside').disabled = view.zoom >= 6
    $('out').disabled = view.zoom <= .7
    change()
  }
  function move(p, zoom = view.zoom) {
    controls.stop()
    pointer = null
    Object.assign(view, { lon: p.lon, lat: p.lat, zoom })
    resize()
  }
  function setLayer(id) {
    if (!layers[id] || (id === 'salt' && !grid.salt)) return
    view.layer = id
    for (const button of document.querySelectorAll('.tabs button')) {
      button.classList.toggle('active', button.id === id)
      button.setAttribute('aria-pressed', String(button.id === id))
    }
    const layer = layers[id]
    $('metric').textContent = layer.short
    $('unit').textContent = layer.unit
    $('bar').style.background = 'linear-gradient(90deg,#' + layer.colors.join(',#') + ')'
    $('ticks').innerHTML = layer.ticks.map((value, i) =>
      '<span style="left:' + (100 * i / (layer.ticks.length - 1)) + '%">' + value + '</span>').join('')
    change()
  }
  function setPins(coords, comparing) {
    pairing = comparing
    pins = coords.map(p => read(point(p.lon, p.lat)))
    section = pins.length === 2 ? transect(point(pins[0].lon, pins[0].lat), point(pins[1].lon, pins[1].lat)) : null
    pointer = null
    change()
  }
  function pick(p) {
    if (!pairing) return setPins([p], false)
    if (!hasData(read(p))) return notice('请选择有预报数据的海面')
    if (pins[0] && transect(pins[0], p).distance < .001) return notice('请在另一个位置选择 B 点')
    if (pins.length === 2) teaching.hideMission()
    setPins(pins.length ? [pins[0], p] : [p], true)
    notice(pins.length === 1 ? '已选 A 点，请在海面上选择 B 点' : '')
  }
  function hover(p) {
    if (pins.length) return
    pointer = p
    probeChanged = true
    schedule()
  }
  function reset() {
    teaching.clear()
    setPins([], false)
    view.manual = false
    move(home, 1)
    notice('')
  }
  function setPlaying(value) {
    playing = value
    lastTick = 0
    if (playing) setButton($('toggle'), 'pause', '暂停动画')
    else setButton($('toggle'), 'play', '播放动画')
    schedule()
  }

  const timeline = createTimeline(catalog, grid, (next, prepared) => {
    surface.setField(prepared)
    grid = next
    $('salt').hidden = !grid.salt
    if (!grid.salt && view.layer === 'salt') setLayer('flow')
    setPins(pins, pairing)
    lastTick = 0
  })
  const controls = attachControls(canvas, view, {
    change, resize, pick, hover, reset, play: () => setPlaying(!playing), layer: setLayer, shiftTime: timeline.shift,
  })
  const teaching = createTeaching(view, {
    move, change, layer: setLayer, compare: (a, b) => setPins([a, b], true), stop: controls.stop,
    focus: name => { surface.focus(name); pointer = null; change() },
  })
  const overlays = createOverlays(teaching.choose)
  icons()
  $('unpin').onclick = () => setPins([], false)
  $('compare').onclick = () => {
    if (pairing) teaching.hideMission()
    const anchor = pins[0] && hasData(pins[0]) ? [pins[0]] : []
    setPins(anchor, !pairing)
    notice(pairing ? '请在海面上选择 ' + (anchor.length ? 'B' : 'A') + ' 点' : '')
    if (pairing) $('map').scrollIntoView({ block: 'nearest' })
  }
  $('readout').onclick = e => {
    const button = e.target.closest('button')
    if (!button) return
    if (button.id === 'swap') setPins([pins[1], pins[0]], true)
    if (button.dataset.station) move(pins[+button.dataset.station])
  }
  $('export').onclick = () => download(stations(pins, timeline.active), '点位读数')
  $('profile').onclick = () => charts.profile(section, timeline.active, view.layer, read)
  $('timeSeries').onclick = () => {
    const coords = pins.map(p => point(p.lon, p.lat))
    charts.series(coords, catalog.frames, view.layer, timeline.index, async frame => {
      const data = frame === timeline.active ? grid : await timeline.get(frame)
      return coords.map(p => sample(data, p, onLand))
    })
  }
  $('toggle').onclick = () => setPlaying(!playing)
  $('rate').oninput = () => {
    rate = +$('rate').value
    $('factor').value = rate.toFixed(rate * 2 % 1 ? 2 : 1) + '×'
  }
  $('reset').onclick = reset
  $('names').onchange = () => { view.names = $('names').checked; change() }
  $('lines').onchange = () => { view.lines = $('lines').checked; change() }
  $('salt').hidden = !grid.salt
  for (const id of Object.keys(layers)) $(id).onclick = () => setLayer(id)
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape' || openDialog()) return
    if (pairing) $('compare').click()
    else if (pins.length) $('unpin').click()
  })
  for (const dialog of document.querySelectorAll('dialog')) {
    dialog.addEventListener('close', () => { lastTick = 0; schedule() })
  }

  function refreshProbe() {
    const at = pointer && unproject(pointer.x, pointer.y, view)
    showProbe({ pins, section, pairing, cursor: read(at || point(view.lon, view.lat)), hovering: !!at,
      layer: view.layer, hasSeries: catalog.frames.length > 1 })
    probeChanged = false
  }
  function frame(now) {
    raf = 0
    if (lost || document.hidden) return
    if (!visible) {
      if (probeChanged) refreshProbe()
      return
    }
    const moving = !openDialog() && controls.drift(now - lastFrame)
    lastFrame = now
    const elapsed = lastTick ? now - lastTick : 1000 / 30
    const tick = isRunning() && elapsed >= 32
    if (tick) {
      surface.step(Math.min(2, elapsed * .03) * rate)
      lastTick = now
    }
    if (tick || dirty) surface.render(view)
    if (dirty) overlays(view, pins, section, pairing)
    if (probeChanged) refreshProbe()
    dirty = false
    if (moving || isRunning()) schedule()
  }

  canvas.addEventListener('webglcontextlost', e => {
    e.preventDefault()
    lost = true
    notice('图形环境暂时中断，正在等待恢复…', true)
  })
  canvas.addEventListener('webglcontextrestored', () => {
    lost = false
    surface.restore()
    notice('图形环境已恢复')
    change()
  })
  document.addEventListener('visibilitychange', () => {
    controls.stop()
    lastTick = 0
    if (!document.hidden) change()
  })
  new IntersectionObserver(entries => {
    visible = entries[0].isIntersecting
    if (visible) { lastTick = 0; change() }
    else controls.stop()
  }).observe(stage)
  reducedMotion.addEventListener('change', e => { if (e.matches) setPlaying(false) })
  new ResizeObserver(resize).observe(stage)
  mobile.addEventListener('change', resize)
  setPlaying(playing)
  setLayer('flow')
  resize()
  teaching.openLink(params)
  $('loading').remove()
  $('atlas').setAttribute('aria-busy', 'false')
}

start().catch(error => {
  $('loading')?.remove()
  $('failure').hidden = false
  $('reason').textContent = error.message + '。请检查演示包是否完整，并通过本地服务访问。'
})
