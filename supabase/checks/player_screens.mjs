// Screen check for step 1.7: drives a hidden browser through the player. A
// friend plays a real release (three real songs), and the check looks at the
// mini player, the Now Playing screen, the time bar (does it move smoothly,
// can it be tapped and moved with the keys), next and previous, a song
// starting by itself when the one before ends, repeat and shuffle, the queue
// and the credits sheets, the lock-screen title and cover, the track rows of
// the release page, and what happens on logging out.
//
// It uses throwaway accounts and a throwaway release on the real project. The
// release goes out to the throwaway friend only, so no real friend ever sees
// it. Everything is deleted at the end.
//
// Run it with the other screen checks:   npm run screens:check
// or alone:   node --env-file=.env.local supabase/checks/player_screens.mjs [address of the app]

import { randomUUID } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { hexToRgb } from '../../src/lib/color.ts'
import { buildTheme } from '../../src/lib/theme.ts'
import { logIn, makeAccount, removeCheckReleases, reporter } from './lib/api.mjs'
import { openBrowser } from './lib/browser.mjs'
import { writePng } from './lib/png.mjs'
import { longSong, TEST_SONG_SECONDS } from './lib/songs.mjs'
import { CHECK_LABEL, removeCheckData } from './lib/sql.mjs'

const baseUrl = process.argv[2] ?? 'http://localhost:5173'
const title = `${CHECK_LABEL}: player test`
const { check, finish } = reporter()
const show = (value) => JSON.stringify(value)

try {
  await fetch(baseUrl)
} catch {
  console.error(`Nothing answers at ${baseUrl}. Start the app first:  npm run dev`)
  process.exit(1)
}

const folder = mkdtempSync(join(tmpdir(), 'music-player-'))
const coverFile = join(folder, 'cover.png')
writePng(coverFile, 600, 600, (x, y) => {
  if (y < 360) return hexToRgb('#3b1d6e')
  if (x >= 420 && y >= 460) return hexToRgb('#ffb347')
  return hexToRgb(x < 300 ? '#1b6e63' : '#efe4ff')
})
const PALETTE = ['#3b1d6e', '#1b6e63', '#efe4ff', '#ffb347', '#6b3fb5']
// The first song is long enough to move around in; the other two are short,
// so the check can wait for them to end (but longer than the three seconds
// after which Previous starts a song again instead of going back).
const LONG_TIMES = 6
const SHORT_TIMES = 2
const SONGS = [
  { title: 'Opening', bytes: longSong(LONG_TIMES), seconds: TEST_SONG_SECONDS * LONG_TIMES, features: [] },
  { title: 'Middle', bytes: longSong(SHORT_TIMES), seconds: TEST_SONG_SECONDS * SHORT_TIMES, features: ['Guest One', 'Guest Two'] },
  { title: 'Closing', bytes: longSong(SHORT_TIMES), seconds: TEST_SONG_SECONDS * SHORT_TIMES, features: [] },
]

