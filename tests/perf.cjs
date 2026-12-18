// Local cold start, animation, idle and pointer interaction measurements in Chrome.
const { withBrowser } = require('./browser.cjs')
const fs = require('node:fs')
const path = require('node:path')

withBrowser(async (browser, url) => {
  const page = await browser.newPage({ viewport: { width: 1366, height: 820 } })
  const cdp = await page.context().newCDPSession(page)
  const out = process.env.CAPTURE_DIR
  if (out) fs.mkdirSync(out, { recursive: true })
  const events = []
  page.on('pageerror', console.error)
  page.on('console', msg => { if (msg.type() !== 'debug') console.log(msg.text().slice(0, 250)) })
  page.on('requestfailed', r => console.error(r.url(), r.failure()))
  page.on('response', r => { if (!r.ok() || process.env.VERBOSE) console.log(r.status(), r.url()) })
  await cdp.send('Performance.enable')
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true })
  if (out) {
    cdp.on('Tracing.dataCollected', ({ value }) => events.push(...value))
    await cdp.send('Tracing.start', { categories: 'devtools.timeline,blink.user_timing,loading' })
  }
  await page.addInitScript(() => {
    window.timings = { cls: 0, lcp: 0, blocking: 0 }
    for (const type of ['layout-shift', 'largest-contentful-paint', 'longtask']) {
      new PerformanceObserver(list => {
        for (const e of list.getEntries()) {
          if (type === 'layout-shift' && !e.hadRecentInput) timings.cls += e.value
          if (type === 'largest-contentful-paint') timings.lcp = e.startTime
          if (type === 'longtask') timings.blocking += Math.max(0, e.duration - 50)
        }
      }).observe({ type, buffered: true })
    }
    new MutationObserver(() => {
      if (!timings.ready && document.querySelector('canvas') && !document.getElementById('loading')) {
        timings.ready = Math.round(performance.now())
      }
    }).observe(document, { subtree: true, childList: true })
  })
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 })
  await page.waitForSelector('.tag:visible', { timeout: 30000 })
  await page.waitForTimeout(1000)
  if (out) {
    const complete = new Promise(resolve => cdp.once('Tracing.tracingComplete', resolve))
    await cdp.send('Tracing.end')
    await complete
    fs.writeFileSync(path.join(out, 'trace.json'), JSON.stringify({ traceEvents: events }))
    fs.writeFileSync(path.join(out, 'tree.txt'), await page.locator('body').ariaSnapshot())
    await page.screenshot({ path: path.join(out, 'map.png') })
  }
  console.log('load', await page.evaluate(() => {
    const assets = performance.getEntriesByType('resource')
    return { ...timings, fcp: performance.getEntriesByName('first-contentful-paint')[0]?.startTime,
      ttfb: performance.getEntriesByType('navigation')[0].responseStart, requests: assets.length,
      bytes: assets.reduce((total, asset) => total + asset.encodedBodySize, 0),
      large: assets.filter(a => a.encodedBodySize > 100000).map(a => [a.name.slice(a.name.lastIndexOf('/')+1), a.encodedBodySize, Math.round(a.startTime), Math.round(a.duration)]) }
  }))
  const metrics = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(m => [m.name, m.value]))
  async function report(phase, action) {
    const start = await metrics()
    await action()
    const end = await metrics()
    const delta = name => Math.round((end[name] - start[name]) * 1000)
    console.log(phase, { elapsedMs: delta('Timestamp'), scriptMs: delta('ScriptDuration'), tasksMs: delta('TaskDuration'),
      layoutMs: delta('LayoutDuration'), heapMB: (end.JSHeapUsedSize / 1048576).toFixed(1) })
  }
  await report('animated', () => page.waitForTimeout(3000))
  await page.click('#toggle')
  await page.waitForTimeout(200)
  await report('paused', () => page.waitForTimeout(1000))
  await report('pointer', async () => {
    await page.mouse.move(340, 360)
    await page.mouse.move(640, 400, { steps: 60 })
    await page.waitForTimeout(150)
  })
  if (out) {
    await page.setViewportSize({ width: 375, height: 667 })
    await page.waitForTimeout(200)
    await page.screenshot({ path: path.join(out, 'mobile.png'), fullPage: true })
  }
})
