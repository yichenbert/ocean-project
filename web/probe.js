import { assetURL } from './assets.js'
import { coordinates } from './geo.js'
import { direction, fraction, hasData, layers } from './field.js'

const $ = id => document.getElementById(id)
const fmt = (value, digits = 2) => value == null ? '—' : value.toFixed(digits)
const icon = name => '<i aria-hidden="true" style="--icon:url(' + assetURL('icons/' + name + '.svg') + ')"></i>'

function single(p, caption) {
  const coords = '<div class="coordinates"><span>' + coordinates(p) + '</span><small>' + caption + '</small></div>'
  if (!hasData(p)) {
    return coords + '<div class="no-data">' + icon('map-pin') +
      (p.land ? '这里是陆地，请选择海面' : '这片海域暂无有效数据') + '</div>'
  }
  const compass = '<div class="compass"><span>N</span>' +
    (p.angle == null ? '·' : '<b style="transform:rotate(' + p.angle + 'deg)"></b>') + '</div>'
  return coords +
    '<div class="velocity">' + compass +
      '<div><strong>' + fmt(p.flow) + '</strong> m/s<div>' + direction(p) + '</div></div>' +
      '<div class="components"><div>U ' + fmt(p.u, 3) + '</div><div>V ' + fmt(p.v, 3) + '</div></div>' +
    '</div><div class="read-pair">' +
      '<div>' + icon('thermometer') + '水温 <b>' + fmt(p.heat) + '</b> °C</div>' +
      '<div>' + icon('droplets') + '盐度 <b>' + fmt(p.salt) + '</b> PSU</div>' +
    '</div>'
}

function difference(a, b, digits) {
  if (a == null || b == null) return '—'
  const delta = +(b - a).toFixed(digits)
  return (delta > 0 ? '+' : '') + delta.toFixed(digits)
}

function comparison(a, b, section, layer) {
  const positions = [a, b].map((p, i) => {
    const label = i ? 'B' : 'A'
    return '<button class="station" data-station="' + i + '" title="定位 ' + label + ' 点">' +
      '<b>' + label + '</b><span>' + coordinates(p, 2).replace('  ', '<br>') + '</span></button>'
  })
  const rows = ['flow', 'heat', 'salt'].map(id => {
    const metric = layers[id]
    return '<tr' + (layer === id ? ' class="current"' : '') + '><th scope="row">' + metric.short +
      ' <small>' + metric.unit + '</small></th><td>' + fmt(a[id]) + '</td><td>' + fmt(b[id]) +
      '</td><td>' + difference(a[id], b[id], metric.digits) + '</td></tr>'
  })
  return '<div class="stations">' + positions[0] +
    '<button id="swap" title="交换 A、B 两点" aria-label="交换两点">' + icon('arrow-left-right') +
    '<span>' + Math.round(section.distance).toLocaleString('zh-CN') + ' km</span></button>' + positions[1] +
    '</div><table><thead><tr><th>指标</th><th>A</th><th>B</th><th>B − A</th></tr></thead><tbody>' +
    rows.join('') + '<tr><th scope="row">流向</th><td>' + direction(a).replace('向', '') +
    '</td><td>' + direction(b).replace('向', '') + '</td><td>—</td></tr></tbody></table>'
}

function needle(element, layer, p) {
  element.hidden = p?.[layer] == null
  if (!element.hidden) element.style.left = (fraction(layer, p[layer]) * 100) + '%'
}

export function createProbe() {
  let previous = ''
  return function show({ pins, pairing, cursor, section, layer, hasSeries, hovering }) {
    const [a, b] = pins
    const primary = a || cursor
    const key = [pairing, layer, hovering, a != null, primary.lon, primary.lat, primary.land, primary.u,
      primary.v, primary.heat, primary.salt, b?.lon, b?.lat, b?.u, b?.v, b?.heat, b?.salt].join('|')
    if (key === previous) return
    previous = key
    $('locationTitle').textContent = pairing ? '双点对比' : a ? '位置已固定' : '位置读数'
    $('unpin').hidden = !a || pairing
    $('compare').setAttribute('aria-pressed', String(pairing))
    $('compare').lastElementChild.textContent = pairing ? '退出对比' : '双点对比'
    $('probeActions').hidden = !a || !hasData(a) && !b || pairing && !b
    $('profile').hidden = !b
    $('timeSeries').hidden = !hasSeries
    $('needle').classList.toggle('paired', pairing)
    needle($('needle'), layer, primary)
    needle($('needleB'), layer, b)

    const html = b ? comparison(a, b, section, layer) :
      single(primary, a ? (pairing ? 'A 点' : '已固定') : hovering ? '光标位置' : '视图中心') +
      (pairing ? '<div class="guidance">请选择海面上的 ' + (a ? 'B' : 'A') + ' 点</div>' : '')
    // Keep keyboard focus if values change while a station button is focused.
    const focus = document.activeElement
    const station = focus?.dataset.station
    $('readout').innerHTML = html
    if (station) $('readout').querySelector('[data-station="' + station + '"]')?.focus({ preventScroll: true })
    if (focus?.id === 'swap') $('swap')?.focus({ preventScroll: true })
  }
}
