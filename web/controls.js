import { clamp, wrap, unproject, point } from './geo.js'

// Pointer gestures, inertia and keyboard controls share the same view.
// Pinch transitions must never register a click from the last remaining finger.
export function attachControls(canvas, view, actions) {
  const stage = canvas.parentElement
  const active = new Map()
  const onSurface = el => el === canvas || el.classList.contains('tag')
  let suppressTagClick = false
  const motion = matchMedia('(prefers-reduced-motion: reduce)')
  let vx = 0, vy = 0
  let moved = false, lastWhen = 0, origin = null

  function stop() {
    vx = vy = 0
  }

  function at(event) {
    const box = canvas.getBoundingClientRect()
    return { x: event.clientX - box.left, y: event.clientY - box.top }
  }

  function pan(lon, lat) {
    view.lon = wrap(view.lon + lon)
    view.lat = clamp(view.lat + lat, -89.99, 89.99)
    actions.change()
  }

  function zoom(multiplier, cursor) {
    stop()
    const p = cursor && unproject(cursor.x, cursor.y, view)
    const next = clamp(view.zoom * multiplier, .7, 6)
    if (next === view.zoom) return
    view.manual = true
    view.zoom = next
    actions.resize()
    if (!p) return
    // Keep the location under the cursor stable during wheel/pinch zoom.
    for (let i = 0; i < 3; i++) {
      const after = unproject(cursor.x, cursor.y, view)
      if (!after) break
      pan(wrap(p.lon - after.lon), p.lat - after.lat)
    }
  }

  document.getElementById('inside').onclick = () => zoom(1.22)
  document.getElementById('out').onclick = () => zoom(1 / 1.22)
  stage.addEventListener('wheel', e => {
    if (!onSurface(e.target)) return
    e.preventDefault()
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? view.height : 1
    zoom(Math.exp(-clamp(e.deltaY * unit, -350, 350) * .0016), at(e))
  }, { passive: false })

  // The second finger may land on a label. Treat it as part of the same
  // gesture, and leave ordinary taps and keyboard activation to the button.
  stage.addEventListener('click', e => {
    if (suppressTagClick && e.detail && e.target.classList.contains('tag')) {
      e.preventDefault()
      e.stopPropagation()
    }
  }, true)
  stage.onpointerdown = e => {
    if (!onSurface(e.target) || e.button !== 0 || active.size >= 2) return
    suppressTagClick = active.size > 0
    e.target.setPointerCapture(e.pointerId)
    if (e.target === canvas) canvas.focus({ preventScroll: true })
    stop()
    moved = active.size > 0
    origin = at(e)
    lastWhen = e.timeStamp
    active.set(e.pointerId, origin)
    actions.hover(null)
  }
  stage.onpointermove = e => {
    const now = at(e)
    const before = active.get(e.pointerId)
    if (!before) {
      if (!active.size && e.pointerType !== 'touch') actions.hover(onSurface(e.target) ? now : null)
      return
    }
    if (active.size === 2) {
      const other = [...active.values()].find(p => p !== before)
      const previousDistance = Math.hypot(other.x - before.x, other.y - before.y)
      const distance = Math.hypot(other.x - now.x, other.y - now.y)
      if (Math.min(previousDistance, distance) > 4) {
        zoom(distance / previousDistance, { x: (other.x + now.x) / 2, y: (other.y + now.y) / 2 })
      }
      active.set(e.pointerId, now)
      return
    }
    if (!moved && Math.hypot(now.x - origin.x, now.y - origin.y) < 5) return
    moved = suppressTagClick = true
    const degrees = (view.flat ? 75 : 60) / view.radius
    const dx = (before.x - now.x) * degrees
    const dy = (now.y - before.y) * degrees
    const dt = Math.max(8, e.timeStamp - lastWhen)
    vx = clamp(dx / dt, -.24, .24)
    vy = clamp(dy / dt, -.24, .24)
    lastWhen = e.timeStamp
    active.set(e.pointerId, now)
    pan(dx, dy)
  }
  function finish(e, cancelled) {
    if (!active.delete(e.pointerId)) return
    if (cancelled || motion.matches || active.size || e.timeStamp - lastWhen > 80) stop()
    if (!cancelled && !active.size && !moved && e.target === canvas) {
      const pos = at(e)
      if (Math.hypot(pos.x - origin.x, pos.y - origin.y) < 5) {
        const position = unproject(pos.x, pos.y, view)
        if (position) actions.pick(position)
      }
    }
    moved = true
    if (cancelled) actions.hover(null)
    actions.change()
  }
  stage.onpointerup = e => finish(e, false)
  stage.onpointercancel = e => finish(e, true)
  stage.onlostpointercapture = e => finish(e, true)
  stage.onpointerleave = () => actions.hover(null)
  canvas.onkeydown = e => {
    if (e.ctrlKey || e.altKey || e.metaKey) return
    stop()
    const d = (e.shiftKey ? 12 : 4) / view.zoom
    const keys = {
      ArrowLeft: () => pan(-d, 0), ArrowRight: () => pan(d, 0),
      ArrowUp: () => pan(0, d), ArrowDown: () => pan(0, -d),
      '+': () => zoom(1.22), '=': () => zoom(1.22), '-': () => zoom(1 / 1.22),
      Enter: () => actions.pick(point(view.lon, view.lat)),
      ' ': actions.play, r: actions.reset, R: actions.reset,
      1: () => actions.layer('flow'), 2: () => actions.layer('heat'), 3: () => actions.layer('salt'),
      '[': () => actions.shiftTime(-1), ']': () => actions.shiftTime(1),
    }
    if (!Object.hasOwn(keys, e.key)) return
    e.preventDefault()
    actions.hover(null)
    keys[e.key]()
  }

  function drift(ms) {
    if (active.size || Math.abs(vx) + Math.abs(vy) < .0006) return false
    const dt = Math.min(ms, 40)
    const factor = Math.exp(-dt / 116)
    vx *= factor
    vy *= factor
    pan(vx * dt, vy * dt)
    return true
  }
  return { stop, drift }
}
