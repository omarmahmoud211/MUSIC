// Screen check for step 1.4: drives a hidden browser through the Releases
// screen and the first wizard step. It starts a release, types a title, picks
// a type, uploads a cover from a real picture file, and then looks at what was
// stored: the cover's size and crop, the blurred copy, and the five colors.
//
// It uses throwaway accounts and one throwaway release on the real project,
// and deletes them at the end.
//
// Run it with the other screen checks:   npm run screens:check
// or alone:   node --env-file=.env.local supabase/checks/releases_screens.mjs [address of the app]

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { distance, hexToRgb, isHex, rgbToLab } from '../../src/lib/color.ts'
import { logIn, makeAccount, removeCheckReleases, reporter } from './lib/api.mjs'
import { openBrowser } from './lib/browser.mjs'
import { jpegSize, writePng } from './lib/png.mjs'
import { CHECK_LABEL, removeCheckData, sql } from './lib/sql.mjs'

const baseUrl = process.argv[2] ?? 'http://localhost:5173'
const title = `${CHECK_LABEL}: cover test`
const { check, finish } = reporter()
const show = (value) => JSON.stringify(value)

try {
  await fetch(baseUrl)
} catch {
  console.error(`Nothing answers at ${baseUrl}. Start the app first:  npm run dev`)
  process.exit(1)
}

// --- Test pictures -----------------------------------------------------------
const NAVY = '#14213d'
const ORANGE = '#fca311'
const PALE = '#e5e5e5'
const RED = '#d62828'
const MAGENTA = '#ff00ff'
const pictures = mkdtempSync(join(tmpdir(), 'music-pictures-'))
// Wider than tall. The magenta strips left and right must be cut off, leaving
// a 1000 x 1000 square: navy on top, orange and pale grey below, a red square.
const wide = join(pictures, 'wide.png')
writePng(wide, 1600, 1000, (x, y) => {
  if (x < 300 || x >= 1300) return hexToRgb(MAGENTA)
  const u = x - 300
  if (y < 500) return hexToRgb(NAVY)
  if (u < 500) return hexToRgb(ORANGE)
  if (u >= 672 && u < 828 && y >= 672 && y < 828) return hexToRgb(RED)
  return hexToRgb(PALE)
})
// Square and bigger than a cover may be: it must be shrunk to 1200 x 1200.
const PURPLE = '#3a0ca3'
const YELLOW = '#ffd60a'
const DARK = '#10002b'
const big = join(pictures, 'big.png')
writePng(big, 2400, 2400, (x, y) => hexToRgb(x < 1200 ? PURPLE : y < 1200 ? YELLOW : DARK))
// Small: allowed, but the admin is told it may look soft.
const small = join(pictures, 'small.png')
writePng(small, 300, 300, (x) => (x < 150 ? [200, 30, 30] : [30, 30, 200]))
// Not a picture at all.
const broken = join(pictures, 'broken.png')
writeFileSync(broken, 'these are words, not a picture')

const lab = (hex) => rgbToLab(...hexToRgb(hex))
const nearest = (palette, hex) => Math.min(...palette.map((color) => distance(lab(color), lab(hex))))
const near = (pixel, hex, slack = 14) => hexToRgb(hex).every((value, k) => Math.abs(value - pixel[k]) <= slack)

const mine = { usernames: [] }
let page
let api

