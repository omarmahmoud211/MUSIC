// Screen check for step 3.1: the waveform time bar and the three visualizers.
// A throwaway friend gets a throwaway EP of five songs. Four have an analysis
// file made here with a known shape (a waveform that rises from silence to
// full, bands that swell and fall) and are set to Glow, Bars, Particles and
// Auto; the fifth has a file the app cannot read. The check plays them in a
// real browser and looks at the waveform's bars, at what each visualizer
// paints and whether it moves, at a device that asks for less motion, and at
// the admin's picker with its silent preview.
//
// The release goes out to the throwaway friend only, so no real friend ever
// sees it. Everything is deleted at the end.
//
// Run it with the other screen checks:   npm run screens:check
// or alone:   node --env-file=.env.local supabase/checks/visualizer_screens.mjs [address of the app]

import { randomUUID } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { BAND_COUNT, encodeAnalysis, FRAMES_PER_SECOND, PEAK_COUNT } from '../../src/lib/analysis.ts'
import { hexToRgb } from '../../src/lib/color.ts'
import { autoStyle } from '../../src/lib/visualizer.ts'
import { barCount, WAVE_BAR, waveBars } from '../../src/lib/waveform.ts'
import { logIn, makeAccount, removeCheckReleases, reporter } from './lib/api.mjs'
import { openBrowser } from './lib/browser.mjs'
import { writePng } from './lib/png.mjs'
import { longSong, TEST_SONG_SECONDS } from './lib/songs.mjs'
import { CHECK_LABEL, removeCheckData } from './lib/sql.mjs'

const baseUrl = process.argv[2] ?? 'http://localhost:5173'
const title = `${CHECK_LABEL}: visualizer test`
const { check, finish } = reporter()
const show = (value) => JSON.stringify(value)

try {
  await fetch(baseUrl)
} catch {
  console.error(`Nothing answers at ${baseUrl}. Start the app first:  npm run dev`)
  process.exit(1)
}

const folder = mkdtempSync(join(tmpdir(), 'music-visualizer-'))
const coverFile = join(folder, 'cover.png')
writePng(coverFile, 600, 600, (x, y) => hexToRgb((x + y) % 300 < 150 ? '#1b1035' : '#ff5d8f'))
const PALETTE = ['#1b1035', '#ff5d8f', '#ffd166', '#06d6a0', '#f8f7ff']

// Each song is the three-second test tone four times over.
const TIMES = 4
const SONG_MS = Math.round(TEST_SONG_SECONDS * TIMES * 1000)
const FRAMES = Math.ceil((SONG_MS / 1000) * FRAMES_PER_SECOND)
// The waveform of every song here: it rises evenly from silence to full.
const PEAKS = Uint8Array.from({ length: PEAK_COUNT }, (_, at) => Math.round((at / (PEAK_COUNT - 1)) * 255))
// Bands that swell and fall, each a little after the one below it.
const swelling = Uint8Array.from({ length: FRAMES * BAND_COUNT }, (_, at) => Math.round(140 + 110 * Math.sin(Math.floor(at / BAND_COUNT) / 3 + (at % BAND_COUNT) / 2)))
// A song led by its bass, for Auto to pick Glow.
const bassLed = Uint8Array.from({ length: FRAMES * BAND_COUNT }, (_, at) => (at % BAND_COUNT < 4 ? 240 : at % BAND_COUNT < 10 ? 150 : 90))
const analysisFile = (levels) => encodeAnalysis({ duration: SONG_MS / 1000, peaks: PEAKS, levels })

const SONGS = [
  { title: 'Glow song', style: 'glow', analysis: analysisFile(swelling) },
  { title: 'Bars song', style: 'bars', analysis: analysisFile(swelling) },
  { title: 'Particles song', style: 'particles', analysis: analysisFile(swelling) },
  { title: 'Auto song', style: 'auto', analysis: analysisFile(bassLed) },
  { title: 'Plain song', style: 'auto', analysis: '{}' },
].map((song) => ({ ...song, id: randomUUID(), versionId: randomUUID() }))