const MINI = '[data-mini-player]'
const NOW = '[role="dialog"][aria-label="Now playing"]'
const SEEK = `${NOW} [role="slider"]`
const ROWS = 'section[aria-labelledby="tracks-heading"] ol > li'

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
  const friendLogin = await logIn(friend.username, friend.password)
  await removeCheckReleases(api)
  const bucket = api.storage.from('media')

  // --- A release that is out, for the throwaway friend only ---------------------------
  // This check is about the player's own buttons, so the release does not
  // lock shuffle (the lock has its own check, shufflelock_screens.mjs).
  const made = await api.from('releases').insert({ title, type: 'ep', shuffle_lock: false }).select().single()
  if (made.error) throw new Error(`Could not start a release: ${made.error.message}`)
  const id = made.data.id
  const cover = new Blob([readFileSync(coverFile)], { type: 'image/png' })
  const setUp = [
    await api.from('releases').update({ audience_mode: 'selected' }).eq('id', id),
    await api.from('release_audience').insert({ release_id: id, user_id: friendLogin.id }),
    ...(await Promise.all(['cover.jpg', 'cover_blur.jpg'].map((name) => bucket.upload(`releases/${id}/${name}`, cover, { contentType: 'image/png', cacheControl: '3600', upsert: true })))),
    await api.from('releases').update({ cover_path: `releases/${id}/cover.jpg`, cover_blur_path: `releases/${id}/cover_blur.jpg`, palette: PALETTE }).eq('id', id),
  ]
  const songIds = []
  for (const song of SONGS) {
    const songId = randomUUID()
    const versionId = randomUUID()
    const place = `songs/${songId}/${versionId}`
    setUp.push(
      await bucket.upload(`${place}/audio.mp3`, new Blob([song.bytes], { type: 'audio/mpeg' }), { contentType: 'audio/mpeg', cacheControl: '31536000' }),
      await bucket.upload(`${place}/analysis.json`, new Blob(['{}'], { type: 'application/json' }), { contentType: 'application/json', cacheControl: '31536000' }),
      await api.rpc('add_track', { p_release_id: id, p_song_id: songId, p_version_id: versionId, p_title: song.title, p_duration_ms: Math.round(song.seconds * 1000) }),
    )
    if (song.features.length > 0) setUp.push(await api.from('songs').update({ features: song.features }).eq('id', songId))
    songIds.push(songId)
  }
  setUp.push(
    await api.from('credits').insert({ song_id: songIds[0], role: 'Producer', name: 'P One', position: 1 }),
    await api.from('credits').insert({ release_id: id, role: 'Mastering', name: 'M Two', position: 1 }),
    await api.rpc('publish_release', { p_release_id: id }),
  )
  const problem = setUp.find((answer) => answer.error)?.error
  if (problem) throw new Error(`Could not make the release: ${problem.message}`)
  const theme = buildTheme(PALETTE)

  // --- Helpers ---------------------------------------------------------------------------
  page = await openBrowser(baseUrl)
  const logInOnScreen = async (person) => {
    await page.goto('/login')
    await page.need('No account yet?')
    await page.type('input[name="username"]', person.username)
    await page.type('input[name="password"]', person.password)
    await page.click('Log in')
    if (!(await page.atHomeAs(person.username))) throw new Error(`Could not log in as ${person.username}. The page shows: ${await page.text()}`)
  }
  const exists = (selector) => page.js(`Boolean(document.querySelector(${show(selector)}))`)
  const textOf = (selector) => page.js(`document.querySelector(${show(selector)})?.innerText ?? ''`)
  const attr = (selector, name) => page.js(`document.querySelector(${show(selector)})?.getAttribute(${show(name)}) ?? null`)
  // Nothing sticks out to the right (decoration that is cut off at the edge does not count).
  const fitsScreen = () =>
    page.js(`document.documentElement.scrollWidth <= window.innerWidth + 1 &&
      [...document.querySelectorAll('#root *')].every((item) => item.closest('[aria-hidden="true"]') || item.getClientRects().length === 0 || item.getBoundingClientRect().right <= window.innerWidth + 1)`)
  // What a phone would show on its lock screen.
  const lockScreen = () =>
    page.js(`(() => { const m = navigator.mediaSession.metadata; return { state: navigator.mediaSession.playbackState, title: m?.title ?? null, artist: m?.artist ?? null, album: m?.album ?? null, covers: m?.artwork.length ?? 0 } })()`)
  // The seconds the time bar says the song is at.
  const second = async () => Number(await attr(SEEK, 'aria-valuenow'))
  const miniTitle = () => textOf(`${MINI} button[aria-label="Open the player"]`)
  const nowTitle = () => textOf(`${NOW} h1`)
  const playLabel = (where) => page.js(`document.querySelector(${show(where)})?.querySelector('button[aria-label="Play"], button[aria-label="Pause"]')?.getAttribute('aria-label') ?? ''`)
  const press = (where, label) => page.clickSelector(`${where} button[aria-label=${show(label)}]`)
  const sounding = () => page.waitFor(async () => (await playLabel(MINI)) === 'Pause' && (await lockScreen()).state === 'playing')
  // How the time bar moved over one second: the different places it was drawn at.
  const barSteps = () =>
    page.js(`new Promise((resolve) => {
      const bar = document.querySelector(${show(SEEK)})
      const seen = new Set()
      const start = performance.now()
      const look = () => {
        seen.add(bar.style.getPropertyValue('--part'))
        if (performance.now() - start < 1000) requestAnimationFrame(look)
        else resolve(seen.size)
      }
      requestAnimationFrame(look)
    })`)
  const key = (name) => page.js(`(() => { const bar = document.querySelector(${show(SEEK)}); bar.focus(); bar.dispatchEvent(new KeyboardEvent('keydown', { key: ${show(name)}, bubbles: true })) })()`)

  // --- Home: nothing plays yet ------------------------------------------------------------
  await logInOnScreen(friend)
  await page.need(title)
  check('before anything is played there is no mini player', !(await exists(MINI)))
  check('the newest release has a Play button, awake once its songs are known', await page.waitFor(() => page.js(`[...document.querySelectorAll('button')].some((button) => button.innerText.trim() === 'Play' && !button.disabled)`)), await page.text())
  await page.shot('player-1-home-phone')

  // --- Play from Home -----------------------------------------------------------------------
  await page.click('Play')
  check('Play starts the first song: the mini player comes up with its name', (await page.waitFor(async () => (await miniTitle()).includes('Opening'))) && (await miniTitle()).includes(title), await miniTitle())
  check('sound comes out, and the lock screen knows', await sounding(), show(await lockScreen()))
  check('the Play button of the release now says Pause', await page.waitFor(() => page.has('Pause')))
  const lock = await lockScreen()
  check('the lock screen shows the song, the release and the cover', lock.title === 'Opening' && lock.album === title && (await page.waitFor(async () => (await lockScreen()).covers === 1)), show(lock))
  // The browser gives the color back as "rgb(r, g, b)".
  const miniColors = await page.js(`(() => { const parts = getComputedStyle(document.querySelector(${show(MINI)})).getPropertyValue('--accent').match(/[0-9]+/g) ?? []; return '#' + parts.slice(0, 3).map((part) => Number(part).toString(16).padStart(2, '0')).join('') })()`)
  check('the mini player wears the colors of its release', miniColors === theme.accent, `${miniColors} / ${theme.accent}`)
  check('Home with the mini player fits a phone screen', await fitsScreen())
  await page.shot('player-2-home-playing-phone')

  // --- Now Playing ---------------------------------------------------------------------------
  await press(MINI, 'Open the player')
  check('the mini player opens the Now Playing screen', (await page.waitFor(() => exists(NOW))) && (await nowTitle()) === 'Opening' && (await page.path()) === '/', await nowTitle())
  check('it says where the song is playing from', (await textOf(`${NOW} header`)).includes('Playing from') && (await textOf(`${NOW} header`)).includes(title), await textOf(`${NOW} header`))
  // The first second after the screen comes up can be a slow one on a busy
  // computer, so the bar gets a few tries.
  check('the time bar moves smoothly: it is drawn at a new place many times a second', await page.waitFor(async () => (await barSteps()) >= 20, { timeout: 8000 }), await barSteps())
  const early = await second()
  await page.sleep(1300)
  check('and the seconds count up', (await second()) > early, `${early} -> ${await second()}`)
  check('Now Playing fits a phone screen', await fitsScreen())
  await page.sleep(500)
  await page.shot('player-3-now-playing-phone')

  await press(NOW, 'Pause')
  check('Pause stops the music', (await page.waitFor(async () => (await playLabel(NOW)) === 'Play' && (await lockScreen()).state === 'paused')) && (await playLabel(MINI)) === 'Play', show(await lockScreen()))
  const stopped = await second()
  await page.sleep(900)
  check('and the time bar stands still', (await second()) === stopped && (await barSteps()) === 1, `${stopped} -> ${await second()}`)
  await page.shot('player-4-paused-phone')

  // A tap in the middle of the bar goes to the middle of the song.
  const whole = Number(await attr(SEEK, 'aria-valuemax'))
  await page.clickSelector(SEEK)
  check('a tap on the time bar jumps there', await page.waitFor(async () => Math.abs((await second()) - whole / 2) <= 1.5), `${await second()} of ${whole}`)
  const middle = await second()
  await key('ArrowRight')
  check('the right arrow key goes five seconds on', await page.waitFor(async () => Math.abs((await second()) - (middle + 5)) <= 1), `${middle} -> ${await second()}`)
  await key('Home')
  check('the Home key goes to the start', await page.waitFor(async () => (await second()) === 0), await second())
  check('the bar says its place in words for a screen reader', /^0:00 of 0:1\d$/.test(await attr(SEEK, 'aria-valuetext')), await attr(SEEK, 'aria-valuetext'))

  // --- Next, previous, and a song that starts by itself ------------------------------------
  await press(NOW, 'Play')
  await sounding()
  await press(NOW, 'Next song')
  check('Next plays the second song, with its guests in the line under the title', (await page.waitFor(async () => (await nowTitle()) === 'Middle')) && (await textOf(`${NOW} h1 + p`)) === 'feat. Guest One, Guest Two', await textOf(`${NOW} h1 + p`))
  const advanced = await page.waitFor(async () => (await nowTitle()) === 'Closing' && (await playLabel(NOW)) === 'Pause', { timeout: 16000 })
  check('when it ends, the third song starts by itself', advanced, await nowTitle())
  check('and the lock screen follows', await page.waitFor(async () => (await lockScreen()).title === 'Closing'), show(await lockScreen()))
  check('after the last song the music stops', await page.waitFor(async () => (await playLabel(NOW)) === 'Play' && (await nowTitle()) === 'Closing', { timeout: 16000 }), await playLabel(NOW))
  await press(NOW, 'Previous song')
  check('Previous at the end of a song takes it back to its start', (await page.waitFor(async () => (await second()) === 0)) && (await nowTitle()) === 'Closing', `${await nowTitle()} at ${await second()}`)
  await press(NOW, 'Previous song')
  check('Previous at the start of a song goes back one song, and plays it', await page.waitFor(async () => (await nowTitle()) === 'Middle' && (await playLabel(NOW)) === 'Pause'), await nowTitle())

  // --- Repeat and shuffle -------------------------------------------------------------------
  const repeat = () => attr(`${NOW} button[data-repeat]`, 'data-repeat')
  check('repeat starts off', (await repeat()) === 'off')
  await page.clickSelector(`${NOW} button[data-repeat]`)
  await page.clickSelector(`${NOW} button[data-repeat]`)
  check('two taps make it repeat one song', (await page.waitFor(async () => (await repeat()) === 'one')) && (await attr(`${NOW} button[data-repeat]`, 'aria-label')).startsWith('Repeating this song'), await repeat())
  check('with repeat one, a song that ends plays again', (await page.waitFor(async () => (await nowTitle()) === 'Middle' && (await second()) >= 4, { timeout: 9000 })) && (await page.waitFor(async () => (await nowTitle()) === 'Middle' && (await second()) <= 2 && (await playLabel(NOW)) === 'Pause', { timeout: 9000 })), `${await nowTitle()} at ${await second()}`)
  await page.clickSelector(`${NOW} button[data-repeat]`)
  check('a third tap turns repeat off again', await page.waitFor(async () => (await repeat()) === 'off'))
  await press(NOW, 'Shuffle')
  check('Shuffle can be switched on', await page.waitFor(async () => (await attr(`${NOW} button[aria-label="Shuffle"]`, 'aria-pressed')) === 'true'))

  // --- The queue ----------------------------------------------------------------------------
  const SHEET = `${NOW} [role="dialog"]`
  await page.click('Up next')
  check('Up next lists the three songs, the one that is on first', (await page.waitFor(() => exists(`${SHEET}[aria-label="Up next"]`))) && (await page.js(`[...document.querySelectorAll(${show(`${SHEET} li`)})].length`)) === 3 && (await textOf(`${SHEET} li button[aria-current="true"]`)).includes('Middle') && (await textOf(`${SHEET} li`)).includes('Middle'), await textOf(SHEET))
  await page.sleep(600)
  check('the queue comes up from the bottom edge of the screen', await page.js(`Math.abs(document.querySelector(${show(SHEET)}).getBoundingClientRect().bottom - window.innerHeight) <= 1 && document.querySelector(${show(NOW)}).scrollTop === 0`))
  await page.shot('player-5-queue-phone')
  await page.js(`[...document.querySelectorAll(${show(`${SHEET} li button`)})].find((button) => button.innerText.includes('Opening')).click()`)
  check('a tap on a song in the queue plays it', await page.waitFor(async () => (await nowTitle()) === 'Opening'), await nowTitle())
  await press(SHEET, 'Close up next')
  check('the queue closes', await page.waitFor(async () => !(await exists(SHEET))))
  await press(NOW, 'Shuffle')
  await page.waitFor(async () => (await attr(`${NOW} button[aria-label="Shuffle"]`, 'aria-pressed')) === 'false')

  // --- The credits --------------------------------------------------------------------------
  await page.click('Credits')
  check('Credits shows who made the song, and who made the release', (await page.waitFor(async () => (await textOf(SHEET)).includes('P One'))) && /Producer\s+P One/.test(await textOf(SHEET)) && /Mastering\s+M Two/.test(await textOf(SHEET)), await textOf(SHEET))
  await page.sleep(600)
  await page.shot('player-6-credits-phone')
  await page.js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`)
  check('Escape closes the credits, not the player', (await page.waitFor(async () => !(await exists(SHEET)))) && (await exists(NOW)))

  // --- Closing the player ---------------------------------------------------------------------
  await press(NOW, 'Close the player')
  check('the player closes and the music goes on', (await page.waitFor(async () => !(await exists(NOW)))) && (await playLabel(MINI)) === 'Pause' && (await miniTitle()).includes('Opening'), await miniTitle())
  await press(MINI, 'Open the player')
  await page.waitFor(() => exists(NOW))
  await page.js('history.back()')
  check('the Back button closes it too, without leaving the page', (await page.waitFor(async () => !(await exists(NOW)))) && (await page.path()) === '/' && (await exists(MINI)), await page.path())

  // --- The release page ------------------------------------------------------------------------
  await page.click('Open')
  await page.need('3 tracks')
  check('on the release page the mini player is still there', (await page.path()) === `/release/${id}` && (await miniTitle()).includes('Opening') && (await playLabel(MINI)) === 'Pause', await miniTitle())
  const rowOn = () => textOf(`${ROWS} button[aria-current="true"]`)
  check('the row of the song that is on is marked', (await page.waitFor(async () => (await rowOn()).includes('Opening'))), await rowOn())
  check('the page has Play (now Pause) and Shuffle', (await page.has('Pause')) && (await page.has('Shuffle')))
  await page.clickSelector(`${ROWS}:nth-child(3) button`)
  check('a tap on a track plays it', (await page.waitFor(async () => (await miniTitle()).includes('Closing') && (await rowOn()).includes('Closing'))), await miniTitle())
  await page.clickSelector(`${ROWS}:nth-child(1) button`)
  await page.waitFor(async () => (await miniTitle()).includes('Opening') && (await playLabel(MINI)) === 'Pause')
  await page.clickSelector(`${ROWS}:nth-child(1) button`)
  check('a tap on the track that is on pauses it', await page.waitFor(async () => (await playLabel(MINI)) === 'Play' && (await page.has('Play'))), await playLabel(MINI))
  await page.js('window.scrollTo(0, document.body.scrollHeight)')
  await page.sleep(300)
  const covered = await page.js(`(() => { const mini = document.querySelector(${show(`${MINI} > div`)}).getBoundingClientRect(); const last = [...document.querySelectorAll('main *')].filter((item) => item.getClientRects().length > 0).reduce((low, item) => Math.max(low, item.getBoundingClientRect().bottom), 0); return last <= mini.top + 1 })()`)
  check('the mini player never covers the end of the page', covered)
  check('the release page with the mini player fits a phone screen', await fitsScreen())
  await page.shot('player-7-release-phone')
  await page.js('window.scrollTo(0, 0)')

  await page.click('Shuffle')
  check('Shuffle starts the release with shuffle on', (await sounding()) && (await page.waitFor(async () => (await miniTitle()) !== '')), await miniTitle())
  await page.click('MUSIC')
  check('going to another screen keeps the music playing', (await page.waitFor(async () => (await page.path()) === '/')) && (await exists(MINI)) && (await lockScreen()).state === 'playing', show(await lockScreen()))

  // --- A laptop-sized screen ---------------------------------------------------------------------
  await page.setSize(1280, 800)
  await page.sleep(300)
  await press(MINI, 'Open the player')
  await page.waitFor(() => exists(NOW))
  await page.sleep(700)
  check('Now Playing fits a laptop screen', await fitsScreen())
  await page.shot('player-8-now-playing-laptop')
  await press(NOW, 'Close the player')
  await page.waitFor(async () => !(await exists(NOW)))
  await page.shot('player-9-home-laptop')
  await page.setSize(390, 844, true)
  await page.sleep(300)

  // --- Logging out ---------------------------------------------------------------------------------
  await page.openAccount()
  await page.sleep(500)
  await page.shot('player-10-menu-phone')
  await page.click('Log out')
  await page.need('No account yet?')
  check('logging out stops the music and takes the player away', !(await exists(MINI)) && (await lockScreen()).state === 'none' && (await lockScreen()).title === null, show(await lockScreen()))

  check('no errors in the browser console', page.errors.length === 0, page.errors.join(' | '))
} catch (error) {
  check('the check ran to the end', false, error instanceof Error ? error.message : String(error))
} finally {
  try {
    const left = api ? await removeCheckReleases(api) : { releases: 0, songs: 0, files: 0 }
    check('the throwaway release, songs and files are deleted', left.releases + left.songs + left.files === 0, show(left))
  } catch (error) {
    check('the throwaway release, songs and files are deleted', false, String(error))
  }
  try {
    const left = removeCheckData(mine)
    check('the throwaway accounts and links are deleted', left.users + left.profiles + left.links === 0, show(left))
  } catch (error) {
    check('the throwaway accounts and links are deleted', false, String(error))
  }
  await page?.close()
  rmSync(folder, { recursive: true, force: true })
}

finish()
