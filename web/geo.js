// All public coordinates use degrees, with east and north positive.
export const RAD = Math.PI / 180
export const clamp = (value, min, max) => Math.min(max, Math.max(min, value))
export const wrap = lon => lon >= -180 && lon < 180 ? lon : ((lon + 180) % 360 + 360) % 360 - 180
export const point = (lon, lat) => ({ lon: wrap(lon), lat: clamp(lat, -90, 90) })

export function coordinates({ lon, lat }, decimals = 2) {
  const x = Math.abs(lon).toFixed(decimals)
  const y = Math.abs(lat).toFixed(decimals)
  return x + '°' + (lon < 0 ? 'W' : 'E') + '  ' + y + '°' + (lat < 0 ? 'S' : 'N')
}

// Orthographic projection and its inverse. These share the camera's center and
// scale, so pointer lookup does not need a ray test against every mesh triangle.
export const flatScale = view => view.radius / 75

export function project(p, view) {
  if (view.flat) {
    const scale = flatScale(view)
    return { x: view.cx + wrap(p.lon - view.lon) * scale, y: view.cy + (view.lat - p.lat) * scale, z: 1 }
  }
  const delta = wrap(p.lon - view.lon) * RAD
  const phi = p.lat * RAD
  const cos = Math.cos(phi)
  const sin = Math.sin(phi)
  const c = Math.cos(view.lat * RAD)
  const s = Math.sin(view.lat * RAD)
  const d = Math.cos(delta)
  return {
    x: view.cx + view.radius * cos * Math.sin(delta),
    y: view.cy - view.radius * (sin * c - cos * d * s),
    z: sin * s + cos * d * c,
  }
}

export function unproject(x, y, view) {
  if (view.flat) {
    const scale = flatScale(view)
    const lon = (x - view.cx) / scale
    const lat = view.lat + (view.cy - y) / scale
    return Math.abs(lon) > 180 || Math.abs(lat) > 90 ? null : point(view.lon + lon, lat)
  }
  const a = (x - view.cx) / view.radius
  const b = (view.cy - y) / view.radius
  const z2 = 1 - a * a - b * b
  if (z2 < -1e-10) return null
  const z = Math.sqrt(Math.max(0, z2))
  const c = Math.cos(view.lat * RAD)
  const s = Math.sin(view.lat * RAD)
  return point(view.lon + Math.atan2(a, z * c - b * s) / RAD,
    Math.asin(clamp(b * c + z * s, -1, 1)) / RAD)
}

// Screen angle (clockwise from the right) of a velocity in the local tangent plane.
export function arrowAngle({ lon, lat, u, v }, view) {
  if (u == null || v == null || (!u && !v)) return null
  if (view.flat) return Math.atan2(-v, u / Math.max(.0001, Math.cos(lat * RAD)))
  const delta = wrap(lon - view.lon) * RAD
  const phi = lat * RAD
  const center = view.lat * RAD
  const x = u * Math.cos(delta) - v * Math.sin(phi) * Math.sin(delta)
  const y = u * Math.sin(delta) * Math.sin(center) +
    v * (Math.cos(phi) * Math.cos(center) + Math.sin(phi) * Math.cos(delta) * Math.sin(center))
  return Math.hypot(x, y) < 1e-7 ? null : Math.atan2(-y, x)
}

function unit({ lon, lat }) {
  const radius = Math.cos(lat * RAD)
  return [radius * Math.cos(lon * RAD), radius * Math.sin(lon * RAD), Math.sin(lat * RAD)]
}

// Equally spaced samples on the shorter arc. At antipodes both directions are
// equally valid, so choose a stable perpendicular instead of dividing by zero.
export function transect(a, b) {
  const start = unit(a)
  const end = unit(b)
  const dot = clamp(start.reduce((sum, v, i) => sum + v * end[i], 0), -1, 1)
  let tangent = end.map((v, i) => v - dot * start[i])
  const angle = Math.atan2(Math.hypot(...tangent), dot)
  const distance = angle * 6371.0088
  if (Math.hypot(...tangent) < 1e-12) {
    tangent = Math.abs(start[2]) < 0.9 ? [-start[1], start[0], 0] : [0, -start[2], start[1]]
  }
  const scale = Math.hypot(...tangent)
  const segments = Math.max(1, Math.ceil(angle / RAD * 4))
  const samples = Array.from({ length: segments + 1 }, (_, i) => {
    const at = angle * i / segments
    const [x, y, z] = start.map((v, j) => v * Math.cos(at) + tangent[j] * Math.sin(at) / scale)
    const coords = i === 0 ? a : i === segments ? b : point(Math.atan2(y, x) / RAD, Math.atan2(z, Math.hypot(x, y)) / RAD)
    return { ...coords, km: distance * i / segments }
  })
  return { distance, samples, mid: samples[Math.floor(segments / 2)] }
}
