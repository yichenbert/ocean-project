import { arrowAngle, coordinates, project } from './geo.js'
import { routes } from './routes.js'

const $ = id => document.getElementById(id)
const stage = $('stage')

// Deterministic, sparse stars stay put as the globe is rotated or zoomed.
function starfield() {
  const tile = document.createElement('canvas')
  tile.width = tile.height = 1024
  const ctx = tile.getContext('2d')
  let seed = 54321
  const random = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296
  for (let i = 0; i < 210; i++) {
    ctx.fillStyle = 'rgba(181,218,252,' + (.09 + random() * .45) + ')'
    ctx.beginPath()
    ctx.arc(random() * 1024, random() * 1024, .55 + random() * 1.1, 0, 2 * Math.PI)
    ctx.fill()
  }
  stage.style.background = 'url(' + tile.toDataURL() + ') center/512px 512px'
}

function drawMarker(el, p, view, isB, close) {
  const pos = p && project(p, view)
  el.hidden = !pos || pos.z <= 0 || pos.x < 0 || pos.x > view.width || pos.y < 0 || pos.y > view.height
  if (el.hidden) return
  el.style.left = pos.x + 'px'
  el.style.top = pos.y + 'px'
  const angle = arrowAngle(p, view)
  el.querySelector('svg').style.transform = 'rotate(' + (angle || 0) + 'rad)'
  el.querySelector('.direction').style.display = angle == null ? 'none' : ''
  const below = pos.y < 36 || (pos.y < view.height - 36 && (close && isB || !close && angle < -.95 && angle > -2.2))
  el.querySelector('span').style.bottom = below ? '-34px' : '11px'
}

function drawArc(section, view) {
  let d = '', last = null
  if (section) {
    for (const sample of section.samples) {
      const p = project(sample, view)
      if (p.z <= 0) {
        last = null
        continue
      }
      const connect = last && Math.abs(last.x - p.x) < view.width / 2
      d += (connect ? 'L' : 'M') + p.x.toFixed(1) + ' ' + p.y.toFixed(1)
      last = p
    }
  }
  $('arc').setAttribute('d', d)
}

export function createOverlays(selectRoute) {
  starfield()
  const markerB = $('marker').cloneNode(true)
  markerB.id = 'markerB'
  markerB.querySelector('span').textContent = 'B'
  stage.append(markerB)

  const tags = routes.map(([name, lon, lat]) => {
    $('currents').add(new Option(name, name))
    const el = document.createElement('button')
    el.className = 'tag'
    el.textContent = name
    el.hidden = true
    el.onclick = () => selectRoute(name)
    $('tags').append(el)
    return { el, lon, lat, name }
  })

  function draw(view, pins, section, pairing) {
    const projected = pins.map(p => project(p, view))
    const close = pins.length === 2 && Math.hypot(projected[0].x - projected[1].x, projected[0].y - projected[1].y) < 35
    drawMarker($('marker'), pins[0], view, false, close)
    drawMarker(markerB, pins[1], view, true, close)
    drawArc(section, view)
    stage.classList.toggle('comparing', pairing)
    stage.classList.toggle('picking', pairing && pins.length < 2)
    const placed = projected.filter(p => p.z > 0).map(p => ({ x: p.x - 23, y: p.y, w: 46 }))
    if (!$('mission').hidden) {
      const box = $('mission')
      placed.push({ x: box.offsetLeft, y: box.offsetTop + box.offsetHeight / 2, w: box.offsetWidth, h: box.offsetHeight / 2 + 20 })
    }
    const ordered = view.route ? tags.slice().sort((a, b) => (b.name === view.route) - (a.name === view.route)) : tags
    const small = view.width < 580
    for (const tag of ordered) {
      const { name, el } = tag
      const p = project(tag, view)
      const selected = name === view.route
      const w = name.length * (small ? 11 : 13) + 35
      let x = p.x - 11, y = p.y - (selected ? Math.min(58, view.radius * .12 + 14) : 0)
      if (x + w > view.width - 5) x = p.x - w + 11
      const blocked = placed.some(q => Math.abs(y - q.y) < (q.h || (small ? 30 : 35)) && q.x < x + w + 3 && x < q.x + q.w + 3)
      el.hidden = !view.names || p.z < .34 || x < 5 || x + w > view.width - 4 || y < 16 || y > view.cy * 2 - 8 || blocked
      if (!el.hidden) {
        el.classList.toggle('selected', selected)
        el.classList.toggle('flipped', x < p.x - 14)
        el.style.transform = 'translate(' + x.toFixed(1) + 'px,calc(' + y.toFixed(1) + 'px - 50%))'
        placed.push({ x, y, w })
      }
    }
    const center = coordinates(view, 1)
    if ($('center').textContent !== center) $('center').textContent = center
  }
  return draw
}
