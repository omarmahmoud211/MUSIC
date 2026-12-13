// Shared by the screen checks: drives a hidden Edge or Chrome window.
//
// It speaks the browser's own remote-control protocol over a WebSocket, so it
// needs nothing installed besides Node and the browser itself.

import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

const BROWSERS = [
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
]

// Opens a hidden browser sized like a phone (or a laptop, with other sizes).
// baseUrl is where the app lives, for example http://localhost:5173 or the
// live site including its sub-path. Set SHOTS_DIR to keep screenshots.
export async function openBrowser(baseUrl, { width = 390, height = 844, mobile = true } = {}) {
  const exe = [process.env.BROWSER_PATH, ...BROWSERS].find((path) => path && existsSync(path))
  if (!exe) throw new Error('No Edge or Chrome was found. Set BROWSER_PATH to the browser program.')

  const base = new URL(baseUrl)
  const basePath = base.pathname.replace(/\/+$/, '') // "" locally, "/<repo>" on the live site
  const shotsDir = process.env.SHOTS_DIR
  if (shotsDir) mkdirSync(shotsDir, { recursive: true })

  const profileDir = mkdtempSync(join(tmpdir(), 'music-browser-'))
  const child = spawn(
    exe,
    [
      '--headless=new',
      '--remote-debugging-port=0',
      `--user-data-dir=${profileDir}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-gpu',
      `--window-size=${width},${height}`,
      'about:blank',
    ],
    { stdio: 'ignore' },
  )

  // The browser picks a free port and writes it into this file.
  const portFile = join(profileDir, 'DevToolsActivePort')
  let port = 0
  let target
  for (let i = 0; i < 80 && !target; i++) {
    await sleep(250)
    if (!port && existsSync(portFile)) port = Number(readFileSync(portFile, 'utf8').split('\n')[0]) || 0
    if (!port) continue
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()
      target = list.find((entry) => entry.type === 'page')
    } catch {
      // Not ready yet.
    }
  }
  if (!target) {
    child.kill()
    throw new Error('The browser did not start.')
  }

  const socket = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => {
    socket.onopen = resolve
    socket.onerror = () => reject(new Error('Could not connect to the browser.'))
  })

  let nextId = 1
  const pending = new Map()
  const errors = []
  socket.onmessage = (event) => {
    const message = JSON.parse(event.data)
    if (message.id && pending.has(message.id)) {
      const { resolve, reject } = pending.get(message.id)
      pending.delete(message.id)
      if (message.error) reject(new Error(message.error.message))
      else resolve(message.result)
    } else if (message.method === 'Runtime.exceptionThrown') {
      const details = message.params.exceptionDetails
      errors.push(details.exception?.description ?? details.text)
    } else if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') {
      errors.push(`console.error: ${message.params.args.map((arg) => arg.value ?? arg.description ?? '').join(' ')}`)
    }
  }
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = nextId++
      pending.set(id, { resolve, reject })
      socket.send(JSON.stringify({ id, method, params }))
    })

  await send('Page.enable')
  await send('Runtime.enable')
  const setSize = (nextWidth, nextHeight, nextMobile = false) =>
    send('Emulation.setDeviceMetricsOverride', {
      width: nextWidth,
      height: nextHeight,
      deviceScaleFactor: nextMobile ? 2 : 1,
      mobile: nextMobile,
    })
  await setSize(width, height, mobile)

  // Runs JavaScript in the page and returns its value.
  async function js(expression) {
    const result = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (result.exceptionDetails) {
      throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text)
    }
    return result.result.value
  }

  const text = () => js('document.body.innerText')

  // Waits until a test of the page comes out true. Answers false if it never does.
  async function waitFor(test, { timeout = 15000 } = {}) {
    const end = Date.now() + timeout
    while (Date.now() < end) {
      if (await test()) return true
      await sleep(150)
    }
    return false
  }

  // Waits until the page shows (or, with gone, stops showing) some words.
  // Careful: pick words that are not already on the page before the change.
  const waitText = (needle, { timeout = 15000, gone = false } = {}) =>
    waitFor(async () => (await text()).includes(needle) !== gone, { timeout })

  const page = {
    errors,
    js,
    text,
    waitFor,
    waitText,
    sleep,
    setSize,
    // Like waitText, but stops the check when the words never show up.
    async need(needle, options) {
      if (!(await waitText(needle, options))) throw new Error(`The page never showed "${needle}". It shows: ${await text()}`)
    },
    // The address inside the app, without the site's sub-path.
    async path() {
      const pathname = await js('location.pathname')
      return basePath && pathname.startsWith(basePath) ? pathname.slice(basePath.length) || '/' : pathname
    },
    // Opens an address inside the app, for example "/login".
    async goto(path) {
      await send('Page.navigate', { url: `${base.origin}${basePath}${path}` })
      await sleep(400)
    },
    async reload() {
      await send('Page.reload')
      await sleep(400)
    },
    // Replaces what is in a box with new text, as if typed.
    async type(selector, value) {
      const found = await js(
        `(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return false; el.focus(); el.select?.(); return true })()`,
      )
      if (!found) throw new Error(`Nothing on the page matches ${selector}`)
      if (value === '') await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Delete', code: 'Delete', windowsVirtualKeyCode: 46 })
      else await send('Input.insertText', { text: value })
    },
    // Clicks the button or link with exactly this text.
    async click(label) {
      const clicked = await js(
        `(() => { const el = [...document.querySelectorAll('button, a, [role="button"]')].find((item) => item.innerText.trim() === ${JSON.stringify(label)}); if (!el) return false; el.click(); return true })()`,
      )
      if (!clicked) throw new Error(`There is no "${label}" button on the page. It shows: ${await text()}`)
    },
    // Clicks the first thing that matches a CSS selector.
    async clickSelector(selector) {
      const clicked = await js(
        `(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return false; el.click(); return true })()`,
      )
      if (!clicked) throw new Error(`Nothing on the page matches ${selector}`)
    },
    // Saves a picture of the page when SHOTS_DIR is set.
    async shot(name) {
      if (!shotsDir) return
      const { data } = await send('Page.captureScreenshot', { format: 'png' })
      writeFileSync(join(shotsDir, `${name}.png`), Buffer.from(data, 'base64'))
    },
    async close() {
      try {
        socket.close()
      } catch {
        // Already closed.
      }
      // Ask the browser to quit by itself, so it lets go of its files.
      try {
        const version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json()
        const control = new WebSocket(version.webSocketDebuggerUrl)
        await new Promise((resolve, reject) => {
          control.onopen = resolve
          control.onerror = reject
        })
        control.send(JSON.stringify({ id: 1, method: 'Browser.close' }))
      } catch {
        // Fall through to stopping it by force.
      }
      await Promise.race([new Promise((resolve) => child.once('exit', resolve)), sleep(5000)])
      if (child.exitCode === null) child.kill()
      for (let i = 0; i < 10; i++) {
        try {
          rmSync(profileDir, { recursive: true, force: true })
          break
        } catch {
          await sleep(300)
        }
      }
    },
  }
  return page
}
