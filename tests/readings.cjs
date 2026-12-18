const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const data = file => fs.readFileSync(path.resolve(__dirname, '../web', file))
const meta = JSON.parse(data('meta.json'))
function checkRow(row, frame, lon, lat) {
  const fields = row.split(',')
  const cell = (90 - lat) * 4 * 1440 + (180 + lon) * 4
  const raw = data(frame.file)
  const u = raw.readInt16LE(cell * 6), v = raw.readInt16LE(cell * 6 + 2)
  assert.equal(fields[0], frame.time)
  assert.equal(+fields[2], lon)
  assert.equal(+fields[3], lat)
  assert.equal(+fields[5], u / 1000)
  assert.equal(+fields[6], v / 1000)
  assert.ok(Math.abs(+fields[7] - Math.hypot(u, v) / 1000) < 0.000051)
  assert.equal(+fields[9], raw.readInt16LE(cell * 6 + 4) / 100)
  if (frame.salt) assert.equal(+fields[10], data(frame.salt).readInt16LE(cell * 2) / 100)
  assert.equal(fields[11], '有效')
}

async function getCsv(page, selector) {
  const [file] = await Promise.all([page.waitForEvent('download'), page.click(selector)])
  assert.ok(file.suggestedFilename().endsWith('.csv'))
  const text = fs.readFileSync(await file.path(), 'utf8')
  assert.ok(text.startsWith('\ufeff预报有效时间'))
  return text.trim().split('\r\n').slice(1)
}

async function checkSeries(page, pair) {
  await page.click('#timeSeries')
  await page.waitForSelector('#analysis #plot svg')
  assert.equal(Number(await page.getAttribute('#scan', 'max')), meta.frames.length - 1)
  for (const id of ['flow', 'heat', 'salt']) {
    if (id === 'salt' && !meta.frames.some(f => f.salt)) continue
    await page.click('.chart-tabs [data-layer=' + id + ']')
    await page.locator('#scan').press('Home')
    assert.ok((await page.innerText('#chartReadout')).includes(meta.frames[0].time))
    await page.locator('#scan').press('End')
    assert.ok((await page.innerText('#chartReadout')).includes(meta.frames.at(-1).time))
  }
  const rows = await getCsv(page, '#saveChart')
  assert.equal(rows.length, pair.length * meta.frames.length)
  rows.forEach((row, i) => checkRow(row, meta.frames[Math.floor(i / pair.length)], ...pair[i % pair.length]))
}

module.exports = { meta, checkRow, getCsv, checkSeries }
