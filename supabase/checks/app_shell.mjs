// Check for step 1.10: the app as something a phone can install.
//
// It builds the app, serves the built copy from this computer, and looks at
// it in a hidden browser: the manifest (name, icons), the service worker and
// what it keeps on the device (the app's own files and nothing else), opening
// the app while the server is unreachable, and what happens when a newer copy
// of the app is published: a small note offers it, and nothing reloads until
// the person says so.
//
// It needs no account and changes nothing on the server.
//
// Run it with:   npm run app:check

import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, extname, join, normalize, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { reporter } from './lib/api.mjs'
import { openBrowser } from './lib/browser.mjs'

const projectDir = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const { check, finish } = reporter()
const show = (value) => JSON.stringify(value)

// --- Build, into a folder of its own -----------------------------------------------------
const folder = mkdtempSync(join(tmpdir(), 'music-app-'))
const site = join(folder, 'site')
const build = spawnSync(process.execPath, [join(projectDir, 'node_modules/vite/bin/vite.js'), 'build', '--outDir', site, '--emptyOutDir'], {
  cwd: projectDir,
  env: { ...process.env, BASE_PATH: '' },
  encoding: 'utf8',
})
if (build.status !== 0) {
  console.error(`The app did not build:\n${build.stdout}\n${build.stderr}`)
  rmSync(folder, { recursive: true, force: true })
  process.exit(1)
}

