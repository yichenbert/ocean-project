const { chromium } = require('playwright')
const { existsSync } = require('node:fs')
const { spawn } = require('node:child_process')
const path = require('node:path')

const root = path.resolve(__dirname, '..')

async function withBrowser(run, args = [], source = root) {
  let server
  let browser
  try {
    let url = 'http://127.0.0.1:' + process.env.PORT
    if (source && (!process.env.PORT || source !== root)) {
      server = spawn(process.env.PYTHON || 'python3', ['server.py', '0'], { cwd: source, stdio: ['ignore', 'pipe', 'pipe'] })
      let errors = ''
      server.stderr.on('data', chunk => { errors = (errors + chunk.toString()).slice(-2000) })
      url = await new Promise((resolve, reject) => {
        server.once('error', reject)
        server.once('exit', code => reject(Error('Server exited: ' + code + ' ' + errors)))
        server.stdout.once('data', chunk => resolve(chunk.toString().trim()))
      })
    }
    const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
    const executablePath = process.env.CHROMIUM ||
      (!existsSync(chromium.executablePath()) && existsSync(chrome) ? chrome : undefined)
    browser = await chromium.launch({ executablePath, args: ['--no-proxy-server', '--enable-unsafe-swiftshader', ...args] })
    await run(browser, url)
  } finally {
    await browser?.close()
    server?.kill()
  }
}

module.exports = { withBrowser }

function watchPage(page) {
  const problems = []
  page.on('pageerror', error => problems.push(error.message))
  page.on('console', message => {
    if (message.type() === 'error') problems.push(message.text().slice(0, 350))
  })
  page.on('request', request => {
    if (!request.url().startsWith('http://127.0.0.1:') && !request.url().startsWith('data:')) problems.push(request.url())
  })
  page.on('response', response => {
    if (response.status() >= 400) problems.push(response.url() + ' ' + response.status())
  })
  return problems
}

async function ready(page, url) {
  await page.goto(url, { waitUntil: 'domcontentloaded' })
  await page.waitForFunction(() => document.getElementById('failure').hidden === false ||
    (!document.getElementById('loading') && !!document.getElementById('readout').textContent))
  if (await page.isVisible('#failure')) throw Error(await page.innerText('#reason'))
}

async function picture(page, filename, fullPage = false) {
  if (!process.env.CAPTURE_DIR) return
  await page.screenshot({ path: path.join(process.env.CAPTURE_DIR, filename), fullPage })
}

async function settled(page) {
  // Give the render loop and the next browser layout a chance to complete.
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
}

Object.assign(module.exports, { watchPage, ready, picture, settled })