try {
  try {
    removeCheckData()
  } catch {
    // Leftovers are cleared again at the end, after the files are gone.
  }
  const admin = await makeAccount({ admin: true })
  const friend = await makeAccount()
  mine.usernames.push(admin.username, friend.username)
  api = (await logIn(admin.username, admin.password)).client
  await removeCheckReleases(api)
  const bucket = api.storage.from('media')

  page = await openBrowser(baseUrl)
  const logInOnScreen = async (person) => {
    await page.goto('/login')
    await page.need('No account yet?')
    await page.type('input[name="username"]', person.username)
    await page.type('input[name="password"]', person.password)
    await page.click('Log in')
    const home = async () => (await page.path()) === '/' && (await page.account()) === person.username
    if (!(await page.waitFor(home, { timeout: 25000 }))) throw new Error(`Could not log in as ${person.username}. The page shows: ${await page.text()}`)
  }
  const fitsScreen = () => page.js('document.documentElement.scrollWidth <= window.innerWidth + 1')
  const heading = () => page.js(`document.querySelector('h1')?.innerText ?? ''`)
  const swatches = () => page.js(`[...document.querySelectorAll('ul[aria-label="Colors from the cover"] li')].map((item) => item.title)`)
  const picture = (alt) =>
    page.js(`(() => { const img = document.querySelector('img[alt="${alt}"]'); return img ? { src: img.src, width: img.naturalWidth, height: img.naturalHeight } : null })()`)
  // A fresh signed link, the way the app gets one. Each link is new on
  // purpose: the server's cache keeps answering an address it has already
  // served with the old file for up to an hour after the file was replaced.
  let linkCount = 0
  const freshLink = async (path) => {
    const { data, error } = await bucket.createSignedUrl(path, 120 + ++linkCount)
    if (error) throw new Error(`No link for ${path}: ${error.message}`)
    return data.signedUrl
  }
  const stored = async (path) => {
    const answer = await fetch(await freshLink(path))
    const bytes = Buffer.from(await answer.arrayBuffer())
    return { bytes: bytes.length, type: answer.headers.get('content-type'), ...jpegSize(bytes) }
  }
  // Opens a stored picture inside the browser and measures it: its size, the
  // biggest jump between two neighbouring pixels (sharp pictures have big
  // jumps, blurred ones do not), and a few single pixels.
  const look = async (path) => {
    const link = await freshLink(path)
    return page.js(`(async () => {
      const bitmap = await createImageBitmap(await (await fetch(${show(link)})).blob())
      const w = bitmap.width, h = bitmap.height
      const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h
      const context = canvas.getContext('2d'); context.drawImage(bitmap, 0, 0)
      const data = context.getImageData(0, 0, w, h).data
      const at = (x, y) => [data[(y * w + x) * 4], data[(y * w + x) * 4 + 1], data[(y * w + x) * 4 + 2]]
      const jump = (p, q) => Math.max(Math.abs(p[0] - q[0]), Math.abs(p[1] - q[1]), Math.abs(p[2] - q[2]))
      let steepest = 0
      const row = Math.floor(h * 0.75), column = Math.floor(w * 0.25)
      for (let x = 1; x < w; x++) steepest = Math.max(steepest, jump(at(x, row), at(x - 1, row)))
      for (let y = 1; y < h; y++) steepest = Math.max(steepest, jump(at(column, y), at(column, y - 1)))
      return { width: w, height: h, steepest, topLeft: at(4, Math.floor(h * 0.25)), bottomLeft: at(4, row), bottomRight: at(w - 5, row) }
    })()`)
  }
  const row = (id) => sql(`select title, type, status, cover_path, cover_blur_path, palette from public.releases where id = '${id}';`)[0]

  // A friend has no way in.
  await logInOnScreen(friend)
  await page.goto('/admin/releases')
  check('a friend who types the Releases address is refused', (await page.waitText('Admin only')) && !(await page.text()).includes('New release'), await page.text())
  await page.goto('/')
  await page.openAccount()
  await page.click('Log out')
  await page.need('No account yet?')

  // The admin opens Releases from the menu.
  await logInOnScreen(admin)
  await page.openAccount()
  await page.click('Open the admin panel')
  await page.need('Hi,')
  check('the dashboard has a Releases card', await page.waitFor(async () => /Releases\s+\d+\s/.test(await page.text())), await page.text())
  await page.click('Releases')
  check('the bottom menu opens the Releases screen', (await page.waitText('New release')) && (await page.path()) === '/admin/releases', await page.path())

  // Start a release.
  await page.click('New release')
  const opened = await page.waitFor(async () => /^\/admin\/releases\/[0-9a-f-]{36}$/.test(await page.path()))
  const id = (await page.path()).split('/').pop()
  check('New release opens the wizard on a fresh release', opened && (await page.waitText('No cover yet')), await page.path())
  await page.type('input[name="title"]', title)
  check('the typed title saves by itself', await page.waitFor(async () => (await heading()) === title), await heading())
  let saved = row(id)
  check('the release is a draft in the database, with that title', saved?.status === 'draft' && saved.title === title && saved.type === 'single' && saved.cover_path === null, show(saved))
  check('the screen says friends cannot see a draft', (await page.text()).includes('Friends cannot see a draft'))

  await page.click('EP')
  const typeShown = () => page.js(`document.querySelector('h1')?.nextElementSibling?.innerText ?? ''`)
  check('picking a type saves at once', await page.waitFor(async () => (await typeShown()).includes('EP')), await typeShown())
  check('and reaches the database', row(id)?.type === 'ep')

  // Upload a cover that is not square.
  await page.setFiles('input[name="cover"]', [wide])
  const gotColors = await page.waitFor(async () => (await swatches()).length === 5, { timeout: 40000 })
  check('after picking a picture the five colors show up', gotColors, await page.text())
  saved = row(id)
  const palette = Array.isArray(saved?.palette) ? saved.palette : []
  check(
    'the release now knows its cover, its blurred copy and five colors',
    saved?.cover_path === `releases/${id}/cover.jpg` && saved.cover_blur_path === `releases/${id}/cover_blur.jpg` && palette.length === 5 && palette.every(isHex),
    show(saved),
  )
  check('the colors on screen are the saved ones', show(await swatches()) === show(palette), show(await swatches()))
  check('the colors are the real colors of the picture', [NAVY, ORANGE, PALE, RED].every((hex) => nearest(palette, hex) < 0.03), palette.join(' '))
  check('the cut-off strips left no color behind', nearest(palette, MAGENTA) > 0.15, palette.join(' '))
  check('the screen says the picture was cut to a square', (await page.text()).includes('was not square'), await page.text())

  let cover = await stored(`releases/${id}/cover.jpg`)
  let blur = await stored(`releases/${id}/cover_blur.jpg`)
  check('the stored cover is a square JPEG, not made bigger than the picture was', cover.width === 1000 && cover.height === 1000 && cover.type === 'image/jpeg', show(cover))
  check('the stored blurred copy is a small JPEG (256 x 256, a few kB)', blur.width === 256 && blur.height === 256 && blur.type === 'image/jpeg' && blur.bytes < 20000, show(blur))
  let seen = await look(`releases/${id}/cover.jpg`)
  check(
    'the cover is the middle of the picture, in the right colors',
    near(seen.topLeft, NAVY) && near(seen.bottomLeft, ORANGE) && near(seen.bottomRight, PALE),
    show(seen),
  )
  check('the cover is sharp', seen.steepest >= 100, show(seen))
  seen = await look(`releases/${id}/cover_blur.jpg`)
  check('the blurred copy has no sharp edge left in it', seen.steepest <= 12, show(seen))
  let shown = await picture('The cover')
  const shownBlur = await picture('The blurred copy of the cover')
  check('the screen shows the cover and the blurred copy', shown?.width === 1000 && shownBlur?.width === 256, show([shown, shownBlur]))
  await page.shot('releases-1-basics-phone')
  check('the wizard fits a phone screen', await fitsScreen())

  // Come back later: everything is still there, now loaded from the server.
  await page.reload()
  await page.need('Colors from the cover')
  const again = await page.waitFor(async () => (await picture('The cover'))?.width === 1000 && (await picture('The blurred copy of the cover'))?.width === 256)
  shown = await picture('The cover')
  const typed = await page.js(`({ title: document.querySelector('input[name="title"]').value, type: document.querySelector('input[name="type"]:checked')?.value })`)
  check(
    'after a reload the title, type, colors and cover are still there',
    again && typed.title === title && typed.type === 'ep' && show(await swatches()) === show(palette) && shown.src.includes(`/storage/v1/object/sign/media/releases/${id}/cover.jpg`),
    show([typed, shown]),
  )

  // Replace the cover with a bigger, square picture.
  await page.setFiles('input[name="cover"]', [big])
  const changed = await page.waitFor(async () => {
    const now = await swatches()
    return now.length === 5 && show(now) !== show(palette)
  }, { timeout: 40000 })
  cover = await stored(`releases/${id}/cover.jpg`)
  const second = row(id)?.palette ?? []
  check('a bigger picture replaces the cover and is shrunk to 1200 x 1200', changed && cover.width === 1200 && cover.height === 1200, show(cover))
  check('the colors follow the new cover', [PURPLE, YELLOW].every((hex) => nearest(second, hex) < 0.03) && nearest(second, ORANGE) > 0.1, second.join(' '))
  check('a square picture gets no warning', !(await page.text()).includes('was not square') && !(await page.text()).includes('may look soft'), await page.text())
  seen = await look(`releases/${id}/cover.jpg`)
  check('the stored cover is the new one', near(seen.topLeft, PURPLE) && near(seen.bottomRight, DARK), show(seen))

  // A file that is not a picture changes nothing.
  await page.setFiles('input[name="cover"]', [broken])
  check('a file that is not a picture is refused with a clear message', await page.waitText('could not be opened as a picture'), await page.text())
  check('and the cover stays as it was', show(row(id)?.palette) === show(second) && show(await swatches()) === show(second))

  // A small picture is accepted, with a warning.
  await page.setFiles('input[name="cover"]', [small])
  check('a small picture is accepted, with a warning that it may look soft', await page.waitText('only 300 × 300 pixels', { timeout: 40000 }), await page.text())
  cover = await stored(`releases/${id}/cover.jpg`)
  check('it is stored at its own size, not blown up', cover.width === 300 && cover.height === 300, show(cover))
  blur = await stored(`releases/${id}/cover_blur.jpg`)
  check('its blurred copy is still 256 x 256', blur.width === 256 && blur.height === 256, show(blur))

  // Change the title and leave at once: the list must already show it.
  check('the first step leads on to the tracks', await page.has('Next: Tracks'))
  await page.type('input[name="title"]', `${title} 2`)
  await page.click('← All releases')
  check('the link at the top goes back to the list', await page.waitFor(async () => (await page.path()) === '/admin/releases'), await page.path())
  const CARDS = 'main li'
  const hasCard = (words) => page.js(`[...document.querySelectorAll('${CARDS}')].some((card) => card.innerText.includes(${show(words)}))`)
  check('a title typed just before leaving is saved and shown', await page.waitFor(() => hasCard(`${title} 2`)), await page.text())
  const cardText = await page.js(`[...document.querySelectorAll('${CARDS}')].find((card) => card.innerText.includes(${show(`${title} 2`)}))?.innerText ?? ''`)
  check('the list shows it as a draft EP without tracks', cardText.includes('Draft') && cardText.includes('EP · no tracks yet · started'), cardText)
  const thumb = await page.waitFor(() =>
    page.js(`(() => { const card = [...document.querySelectorAll('${CARDS}')].find((item) => item.innerText.includes(${show(`${title} 2`)})); const img = card?.querySelector('img'); return Boolean(img && img.naturalWidth > 0) })()`),
  )
  check('with its cover as a small picture', thumb)
  await page.shot('releases-2-list-phone')
  check('the list fits a phone screen', await fitsScreen())

  await page.click('Edit', { within: CARDS, containing: `${title} 2` })
  check('Edit opens the wizard again', (await page.waitFor(async () => (await page.path()) === `/admin/releases/${id}`)) && (await page.waitFor(async () => (await heading()) === `${title} 2`)), await page.path())
  await page.click('← All releases')
  await page.waitFor(async () => (await page.path()) === '/admin/releases')

  // A laptop-sized screen.
  await page.setSize(1280, 800, false)
  await page.goto(`/admin/releases/${id}`)
  await page.need('Colors from the cover')
  await page.waitFor(async () => (await picture('The cover'))?.width === 300)
  check('on a laptop the wizard fits and the side menu has Releases', (await fitsScreen()) && (await page.js(`[...document.querySelectorAll('aside a')].some((link) => link.innerText.trim() === 'Releases')`)))
  await page.shot('releases-3-basics-laptop')
  await page.click('Releases')
  await page.waitFor(() => hasCard(`${title} 2`))
  await page.shot('releases-4-list-laptop')

  // Delete the draft.
  await page.click('Delete', { within: CARDS, containing: `${title} 2` })
  check('deleting a release asks first', await page.waitText('Its cover is deleted too'), await page.text())
  await page.click('Cancel', { within: CARDS, containing: `${title} 2` })
  check('Cancel keeps it', (await page.waitFor(() => page.has('Delete'))) && row(id)?.title === `${title} 2`)
  await page.click('Delete', { within: CARDS, containing: `${title} 2` })
  await page.click('Yes, delete', { within: CARDS, containing: `${title} 2` })
  check('Yes removes it from the list', await page.waitFor(async () => !(await hasCard(`${title} 2`))), await page.text())
  const files = await bucket.list(`releases/${id}`)
  check('the release and both of its files are really gone', row(id) === undefined && files.data?.length === 0, show([row(id), files.data]))

  // Addresses that lead nowhere.
  await page.goto(`/admin/releases/${id}`)
  check('the address of a deleted release says so', await page.waitText('No such release'), await page.text())
  await page.goto('/admin/releases/not-a-release')
  check('so does a made-up address', await page.waitText('No such release'), await page.text())

  check('no errors in the browser console', page.errors.length === 0, page.errors.join(' | '))
} catch (error) {
  check('the check ran to the end', false, error instanceof Error ? error.message : String(error))
} finally {
  try {
    const left = api ? await removeCheckReleases(api) : { releases: 0, songs: 0, files: 0 }
    check('the throwaway release and files are deleted', left.releases + left.songs + left.files === 0, show(left))
  } catch (error) {
    check('the throwaway release and files are deleted', false, String(error))
  }
  try {
    const left = removeCheckData(mine)
    check('the throwaway accounts and links are deleted', left.users + left.profiles + left.links === 0, show(left))
  } catch (error) {
    check('the throwaway accounts and links are deleted', false, String(error))
  }
  await page?.close()
  rmSync(pictures, { recursive: true, force: true })
}

finish()
