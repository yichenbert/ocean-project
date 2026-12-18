const assert = require('node:assert/strict')
const { meta, checkSeries } = require('./readings.cjs')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const { withBrowser, ready, settled, picture } = require('./browser.cjs')
const filename = path.resolve(__dirname, '../dist/OceanAtlas.html')


withBrowser(async browser => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, offline: true })
  const problems = []
  const url = pathToFileURL(filename).href
  page.on('pageerror', e => { problems.push(e.message.slice(0, 200)); console.log(problems.at(-1)) })
  page.on('console', m => {
    if (m.type() === 'error') { problems.push(m.text().slice(0, 250)); console.log(problems.at(-1)) }
  })
  page.on('request', r => {
    if (r.url() !== url && !r.url().startsWith('data:') && !r.url().startsWith('blob:')) problems.push(r.url().slice(0, 180))
  })
  await ready(page, url)
  assert.equal(await page.innerText('time'), meta.time)
  await page.click('#toggle')
  await settled(page)
  await picture(page, 'portable.png')
  await page.click('#lessons')
  await page.click('[data-lesson=japan]')
  await settled(page)
  assert.equal(await page.locator('#readout tbody tr').count(), 4)
  for (const [i, frame] of meta.frames.entries()) {
    if (meta.frames.length < 2) break
    await page.locator('#timeline button').nth(i).click()
    await page.waitForFunction(time => document.getElementById('validTime').textContent === time, frame.time)
    await settled(page)
    assert.ok(await page.isVisible('#markerB svg'))
  }
  if (meta.frames.length > 1) {
    await checkSeries(page, [[141, 35], [149, 42]])
    await page.keyboard.press('Escape')
  }
  await page.click('#profile')
  await page.waitForSelector('#plot svg')
  await page.keyboard.press('Escape')
  await page.click('#reopen')
  await page.click('#observe')
  await settled(page)
  assert.deepEqual(problems, [])
  console.log('通过：单个 HTML 断网启动，离线切换 ' + meta.frames.length + ' 个时次，讲解、对比和剖面可用')
}, [], null)
