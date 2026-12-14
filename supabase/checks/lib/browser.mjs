// Shared by the screen checks: drives a hidden Edge or Chrome window.
//
// It speaks the browser's own remote-control protocol over a WebSocket, so it
// needs nothing installed besides Node and the browser itself.

import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
// The round button at the top right of the listener screens.
const ACCOUNT_BUTTON = 'header button[aria-haspopup="menu"]'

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
// What runs in every page unless a check asks for the overlays: a friend who
// skips each release tour, each roll of end credits, each ticket stub and
// each badge pop the moment it comes up. Without it every first open of a
// release, and every completed one, would have its page covered.
const TOUR_AND_CREDITS = [['[data-tour]', '[data-tour-skip]'], ['[data-end-credits]', '[data-credits-close]']]
const STUBS = [['[data-stub-reveal]', '[data-stub-close]']]
const BADGES = [['[data-badge-reveal]', '[data-badge-close]']]
const skipOverlays = (pairs) => `new MutationObserver(() => {
  for (const [overlay, button] of ${JSON.stringify(pairs)}) {
    const found = document.querySelector(overlay + ':not([data-check-skipped])')
    if (!found) continue
    found.setAttribute('data-check-skipped', '')
    found.querySelector(button)?.click()
    // The app lets it fade away; a check does not wait for that.
    found.style.display = 'none'
    document.documentElement.style.overflow = ''
  }
}).observe(document, { childList: true, subtree: true })`

