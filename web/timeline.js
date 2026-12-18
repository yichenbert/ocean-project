import { loadGrid, prepare } from './field.js'
import { clamp } from './geo.js'

const $ = id => document.getElementById(id)

// Keep the last two raw grids for quick back-and-forth inspection. Prepared
// textures and particle velocities are retained only for the displayed frame.
export function createTimeline({ frames, initial, cycle }, initialGrid, apply) {
  const cache = new Map([[frames[initial].file, initialGrid]])
  const rail = $('timeline')
  let current = initial, requested = initial, loading = null

  async function get(frame, signal) {
    const grid = cache.get(frame.file) || await loadGrid(frame, signal)
    if (!signal?.aborted) {
      cache.delete(frame.file)
      cache.set(frame.file, grid)
      if (cache.size > 2) cache.delete(cache.keys().next().value)
    }
    return grid
  }

  function sync() {
    const frame = frames[current]
    $('validTime').textContent = frame.time
    $('validTime').dateTime = frame.time.slice(0, 10) + 'T' + frame.time.slice(11, 16) + ':00Z'
    $('source').href = frame.url
    $('method').textContent = (cycle ? '起报时间为 ' + cycle + '，' : '') +
      '当前预报有效时间为 ' + frame.time + '。共 ' + frames.length + ' 个时次。'
    $('earlier').disabled = requested === 0
    $('later').disabled = requested === frames.length - 1
    $('forecast').setAttribute('aria-busy', String(!!loading))
    for (const [i, button] of [...rail.children].entries()) {
      button.setAttribute('aria-pressed', String(i === current))
      button.classList.toggle('pending', !!loading && i === requested)
    }
    const active = rail.children[requested]
    if (active && rail.scrollWidth > rail.clientWidth) {
      rail.scrollLeft = active.offsetLeft - rail.offsetLeft - (rail.clientWidth - active.offsetWidth) / 2
    }
  }

  async function change(index) {
    loading?.abort()
    requested = clamp(index, 0, frames.length - 1)
    if (current === requested) {
      loading = null
      $('forecastStatus').textContent = ''
      sync()
      return
    }
    const request = new AbortController()
    loading = request
    sync()
    $('forecastStatus').textContent = '正在切换预报…'
    try {
      const grid = await get(frames[requested], request.signal)
      if (request.signal.aborted) return
      const prepared = prepare(grid)
      apply(grid, prepared)
      current = requested
      $('forecastStatus').textContent = ''
    } catch (error) {
      if (request.signal.aborted) return
      cache.delete(frames[requested].file)
      requested = current
      $('forecastStatus').textContent = error.message + '。已保留原时刻，点击目标时刻重试。'
    } finally {
      if (loading === request) {
        loading = null
        sync()
      }
    }
  }

  for (const [index, frame] of frames.entries()) {
    const button = document.createElement('button')
    button.setAttribute('aria-label', frame.time)
    button.title = frame.time
    button.innerHTML = '<span>' + frame.time.slice(5, 10).replace('-', '/') + '</span><b>' + frame.time.slice(11, 16) + '</b>'
    button.onclick = () => change(index)
    rail.append(button)
  }
  const shift = step => change(requested + step)
  $('earlier').onclick = () => shift(-1)
  $('later').onclick = () => shift(1)
  $('steps').hidden = frames.length < 2
  sync()
  return { shift, get, get index() { return current }, get active() { return frames[current] } }
}
