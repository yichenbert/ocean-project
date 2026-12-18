const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { withBrowser, ready, picture, watchPage, settled } = require('./browser.cjs')

const meta = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../web/meta.json')))

async function recovery(browser, url) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, reducedMotion: 'reduce' })
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.route('**/meta.json', route => route.fulfill({ status: 503, body: 'unavailable' }), { times: 1 })
  await page.goto(url)
  await page.waitForSelector('#failure')
  assert.match(await page.innerText('#reason'), /503/)
  await page.route('**/' + meta.file, route => route.fulfill({ status: 200, body: 'incomplete' }), { times: 1 })
  await page.click('#retry')
  await page.waitForSelector('#failure')
  assert.match(await page.innerText('#reason'), /长度/)
  await picture(page, 'invalid-grid.png')
  await page.route('**/' + meta.file, route => route.fulfill({ status: 200, body: Buffer.alloc(1440 * 720 * 6) }), { times: 1 })
  await page.click('#retry')
  await page.waitForSelector('#failure')
  assert.match(await page.innerText('#reason'), /校验/)
  await page.click('#retry')
  await page.waitForSelector('.tag:visible')
  assert.ok(await page.isHidden('#failure'))

  if (meta.frames.length > 1) {
    const index = meta.frames.findIndex(f => f.file !== meta.file)
    const target = meta.frames[index]
    const button = page.locator('#timeline button').nth(index)
    await page.route('**/' + target.file, route => route.fulfill({ status: 404 }), { times: 1 })
    await button.click()
    await page.waitForFunction(() => document.getElementById('forecastStatus').textContent.includes('重试'))
    assert.equal(await page.innerText('time'), meta.time)
    assert.equal(await page.getAttribute('#source', 'href'), meta.url)
    const sourceIndex = meta.frames.findIndex(f => f.file === meta.file)
    let release
    const hold = new Promise(resolve => { release = resolve })
    await page.route('**/' + target.file, async route => {
      await hold
      await route.continue()
    }, { times: 1 })
    await button.click()
    await page.waitForSelector('#timeline .pending')
    await page.locator('#timeline button').nth(sourceIndex).click()
    release()
    await page.waitForSelector('#timeline .pending', { state: 'detached' })
    await settled(page)
    assert.equal(await page.innerText('time'), meta.time)
    assert.equal(await page.innerText('#forecastStatus'), '')
    await button.click()
    await page.waitForFunction(time => document.querySelector('time').textContent === time, target.time)
    assert.equal(await page.getAttribute('#source', 'href'), target.url)
  }

  await page.route('**/meta.json', route => route.fulfill({
    status: 200, json: { file: meta.file, url: meta.url, time: meta.time.replace(' ', '  ') },
  }))
  await ready(page, url)
  assert.ok(await page.isHidden('#steps'))
  assert.ok(await page.isHidden('#salt'))
  assert.match(await page.innerText('#readout'), /盐度\s*—/)
  assert.deepEqual(errors, [])
  await page.close()
  console.log('通过：目录缺失、二进制截断、摘要错误、重试、切换竞争和旧版目录兼容')
}

async function touch(browser, url) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true,
    isMobile: true, deviceScaleFactor: 2, reducedMotion: 'reduce' })
  const errors = watchPage(page)
  await ready(page, url)
  const bounds = await page.locator('#earth').boundingBox()
  const x = bounds.x + bounds.width / 2, y = bounds.y + bounds.height / 2
  const cdp = await page.context().newCDPSession(page)
  const send = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints })
  const contacts = d => [{ id: 1, x: x - d, y }, { id: 2, x: x + d, y }]
  const targets = await page.evaluate(points => points.map(p => {
    const el = document.elementFromPoint(p.x, p.y)
    return el.id || el.className
  }), contacts(40))
  await send('touchStart', contacts(40))
  await send('touchMove', contacts(65))
  await send('touchMove', contacts(80))
  await send('touchEnd', [])
  await settled(page)
  const zoom = parseInt(await page.innerText('#zoom'))
  assert.ok(zoom > 150, 'Pinch at ' + targets + ' yielded ' + zoom + '%')
  assert.ok(await page.isHidden('#marker svg'), 'Pinch created an unintended station')
  await page.touchscreen.tap(x - 30, y)
  await page.waitForSelector('#marker svg:visible')
  await page.tap('#compare')
  await page.touchscreen.tap(x + 25, y + 7)
  await page.waitForSelector('#markerB svg:visible')
  await picture(page, 'mobile-touch.png', true)
  assert.deepEqual(errors, [])
  await page.close()
  console.log('通过：模拟触屏双指缩放不误触，单指轻触选取两个点')
}

async function fallback(browser, url) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' })
  const errors = watchPage(page)
  await ready(page, url)
  assert.equal(await page.innerText('#mode'), '平面地图')
  await page.click('#toggle')
  await page.waitForTimeout(500)
  await page.click('#toggle')
  await picture(page, 'flat.png')
  await page.locator('#earth').focus()
  await page.keyboard.press('Enter')
  await settled(page)
  assert.ok(await page.isVisible('#marker svg'))
  await page.click('#reopen')
  await page.click('#observe')
  await settled(page)
  await picture(page, 'flat-focus.png')
  assert.equal(await page.getAttribute('#heat', 'aria-pressed'), 'true')
  await page.click('#lessons')
  await page.click('[data-lesson=pacific]')
  await settled(page)
  await picture(page, 'flat-dateline.png')
  assert.match(await page.innerText('#readout'), /165\.00°E/)
  assert.ok(await page.isVisible('#markerB svg'))
  await page.click('#profile')
  assert.ok(await page.isVisible('#plot svg'))
  assert.deepEqual(errors, [])
  console.log('通过：禁用 WebGL 后的平面地图、动画、固定点、讲解和跨经线剖面')
}

;(async () => {
  await withBrowser(async (browser, url) => {
    await recovery(browser, url)
    await touch(browser, url)
  })
  await withBrowser(fallback, ['--disable-webgl'])
})()