// overlays: true leaves the release tour and the end credits alone (for the
// check that looks at them). stubs: true leaves the ticket stub alone, and
// badges: true the badge pop.
export async function openBrowser(baseUrl, { width = 390, height = 844, mobile = true, overlays = false, stubs = false, badges = false } = {}) {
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
      // The player check plays real songs: keep them silent on this computer,
      // and out of reach of the keyboard's play and pause keys.
      '--mute-audio',
      '--disable-features=HardwareMediaKeyHandling,GlobalMediaControls',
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
  // Questions the browser itself asked in a pop-up window, such as "Leave this
  // page?". They are answered with OK right away, so a check never hangs.
  const dialogs = []
  socket.onmessage = (event) => {
    const message = JSON.parse(event.data)
    if (message.method === 'Page.javascriptDialogOpening') {
      dialogs.push(message.params.type)
      socket.send(JSON.stringify({ id: nextId++, method: 'Page.handleJavaScriptDialog', params: { accept: true } }))
      return
    }
    if (message.id && pending.has(message.id)) {
      const { resolve, reject } = pending.get(message.id)
      pending.delete(message.id)
      if (message.error) reject(new Error(message.error.message))
      else resolve(message.result)
    } else if (message.method === 'Runtime.exceptionThrown') {
      const details = message.params.exceptionDetails
      // Says where the failing script came from, to tell the app's own code
      // from a script the browser added to the page by itself.
      const from = details.url || details.stackTrace?.callFrames?.[0]?.url || `script ${details.scriptId ?? '?'} with no address`
      // A browser add-on that trips over itself says nothing about the app.
      if (!from.startsWith('chrome-extension://')) errors.push(`${details.exception?.description ?? details.text} (in ${from})`)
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
  const skipped = [...(overlays ? [] : TOUR_AND_CREDITS), ...(stubs ? [] : STUBS), ...(badges ? [] : BADGES)]
  if (skipped.length > 0) await send('Page.addScriptToEvaluateOnNewDocument', { source: skipOverlays(skipped) })
  const setSize = (nextWidth, nextHeight, nextMobile = false) =>
    send('Emulation.setDeviceMetricsOverride', {
      width: nextWidth,
      height: nextHeight,
      deviceScaleFactor: nextMobile ? 2 : 1,
      mobile: nextMobile,
    })
  await setSize(width, height, mobile)
  // Behave like the window in front, and let the page use the clipboard.
  await send('Emulation.setFocusEmulationEnabled', { enabled: true })
  await send('Browser.grantPermissions', { origin: base.origin, permissions: ['clipboardReadWrite', 'clipboardSanitizedWrite'] }).catch(() => {})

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

  // Scrolls an element to the middle of the screen and says where its own
  // middle then is. finder is JavaScript that gives the element. It fails when
  // the element is missing or when something else (a menu bar, a pop-up) lies
  // on top of it.
  async function spotOf(finder, description) {
    let spot = null
    for (let i = 0; i < 30; i++) {
      const next = await js(`(() => { const el = ${finder}; if (!el) return null; el.scrollIntoView({ block: 'center', behavior: 'instant' }); const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 } })()`)
      if (!next) throw new Error(`The page has no ${description}. It shows: ${await text()}`)
      // Wait until it has stopped moving (the page may still be scrolling).
      if (spot && Math.abs(spot.x - next.x) < 1 && Math.abs(spot.y - next.y) < 1) break
      spot = next
      await sleep(80)
    }
    const reachable = await js(`(() => { const el = ${finder}; const top = document.elementFromPoint(${spot.x}, ${spot.y}); return Boolean(el && top && (el === top || el.contains(top))) })()`)
    if (!reachable) throw new Error(`Something lies on top of ${description}, so it cannot be tapped.`)
    return spot
  }

  async function tap(finder, description) {
    const spot = await spotOf(finder, description)
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: spot.x, y: spot.y })
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: spot.x, y: spot.y, button: 'left', clickCount: 1 })
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: spot.x, y: spot.y, button: 'left', clickCount: 1 })
  }

  const page = {
    errors,
    dialogs,
    js,
    text,
    waitFor,
    waitText,
    sleep,
    setSize,
    // Makes the browser say it is another one (an iPhone, say) from the next
    // page load on. An empty name brings its own name back.
    setUserAgent: (userAgent) => send('Emulation.setUserAgentOverride', { userAgent }),
    // Makes the page believe the device asks for less motion (or stops that).
    setLessMotion: (on) => send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: on ? 'reduce' : '' }] }),
    // Runs a piece of JavaScript in every page from the next load on, before
    // the page's own code. Answers with a function that stops doing so.
    async beforeLoad(source) {
      const { identifier } = await send('Page.addScriptToEvaluateOnNewDocument', { source })
      return () => send('Page.removeScriptToEvaluateOnNewDocument', { identifier })
    },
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
    // Presses the Enter key in the box that is being typed in.
    async pressEnter() {
      const key = { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 }
      await send('Input.dispatchKeyEvent', { type: 'keyDown', text: '\r', ...key })
      await send('Input.dispatchKeyEvent', { type: 'keyUp', ...key })
    },
    // Puts files (full paths on this computer) into a file box, as if picked by hand.
    async setFiles(selector, files) {
      const found = await send('Runtime.evaluate', { expression: `document.querySelector(${JSON.stringify(selector)})` })
      if (!found.result.objectId) throw new Error(`Nothing on the page matches ${selector}`)
      await send('DOM.setFileInputFiles', { files, objectId: found.result.objectId })
    },
    // Taps the visible button, link or label with exactly this text. With
    // within, only inside the first element matching that CSS selector whose
    // text contains containing (for example one card in a list).
    async click(label, { within, containing = '' } = {}) {
      const scope = within
        ? `[...document.querySelectorAll(${JSON.stringify(within)})].find((box) => box.innerText.includes(${JSON.stringify(containing)}))`
        : 'document'
      const finder = `(() => { const scope = ${scope}; if (!scope) return null; return [...scope.querySelectorAll('button, a, [role="button"], label')].find((item) => item.getClientRects().length > 0 && item.innerText.trim() === ${JSON.stringify(label)}) ?? null })()`
      await tap(finder, `the "${label}" button${within ? ` in "${containing}"` : ''}`)
    },
    // Taps the first visible thing that matches a CSS selector.
    async clickSelector(selector) {
      await tap(`document.querySelector(${JSON.stringify(selector)})`, selector)
    },
    // Presses on the first thing that matches one CSS selector, carries it to
    // the middle of the first thing that matches another, and lets go: with
    // the mouse, or with a finger when touch is set. The move is made in small
    // steps, the way a hand does it. Both must be on screen together.
    // watch, when given, is called after every small step with the number of
    // the step (1 to steps) and the spot the finger is on by then. Two things
    // to know about a finger drag: a move reaches the page only with the next
    // picture the page draws, so wait a moment before measuring; and shot() in
    // the middle of one makes the browser report the finger at half its height
    // once, so take pictures during a mouse drag instead.
    async drag(fromSelector, toSelector, { touch = false, steps = 14, watch } = {}) {
      const from = await spotOf(`document.querySelector(${JSON.stringify(fromSelector)})`, fromSelector)
      const to = await js(
        `(() => { const el = document.querySelector(${JSON.stringify(toSelector)}); if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, inside: r.y >= 0 && r.bottom <= window.innerHeight } })()`,
      )
      if (!to) throw new Error(`Nothing on the page matches ${toSelector}`)
      if (!to.inside) throw new Error(`${toSelector} is not on screen together with ${fromSelector}, so nothing can be dragged onto it.`)
      const at = (step) => ({ x: from.x + ((to.x - from.x) * step) / steps, y: from.y + ((to.y - from.y) * step) / steps })
      if (touch) {
        await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at(0)] })
        for (let step = 1; step <= steps; step++) {
          await sleep(20)
          await send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [at(step)] })
          if (watch) await watch(step, at(step))
        }
        await sleep(60)
        await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
      } else {
        await send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...at(0) })
        await send('Input.dispatchMouseEvent', { type: 'mousePressed', ...at(0), button: 'left', buttons: 1, clickCount: 1 })
        for (let step = 1; step <= steps; step++) {
          await sleep(20)
          await send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...at(step), button: 'left', buttons: 1 })
          if (watch) await watch(step, at(step))
        }
        await sleep(60)
        await send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...at(steps), button: 'left', clickCount: 1 })
      }
    },
    // True when a visible button, link or label with exactly this text is on the page.
    has(label) {
      return js(`[...document.querySelectorAll('button, a, [role="button"], label')].some((item) => item.getClientRects().length > 0 && item.innerText.trim() === ${JSON.stringify(label)})`)
    },
    // The username the app is logged in as, read from the round account
    // button at the top of the listener screens. Empty when it is not there.
    account() {
      return js(`(document.querySelector(${JSON.stringify(ACCOUNT_BUTTON)})?.getAttribute('aria-label') ?? '').match(/@([a-z0-9_]+)/)?.[1] ?? ''`)
    },
    // True once the home page is showing for this account.
    atHomeAs(username, { timeout = 25000 } = {}) {
      return waitFor(async () => (await page.path()) === '/' && (await page.account()) === username, { timeout })
    },
    // Opens the account menu, where Log out and the way into the admin panel are.
    async openAccount() {
      if (await page.has('Log out')) return
      if (!(await waitFor(() => js(`Boolean(document.querySelector(${JSON.stringify(ACCOUNT_BUTTON)}))`)))) {
        throw new Error(`The page has no account button. It shows: ${await text()}`)
      }
      await page.clickSelector(ACCOUNT_BUTTON)
      await page.need('Log out')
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