const MINI = '[data-mini-player]'
const NOW = '[role="dialog"][aria-label="Now playing"]'
const SEEK = `${NOW} [role="slider"]`
const CANVAS = `${NOW} canvas[data-visualizer]`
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
  const adminLogin = await logIn(admin.username, admin.password)
  api = adminLogin.client
  const friendLogin = await logIn(friend.username, friend.password)
  await removeCheckReleases(api)
  const bucket = api.storage.from('media')

  // --- An EP that is out, for the throwaway friend only -----------------------------------
  // It does not lock shuffle: this check is about what the songs look like.
  const made = await api.from('releases').insert({ title, type: 'ep', shuffle_lock: false }).select().single()
  if (made.error) throw new Error(`Could not start a release: ${made.error.message}`)
  const id = made.data.id
  const cover = new Blob([readFileSync(coverFile)], { type: 'image/png' })
  const sound = longSong(TIMES)
  const setUp = [
    await api.from('releases').update({ audience_mode: 'selected' }).eq('id', id),
    await api.from('release_audience').insert({ release_id: id, user_id: friendLogin.id }),
    ...(await Promise.all(['cover.jpg', 'cover_blur.jpg'].map((name) => bucket.upload(`releases/${id}/${name}`, cover, { contentType: 'image/png', cacheControl: '3600', upsert: true })))),
    await api.from('releases').update({ cover_path: `releases/${id}/cover.jpg`, cover_blur_path: `releases/${id}/cover_blur.jpg`, palette: PALETTE }).eq('id', id),
  ]
  for (const song of SONGS) {
    const place = `songs/${song.id}/${song.versionId}`
    setUp.push(
      await bucket.upload(`${place}/audio.mp3`, new Blob([sound], { type: 'audio/mpeg' }), { contentType: 'audio/mpeg', cacheControl: '31536000' }),
      await bucket.upload(`${place}/analysis.json`, new Blob([song.analysis], { type: 'application/json' }), { contentType: 'application/json', cacheControl: '31536000' }),
      await api.rpc('add_track', { p_release_id: id, p_song_id: song.id, p_version_id: song.versionId, p_title: song.title, p_duration_ms: SONG_MS }),
      await api.from('songs').update({ visualizer_style: song.style }).eq('id', song.id),
    )
  }
  setUp.push(await api.rpc('publish_release', { p_release_id: id }))
  const problem = setUp.find((answer) => answer.error)?.error
  if (problem) throw new Error(`Could not make the release: ${problem.message}`)
  const [glow, bars, particles, auto, plain] = SONGS
  const styleOf = async (song) => {
    const { data, error } = await api.from('songs').select('visualizer_style').eq('id', song.id).single()
    if (error) throw new Error(`Could not read the song: ${error.message}`)
    return data.visualizer_style
  }

  // --- Helpers --------------------------------------------------------------------------------
  page = await openBrowser(baseUrl)
  const tidy = (text) => text.replace(/\s+/g, ' ').trim()
  const exists = (selector) => page.js(`Boolean(document.querySelector(${show(selector)}))`)
  const textOf = async (selector) => tidy(await page.js(`document.querySelector(${show(selector)})?.innerText ?? ''`))
  const attr = (selector, name) => page.js(`document.querySelector(${show(selector)})?.getAttribute(${show(name)}) ?? null`)
  const nowTitle = () => textOf(`${NOW} h1`)
  const playLabel = (where) => page.js(`document.querySelector(${show(where)})?.querySelector('button[aria-label="Play"], button[aria-label="Pause"]')?.getAttribute('aria-label') ?? ''`)
  const press = (where, label) => page.clickSelector(`${where} button[aria-label=${show(label)}]`)
  const second = async () => Number(await attr(SEEK, 'aria-valuenow'))
  // What a canvas shows, looked at through a coarse grid: how much of it is
  // painted at all, how much of its top third, and a fingerprint that changes
  // when the picture does.
  const picture = (selector) =>
    page.js(`(() => {
      const canvas = document.querySelector(${show(selector)})
      if (!canvas || canvas.width < 2 || canvas.height < 2) return null
      const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data
      const COLUMNS = 24, ROWS = 36
      let painted = 0, top = 0, bottom = 0
      const print = []
      for (let row = 0; row < ROWS; row++) {
        for (let column = 0; column < COLUMNS; column++) {
          const x = Math.floor(((column + 0.5) / COLUMNS) * canvas.width)
          const y = Math.floor(((row + 0.5) / ROWS) * canvas.height)
          const alpha = data[(y * canvas.width + x) * 4 + 3]
          print.push(alpha)
          if (alpha > 6) { painted += 1; if (row < ROWS / 3) top += 1; if (row >= (ROWS * 2) / 3) bottom += 1 }
        }
      }
      return { width: canvas.width, height: canvas.height, painted: painted / print.length, top: top / (print.length / 3), bottom: bottom / (print.length / 3), print: print.join(',') }
    })()`)
  // Whether the picture changes within a moment.
  const moves = async (selector, wait = 500) => {
    const before = await picture(selector)
    await page.sleep(wait)
    const after = await picture(selector)
    return Boolean(before && after && before.print !== after.print)
  }
  const sounding = () => page.waitFor(async () => (await playLabel(NOW)) === 'Pause' && (await page.js('navigator.mediaSession.playbackState')) === 'playing')
  const nextSong = async (song) => {
    await press(NOW, 'Next song')
    if (!(await page.waitFor(async () => (await nowTitle()) === song.title))) throw new Error(`"${song.title}" did not come on. The page shows: ${await page.text()}`)
    await sounding()
  }
  const logInAs = async (person) => {
    await page.goto('/login')
    await page.need('No account yet?')
    await page.type('input[name="username"]', person.username)
    await page.type('input[name="password"]', person.password)
    await page.click('Log in')
    if (!(await page.atHomeAs(person.username))) throw new Error(`Could not log in as ${person.username}. The page shows: ${await page.text()}`)
  }

  // --- The waveform ---------------------------------------------------------------------------
  await logInAs(friend)
  await page.goto(`/release/${id}`)
  await page.need('5 tracks')
  await page.clickSelector(`${ROWS}:nth-child(1) button`)
  if (!(await page.waitFor(() => exists(MINI)))) throw new Error(`The song did not start. The page shows: ${await page.text()}`)
  await press(MINI, 'Open the player')
  await page.waitFor(() => exists(NOW))
  await sounding()
  check('the time bar of a song with an analysis file is its waveform', await page.waitFor(() => exists(`${SEEK}[data-wave]`)), await attr(SEEK, 'class'))
  const wave = await page.js(`(() => {
    const bar = document.querySelector(${show(SEEK)})
    const heights = (layer) => [...bar.querySelectorAll(layer + ' rect')].map((rect) => Number(rect.getAttribute('height')))
    const lefts = [...bar.querySelectorAll('.wave-rest rect')].map((rect) => Number(rect.getAttribute('x')))
    return { width: bar.clientWidth, said: Number(bar.getAttribute('data-wave')), rest: heights('.wave-rest'), played: heights('.wave-played'), lefts, boxHeight: bar.clientHeight }
  })()`)
  const expected = waveBars(PEAKS, barCount(wave.width, PEAK_COUNT)).map((bar) => Math.max(bar * 48, WAVE_BAR))
  check('it has as many bars as fit across the screen', wave.said === expected.length && wave.rest.length === expected.length && expected.length >= 40, `${wave.said} bars across ${wave.width}px`)
  check(
    'each bar is as tall as its stretch of the song is loud: here, rising from a dot to the full height',
    wave.rest.every((height, at) => Math.abs(height - expected[at]) < 0.05) && wave.rest[0] <= 4 && Math.abs(wave.rest.at(-1) - 48) < 0.05 && wave.rest.every((height, at) => at === 0 || height >= wave.rest[at - 1]),
    show(wave.rest.slice(0, 6)),
  )
  check('the bars reach from edge to edge and stand a hair apart', wave.lefts[0] === 0 && Math.abs(wave.lefts.at(-1) + WAVE_BAR - wave.width) < 0.05 && wave.lefts[1] - wave.lefts[0] >= WAVE_BAR + 1.5 && wave.lefts[1] - wave.lefts[0] <= WAVE_BAR + 3, show(wave.lefts.slice(0, 3)))
  check('the played part is the same drawing, brighter, on top', show(wave.played) === show(wave.rest))
  const cut = () => page.js(`getComputedStyle(document.querySelector(${show(`${SEEK} .wave-played`)})).clipPath`)
  const cutShare = async () => Number(/inset\(0(?:px)? ([0-9.]+)%/.exec(await cut())?.[1] ?? 'NaN')
  const firstCut = await cutShare()
  await page.sleep(1200)
  const laterCut = await cutShare()
  check('the bright layer is cut off where the song is, and that place moves on', firstCut > 0 && laterCut < firstCut - 4 && laterCut > 50, `${firstCut} then ${laterCut} (${await cut()})`)
  await page.clickSelector(SEEK)
  check('a tap in the middle of the waveform jumps to the middle of the song', await page.waitFor(async () => Math.abs((await second()) - SONG_MS / 2000) <= 1.5), await second())
  check('the labels still say where the song is', /^0:0[5-9] -0:0[4-7]$/.test(await textOf(`${NOW} .seek + div`)), await textOf(`${NOW} .seek + div`))
  check('Now Playing with the waveform fits a phone screen', await page.js(`document.documentElement.scrollWidth <= window.innerWidth + 1 && document.querySelector(${show(SEEK)}).getBoundingClientRect().right <= window.innerWidth + 1`))

  // --- Glow -------------------------------------------------------------------------------------
  // Back to the start, so every style gets the whole song.
  await page.js(`document.querySelector(${show(SEEK)}).dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'Home' }))`)
  check('a song set to Glow has the Glow visualizer behind it', (await page.waitFor(() => exists(`${NOW} canvas[data-visualizer="glow"]`))) && (await attr(CANVAS, 'aria-hidden')) === 'true')
  await page.sleep(900)
  let seen = await picture(CANVAS)
  check('it fills the screen with soft color', seen !== null && seen.width >= 300 && seen.height >= 600 && seen.painted > 0.5, show(seen && { ...seen, print: undefined }))
  check('it moves with the music', await moves(CANVAS))
  check('the backdrop under it keeps still', !(await exists(`${NOW} .drift`)))
  await page.shot('visualizer-1-glow')
  await press(NOW, 'Pause')
  await page.waitFor(async () => (await playLabel(NOW)) === 'Play')
  await page.sleep(300)
  check('while the song is paused the picture stands still', !(await moves(CANVAS, 600)))
  await press(NOW, 'Play')
  await sounding()
  check('and it moves again when the song goes on', await moves(CANVAS))

  // --- Bars --------------------------------------------------------------------------------------
  await nextSong(bars)
  check('a song set to Bars has the Bars visualizer', await page.waitFor(() => exists(`${NOW} canvas[data-visualizer="bars"]`)), await attr(CANVAS, 'data-visualizer'))
  await page.sleep(900)
  seen = await picture(CANVAS)
  check('the bars stand along the foot of the screen and leave the top clear', seen !== null && seen.bottom > 0.4 && seen.top === 0, show(seen && { ...seen, print: undefined }))
  check('they move with the music', await moves(CANVAS))
  await page.shot('visualizer-2-bars')

  // --- Particles ---------------------------------------------------------------------------------
  await nextSong(particles)
  check('a song set to Particles has the Particles visualizer', await page.waitFor(() => exists(`${NOW} canvas[data-visualizer="particles"]`)), await attr(CANVAS, 'data-visualizer'))
  await page.sleep(900)
  seen = await picture(CANVAS)
  check('specks are scattered over the screen, most of it left dark', seen !== null && seen.painted > 0.004 && seen.painted < 0.35, show(seen && { ...seen, print: undefined }))
  check('they move', await moves(CANVAS, 900))
  await page.shot('visualizer-3-particles')

  // --- Auto, and a song without an analysis ---------------------------------------------------------
  await nextSong(auto)
  check('a song left on Auto gets the style its sound asks for: led by its bass, Glow', (await page.waitFor(() => exists(CANVAS))) && (await attr(CANVAS, 'data-visualizer')) === 'glow' && autoStyle({ levels: bassLed }) === 'glow', await attr(CANVAS, 'data-visualizer'))

  // A device that asks for less motion.
  await page.setLessMotion(true)
  check('a device that asks for less motion gets no visualizer', await page.waitFor(async () => !(await exists(CANVAS))))
  check('but still the waveform', await exists(`${SEEK}[data-wave]`))
  await page.setLessMotion(false)
  check('the visualizer is back when the device stops asking', await page.waitFor(() => exists(CANVAS)))

  await nextSong(plain)
  check('a song whose analysis file cannot be read has a plain time bar', (await page.waitFor(async () => !(await exists(`${SEEK}[data-wave]`)))) && (await exists(`${SEEK} .seek-track`)))
  check('and no visualizer: the release\'s colors drift slowly instead', !(await exists(CANVAS)) && (await exists(`${NOW} .drift`)))
  check('it plays like any other song', (await sounding()) && (await page.waitFor(async () => (await second()) >= 1)))

  // --- A laptop-sized screen -------------------------------------------------------------------------
  await page.setSize(1280, 800, false)
  await press(NOW, 'Previous song')
  await page.waitFor(async () => (await nowTitle()) === auto.title)
  await press(NOW, 'Previous song')
  await page.waitFor(async () => (await nowTitle()) === particles.title)
  await press(NOW, 'Previous song')
  if (!(await page.waitFor(async () => (await nowTitle()) === bars.title))) throw new Error(`Could not go back to "${bars.title}". The page shows: ${await page.text()}`)
  await sounding()
  await page.waitFor(() => exists(`${NOW} canvas[data-visualizer="bars"]`))
  await page.sleep(900)
  seen = await picture(CANVAS)
  const laptopBars = await attr(SEEK, 'data-wave')
  check('on a laptop the visualizer covers the whole window and the waveform has bars to match its width', seen !== null && seen.width >= 1200 && seen.bottom > 0.4 && Number(laptopBars) === barCount(await page.js(`document.querySelector(${show(SEEK)}).clientWidth`), PEAK_COUNT), `${laptopBars} bars, canvas ${seen?.width}`)
  await page.shot('visualizer-4-bars-laptop')
  await press(NOW, 'Pause')

  // --- What a friend cannot do ---------------------------------------------------------------------
  const forged = await friendLogin.client.from('songs').update({ visualizer_style: 'particles' }).eq('id', glow.id).select()
  check('a friend cannot change a song\'s visualizer', (forged.data ?? []).length === 0 && (await styleOf(glow)) === 'glow', show(forged.error ?? forged.data))

  // --- The admin's picker ----------------------------------------------------------------------------
  await page.goto('/')
  await page.openAccount()
  await page.click('Log out')
  await page.need('No account yet?')
  await logInAs(admin)
  await page.goto(`/admin/releases/${id}/tracks/${glow.id}`)
  await page.waitFor(() => exists('[data-song-look]'))
  const LOOK = '[data-song-look]'
  const PREVIEW = `${LOOK} [data-look-preview] canvas`
  const picked = () => page.js(`document.querySelector(${show(`${LOOK} input:checked`)})?.value ?? null`)
  const pick = (name) => page.clickSelector(`${LOOK} input[value=${show(name)}]`)
  check('the song page has the visualizer picker, on the style the song is set to', (await picked()) === 'glow' && (await page.js(`document.querySelectorAll(${show(`${LOOK} input[type="radio"]`)}).length`)) === 4, await picked())
  check('with a preview that is drawn and moves, without sound', (await page.waitFor(() => exists(`${PREVIEW}[data-visualizer="glow"]`))) && (await page.waitFor(async () => ((await picture(PREVIEW))?.painted ?? 0) > 0.3)) && (await moves(PREVIEW)) && (await page.js('navigator.mediaSession.playbackState')) !== 'playing')
  check('the line under it says what it shows', (await textOf(`${LOOK} [data-look-note]`)) === 'A silent preview of the loudest part of the song.', await textOf(`${LOOK} [data-look-note]`))
  await pick('particles')
  check('picking Particles is saved at once', await page.waitFor(async () => (await styleOf(glow)) === 'particles'), await styleOf(glow))
  check('and the preview changes to it', await page.waitFor(() => exists(`${PREVIEW}[data-visualizer="particles"]`)))
  await page.js(`document.querySelector(${show(LOOK)}).scrollIntoView({ block: 'start' })`)
  await page.sleep(500)
  await page.shot('visualizer-5-picker')
  await pick('auto')
  const autoPick = autoStyle({ levels: swelling })
  const label = { glow: 'Glow', bars: 'Bars', particles: 'Particles' }[autoPick]
  check(
    'Auto is saved, and the page says what it picks for this song',
    (await page.waitFor(async () => (await styleOf(glow)) === 'auto')) && (await page.waitFor(async () => (await textOf(`${LOOK} [data-look-note]`)) === `A silent preview of the loudest part of the song. For this song Auto picks ${label}.`)) && (await exists(`${PREVIEW}[data-visualizer="${autoPick}"]`)),
    await textOf(`${LOOK} [data-look-note]`),
  )
  await page.reload()
  await page.waitFor(() => exists('[data-song-look]'))
  check('the choice is still there after a reload', await page.waitFor(async () => (await picked()) === 'auto'), await picked())
  await pick('glow')
  await page.waitFor(async () => (await styleOf(glow)) === 'glow')
  check('the song page with the picker fits the screen', await page.js(`document.documentElement.scrollWidth <= window.innerWidth + 1`))

  await page.goto(`/admin/releases/${id}/tracks/${plain.id}`)
  await page.waitFor(() => exists('[data-song-look]'))
  check(
    'a song without a readable analysis file says so instead of showing a preview',
    (await page.waitFor(async () => (await textOf(`${LOOK} [data-look-preview]`)).startsWith('This song has no analysis file the app can read'))) && !(await exists(PREVIEW)),
    await textOf(`${LOOK} [data-look-preview]`),
  )

  check('no errors in the browser console', page.errors.length === 0, page.errors.join(' | '))
} catch (error) {
  check('the check ran to the end', false, error instanceof Error ? error.message : String(error))
} finally {
  try {
    if (api) {
      const left = await removeCheckReleases(api)
      check('the throwaway release, its songs and its files are deleted', left.releases + left.songs + left.files === 0, show(left))
    }
  } catch (error) {
    check('the throwaway release, its songs and its files are deleted', false, String(error))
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