// --- A small server for the built copy, the way GitHub Pages serves it ---------------------
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
}
// While true the server answers nothing, like a phone without a connection.
let down = false
const asked = []
const server = createServer((request, response) => {
  if (down) {
    request.socket.destroy()
    return
  }
  const path = decodeURIComponent(new URL(request.url, 'http://localhost').pathname)
  asked.push(path)
  let file = join(site, normalize(path))
  let status = 200
  if (!file.startsWith(site) || !existsSync(file) || statSync(file).isDirectory()) {
    // The site's own page for an address it does not know, like GitHub's 404.html.
    status = path === '/' ? 200 : 404
    file = join(site, path === '/' ? 'index.html' : '404.html')
  }
  response.writeHead(status, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-cache' })
  response.end(readFileSync(file))
})
await new Promise((done) => server.listen(0, '127.0.0.1', done))
const address = `http://localhost:${server.address().port}`

let page
try {
  page = await openBrowser(address)
  const worker = (code) => page.js(`navigator.serviceWorker.getRegistration().then((registration) => { ${code} })`)
  // Everything the service worker has put on the device.
  const kept = () =>
    page.js(`caches.keys().then(async (names) => (await Promise.all(names.map(async (name) => (await (await caches.open(name)).keys()).map((request) => new URL(request.url))))).flat().map((url) => (url.origin === location.origin ? '' : url.origin) + url.pathname).sort())`)

  // --- The manifest -----------------------------------------------------------------------------
  await page.goto('/login')
  await page.need('No account yet?')
  const link = await page.js(`document.querySelector('link[rel="manifest"]')?.getAttribute('href') ?? ''`)
  const manifest = link ? await page.js(`fetch(${show(link)}).then((answer) => answer.json())`) : {}
  check('the page links a manifest: the app is called MUSIC and opens in its own window', manifest.name === 'MUSIC' && manifest.short_name === 'MUSIC' && manifest.display === 'standalone' && manifest.start_url === '/' && manifest.scope === '/', show(manifest))
  const icons = manifest.icons ?? []
  const sizes = await page.js(`Promise.all(${show(icons.map((icon) => icon.src))}.map((src) => new Promise((done) => { const picture = new Image(); picture.onload = () => done(picture.naturalWidth + 'x' + picture.naturalHeight); picture.onerror = () => done('missing'); picture.src = new URL(src, new URL(${show(link)}, location.href)).href })))`)
  check('it has its own icons at 192 and 512, and one that phones may cut to shape', show(sizes) === show(['192x192', '512x512', '512x512']) && show(icons.map((icon) => icon.sizes)) === show(sizes) && icons.filter((icon) => icon.purpose === 'maskable').length === 1, `${show(icons)} ${show(sizes)}`)
  const apple = await page.js(`(() => { const tag = document.querySelector('link[rel="apple-touch-icon"]'); return tag ? new Promise((done) => { const picture = new Image(); picture.onload = () => done(picture.naturalWidth); picture.onerror = () => done(0); picture.src = tag.href }) : 0 })()`)
  check('and an icon for the iPhone home screen', apple === 180, String(apple))

  // --- The service worker and what it keeps -------------------------------------------------------
  check('a service worker takes care of the whole app', await page.waitFor(() => page.js(`navigator.serviceWorker.ready.then((registration) => registration.scope === location.origin + '/' && Boolean(registration.active))`), { timeout: 30000 }))
  await page.waitFor(async () => (await kept()).some((path) => path === '/index.html'), { timeout: 30000 })
  const files = await kept()
  const has = (pattern) => files.some((path) => pattern.test(path))
  check('it keeps the app’s own files on the device: the page, the code, the styles, the fonts and the icons', has(/^\/index\.html$/) && has(/^\/assets\/index-.+\.js$/) && has(/^\/assets\/.+\.css$/) && has(/inter-latin-wght-normal.+\.woff2$/) && has(/ibm-plex-sans-arabic.+\.woff2$/) && has(/^\/icons\/icon-192\.png$/) && has(/^\/manifest\.webmanifest$/), show(files))
  check('and nothing else: only this site’s files, no sound and no pictures of covers', files.length > 0 && files.every((path) => /^\/(index\.html|favicon\.svg|manifest\.webmanifest|icons\/[a-z0-9-]+\.png|assets\/[A-Za-z0-9._-]+\.(js|css|woff2))$/.test(path)), show(files))
  check('alphabets nobody here reads are left on the server', !has(/cyrillic|greek|vietnamese/), show(files.filter((path) => /woff2$/.test(path))))

  // --- Without a connection ----------------------------------------------------------------------------
  await page.reload()
  await page.need('No account yet?')
  check('after the first visit the service worker serves the app', await page.waitFor(() => page.js('Boolean(navigator.serviceWorker.controller)')))
  down = true
  await page.goto('/release/not-a-real-one')
  check('with the server unreachable the app still opens, on any of its addresses', (await page.waitText('No account yet?')) && (await page.path()) === '/login', await page.text())
  check('in its own typeface', await page.js(`document.fonts.ready.then(() => document.fonts.check('16px "Inter Variable"'))`))
  down = false

  // --- A newer copy of the app --------------------------------------------------------------------------
  // The list of files inside the service worker gets a new mark for the page,
  // which is what a new build does.
  const workerFile = join(site, 'sw.js')
  const before = readFileSync(workerFile, 'utf8')
  const mark = /url:"index\.html",revision:"([0-9a-f]+)"|revision:"([0-9a-f]+)",url:"index\.html"/.exec(before)
  if (!mark) throw new Error('The service worker does not list index.html the way this check expects.')
  const old = mark[1] ?? mark[2]
  writeFileSync(workerFile, before.replace(old, old.slice(0, -1) + (old.endsWith('0') ? '1' : '0')))
  await page.goto('/login')
  await page.need('No account yet?')
  await page.js('window.checkMark = 1')
  await page.type('input[name="username"]', 'half_typed')
  await worker('return registration.update().then(() => true)')
  check('when a newer copy is published, a small note says so', await page.waitText('A newer MUSIC is ready.', { timeout: 30000 }), await page.text())
  await page.sleep(1500)
  check('nothing reloads by itself: what was being typed is still there', (await page.js('window.checkMark')) === 1 && (await page.js(`document.querySelector('input[name="username"]').value`)) === 'half_typed')
  check('the newer copy waits', await worker('return Boolean(registration.waiting)'))
  await page.shot('app-1-update-note')
  await page.click('Update')
  check('Update switches to it and loads the page again', await page.waitFor(async () => (await page.js('window.checkMark')) !== 1 && (await page.text()).includes('No account yet?') && !(await page.text()).includes('A newer MUSIC is ready.'), { timeout: 30000 }), await page.text())
  check('and nothing is left waiting', await page.waitFor(() => worker('return Boolean(registration.active) && !registration.waiting && !registration.installing')))

  check('no errors in the browser console', page.errors.length === 0, page.errors.join(' | '))
} catch (error) {
  check('the check ran to the end', false, error instanceof Error ? error.message : String(error))
} finally {
  await page?.close()
  server.closeAllConnections()
  server.close()
  rmSync(folder, { recursive: true, force: true })
}

finish()
