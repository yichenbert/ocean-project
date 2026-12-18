const assert = require('node:assert/strict')
const { withBrowser, watchPage, ready, picture, settled } = require('./browser.cjs')
const { meta, checkRow, getCsv, checkSeries } = require('./readings.cjs')
const current = meta.frames.findIndex(f => f.file === meta.file)
const pair = [[141, 35], [149, 42]]

async function fits(page) {
  const layout = await page.evaluate(() => {
    const overflow = [...document.querySelectorAll('#probe, #readout, .toolbar, #layers, .tabs, dialog[open]')]
      .filter(e => e.scrollWidth > e.clientWidth + 1).map(e => [e.id || e.className, e.clientWidth, e.scrollWidth])
    return { viewport: innerWidth, width: document.documentElement.scrollWidth, overflow }
  })
  assert.equal(layout.width, layout.viewport)
  assert.deepEqual(layout.overflow, [], 'Width ' + layout.viewport + ': ' + JSON.stringify(layout.overflow))
}

withBrowser(async (browser, url) => {
  const page = await browser.newPage({ viewport: { width: 1366, height: 820 }, reducedMotion: 'reduce' })
  const errors = watchPage(page)
  await ready(page, url)
  await page.click('#lessons')
  await picture(page, 'topics.png')
  const available = await page.locator('#examples button:visible').evaluateAll(items => items.map(b => b.dataset.lesson))
  assert.ok(available.length >= 5)
  for (const id of available) {
    if (!(await page.isVisible('#lab'))) await page.click('#lessons')
    await page.click('[data-lesson="' + id + '"]')
    await settled(page)
    await fits(page)
    assert.ok(await page.isVisible('#marker svg'), id + ' marker A')
    assert.ok(await page.isVisible('#markerB svg'), id + ' marker B')
    assert.ok((await page.getAttribute('#arc', 'd')).length > 10)
    assert.equal(await page.locator('#readout tbody tr').count(), 4)
    assert.notEqual(await page.innerText('#readout tbody tr.current td:first-of-type'), '—')
    await picture(page, id + '.png')
    await page.click('#profile')
    await page.waitForSelector('#plot svg')
    assert.match(await page.getAttribute('#cursorLine', 'd'), /^M[\d.]+ 19V180$/)
    await page.focus('#scan')
    await page.keyboard.press('End')
    await settled(page)
    await picture(page, id + '-profile.png')
    if (id === 'indian') {
      const rows = await getCsv(page, '#saveChart')
      assert.ok(rows.some(row => row.endsWith('陆地')))
      assert.ok((await page.locator('#plot path[stroke-width="2"]').first().getAttribute('d')).split('M').length > 2)
    }
    if (id === 'japan') {
      const rows = await getCsv(page, '#saveChart')
      checkRow(rows[0], meta.frames[current], ...pair[0])
      checkRow(rows.at(-1), meta.frames[current], ...pair[1])
      assert.ok(+rows.at(-1).split(',')[4] > 950)
      await page.click('.chart-tabs [data-layer=flow]')
      assert.match(await page.innerText('#chartReadout'), /m\/s/)
    }
    await page.keyboard.press('Escape')
  }

  await page.click('#lessons')
  await page.click('[data-lesson=japan]')
  await settled(page)
  for (const [i, row] of (await getCsv(page, '#export')).entries()) checkRow(row, meta.frames[current], ...pair[i])
  await page.click('#swap')
  await settled(page)
  assert.match(await page.innerText('[data-station="0"]'), /149\.00/)
  await page.click('#swap')
  await settled(page)
  const oldCenter = await page.innerText('#center')
  if (meta.frames.length > 1) {
    await checkSeries(page, pair)
    await picture(page, 'time-series.png')
    await page.keyboard.press('Escape')
    const order = [...meta.frames.keys(), current]
    for (const index of order) {
      await page.locator('#timeline button').nth(index).click()
      await page.waitForFunction(time => document.getElementById('validTime').innerText === time, meta.frames[index].time)
      await settled(page)
      assert.equal(await page.innerText('#center'), oldCenter)
      assert.equal(await page.getAttribute('#heat', 'aria-pressed'), 'true')
      const data = await getCsv(page, '#export')
      assert.equal(data.length, 2)
      data.forEach((row, i) => checkRow(row, meta.frames[index], ...pair[i]))
    }
  }
  await page.click('#compare')
  await settled(page)
  assert.ok(await page.isVisible('#marker svg') && await page.isHidden('#markerB svg'))
  await page.keyboard.press('Escape')
  await page.click('#reset')
  await page.click('#compare')
  await page.locator('#earth').focus()
  await page.keyboard.press('Enter')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Enter')
  await settled(page)
  assert.ok(await page.isVisible('#markerB svg'))
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await settled(page)
  assert.ok(await page.isHidden('#marker svg'))

  for (const [width, height] of [[320, 568], [375, 667], [390, 844], [430, 932], [768, 1024], [900, 700], [901, 700], [1024, 600], [1280, 720], [1440, 900]]) {
    await page.setViewportSize({ width, height })
    await settled(page)
    await fits(page)
    await page.click('#lessons')
    await page.click('[data-lesson=japan]')
    await settled(page)
    await fits(page)
    if ([320, 390, 901, 1024, 1280].includes(width)) await picture(page, 'compare-' + width + '.png', true)
    if (width === 320 || width === 390) {
      await page.click('#profile')
      await settled(page)
      await fits(page)
      await picture(page, 'profile-' + width + '.png')
      await page.keyboard.press('Escape')
    }
    await page.click('#reset')
  }
  assert.deepEqual(errors, [])
  console.log('通过：课堂探究、A/B 测量、沿线断点、时次切换、CSV 原始网格核验与 10 组视口')
})
