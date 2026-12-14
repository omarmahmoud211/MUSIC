// Screen check for step 3.2: loop videos and immersive mode.
// A throwaway admin gives one song of a throwaway EP a loop video through the
// real screen (after trying files that must be refused). A throwaway friend
// then plays the EP in a real browser: the video behind the song, the words on
// top of it, a device that asks for less motion, and immersive mode with its
// fading controls and its keys. At the end the admin takes the video away.
//
// The release goes out to the throwaway friend only, so no real friend ever
// sees it. Everything is deleted at the end.
//
// Run it with the other screen checks:   npm run screens:check
// or alone:   node --env-file=.env.local supabase/checks/loopvideo_screens.mjs [address of the app]

import { randomUUID } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { BAND_COUNT, encodeAnalysis, FRAMES_PER_SECOND, PEAK_COUNT } from '../../src/lib/analysis.ts'
import { hexToRgb } from '../../src/lib/color.ts'
import { logIn, makeAccount, removeCheckReleases, reporter } from './lib/api.mjs'
import { openBrowser } from './lib/browser.mjs'
import { writePng } from './lib/png.mjs'
import { longSong, TEST_SONG_SECONDS } from './lib/songs.mjs'
import { CHECK_LABEL, removeCheckData } from './lib/sql.mjs'

const baseUrl = process.argv[2] ?? 'http://localhost:5173'
const title = `${CHECK_LABEL}: loop video test`
const { check, finish } = reporter()
const show = (value) => JSON.stringify(value)

try {
  await fetch(baseUrl)
} catch {
  console.error(`Nothing answers at ${baseUrl}. Start the app first:  npm run dev`)
  process.exit(1)
}

// The files the admin picks: a good clip, one that is too long (both made
// once with a video tool and kept beside the checks), and three made here.
const fixture = (name) => fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url))
const goodClip = fixture('loop.mp4')
const longClip = fixture('loop-too-long.mp4')
const folder = mkdtempSync(join(tmpdir(), 'music-loopvideo-'))
const coverFile = join(folder, 'cover.png')
writePng(coverFile, 600, 600, (x, y) => hexToRgb((x + y) % 300 < 150 ? '#10243a' : '#ffb347'))
const bigClip = join(folder, 'big.mp4')
writeFileSync(bigClip, new Uint8Array(Math.round(8.5 * 1024 * 1024)))
const fakeClip = join(folder, 'fake.mp4')
writeFileSync(fakeClip, 'This is a text file that somebody named like a video.')
const PALETTE = ['#10243a', '#ffb347', '#7bdff2', '#f7f7ff', '#b8336a']

// Each song is the three-second test tone ten times over: long enough to
// look around in without the next song coming on.
const TIMES = 10
const SONG_MS = Math.round(TEST_SONG_SECONDS * TIMES * 1000)
const FRAMES = Math.ceil((SONG_MS / 1000) * FRAMES_PER_SECOND)
const PEAKS = Uint8Array.from({ length: PEAK_COUNT }, (_, at) => 60 + Math.round(180 * Math.abs(Math.sin(at / 40))))
const swelling = Uint8Array.from({ length: FRAMES * BAND_COUNT }, (_, at) => Math.round(140 + 110 * Math.sin(Math.floor(at / BAND_COUNT) / 3 + (at % BAND_COUNT) / 2)))
const analysis = encodeAnalysis({ duration: SONG_MS / 1000, peaks: PEAKS, levels: swelling })
const WORDS = [
  { t: 0, text: 'The first line of the song' },
  { t: 4, text: 'Then comes a second line' },
  { t: 8, text: 'A third one follows it' },
  { t: 12, text: 'And this is the last line' },
]

const SONGS = [
  { title: 'Video song', style: 'glow', lyrics: WORDS },
  { title: 'Words song', style: 'bars', lyrics: WORDS },
  { title: 'Plain song', style: 'glow', lyrics: null },
].map((song) => ({ ...song, id: randomUUID(), versionId: randomUUID() }))

const MINI = '[data-mini-player]'
const NOW = '[role="dialog"][aria-label="Now playing"]'
const SEEK = `${NOW} [role="slider"]`
const VIDEO = `${NOW} video[data-loop-video]`
const CANVAS = `${NOW} canvas[data-visualizer]`
const STAGE = `${NOW} [data-immersive]`
const ROWS = 'section[aria-labelledby="tracks-heading"] ol > li'
const LOOP = '[data-song-loop]'
const PICK = `${LOOP} input[type="file"]`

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
  const outsider = await makeAccount()
  mine.usernames.push(admin.username, friend.username, outsider.username)
  const adminLogin = await logIn(admin.username, admin.password)
  api = adminLogin.client
  const friendLogin = await logIn(friend.username, friend.password)
  const outsiderLogin = await logIn(outsider.username, outsider.password)
  await removeCheckReleases(api)
  const bucket = api.storage.from('media')

  // --- An EP that is out, for the throwaway friend only -----------------------------------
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
      await bucket.upload(`${place}/analysis.json`, new Blob([analysis], { type: 'application/json' }), { contentType: 'application/json', cacheControl: '31536000' }),
      await api.rpc('add_track', { p_release_id: id, p_song_id: song.id, p_version_id: song.versionId, p_title: song.title, p_duration_ms: SONG_MS }),
      await api.from('songs').update({ visualizer_style: song.style }).eq('id', song.id),
    )
    if (song.lyrics) setUp.push(await api.from('song_versions').update({ lyrics: song.lyrics, lyrics_plain: song.lyrics.map((line) => line.text).join('\n') }).eq('id', song.versionId))
  }
  setUp.push(await api.rpc('publish_release', { p_release_id: id }))
  const problem = setUp.find((answer) => answer.error)?.error
  if (problem) throw new Error(`Could not make the release: ${problem.message}`)
  const [video, words, plain] = SONGS
  const savedPath = async () => {
    const { data, error } = await api.from('songs').select('loop_video_path').eq('id', video.id).single()
    if (error) throw new Error(`Could not read the song: ${error.message}`)
    return data.loop_video_path
  }
  // The loop videos in the song's folder, by name.
  const clipsInStorage = async () => {
    const { data, error } = await bucket.list(`songs/${video.id}`, { limit: 100 })
    if (error) throw new Error(`Could not list the song's files: ${error.message}`)
    return data.filter((entry) => entry.id !== null).map((entry) => entry.name)
  }

  // --- Helpers --------------------------------------------------------------------------------
  page = await openBrowser(baseUrl)
  const tidy = (text) => text.replace(/\s+/g, ' ').trim()
  const exists = (selector) => page.js(`Boolean(document.querySelector(${show(selector)}))`)
  const textOf = async (selector) => tidy(await page.js(`document.querySelector(${show(selector)})?.innerText ?? ''`))
  const attr = (selector, name) => page.js(`document.querySelector(${show(selector)})?.getAttribute(${show(name)}) ?? null`)
  const css = (selector, property) => page.js(`(() => { const found = document.querySelector(${show(selector)}); return found ? getComputedStyle(found)[${show(property)}] : null })()`)
  const playLabel = (where) => page.js(`document.querySelector(${show(where)})?.querySelector('button[aria-label="Play"], button[aria-label="Pause"]')?.getAttribute('aria-label') ?? ''`)
  const press = (where, label) => page.clickSelector(`${where} button[aria-label=${show(label)}]`)
  const titleIn = (where) => textOf(`${where} h1`)
  // Whether a background has a shade that runs from left to right. (The
  // built site writes "to right" as "90deg": the same direction.)
  const sideways = (background) => background.includes('to right') || background.includes('90deg')
  const sounding = () => page.waitFor(async () => (await page.js('navigator.mediaSession.playbackState')) === 'playing')
  // A key pressed with nothing in particular in focus.
  const key = (name, on = 'document.body') => page.js(`${on}.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: ${show(name)} }))`)
  const secondAt = async (slider) => Number(await attr(slider, 'aria-valuenow'))
  // What a video element is doing.
  const clip = (selector) =>
    page.js(`(() => {
      const video = document.querySelector(${show(selector)})
      if (!video) return null
      const box = video.getBoundingClientRect()
      return { muted: video.muted, loop: video.loop, paused: video.paused, time: video.currentTime, length: video.duration, width: video.videoWidth, ready: video.readyState, fit: getComputedStyle(video).objectFit, covers: box.left <= 0 && box.top <= 0 && box.right >= window.innerWidth && box.bottom >= window.innerHeight }
    })()`)
  // Whether a video shows new pictures over a moment. A loop starts over, so
  // "the time changed" is the question, not "the time went up".
  const runs = async (selector, wait = 500) => {
    const before = await clip(selector)
    await page.sleep(wait)
    const after = await clip(selector)
    return Boolean(before && after && before.time !== after.time && !after.paused)
  }
  // How wide the pictures of the cover are that are on the screen right now.
  const coverWidths = (where) =>
    page.js(`[...document.querySelectorAll(${show(`${where} img`)})].map((image) => Math.round(image.getBoundingClientRect().width)).filter((width) => width > 0)`)
  // A fingerprint of a canvas that changes when its picture does.
  const print = (selector) =>
    page.js(`(() => {
      const canvas = document.querySelector(${show(selector)})
      if (!canvas || canvas.width < 2 || canvas.height < 2) return null
      const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data
      const marks = []
      for (let row = 0; row < 30; row++) for (let column = 0; column < 20; column++) marks.push(data[(Math.floor(((row + 0.5) / 30) * canvas.height) * canvas.width + Math.floor(((column + 0.5) / 20) * canvas.width)) * 4 + 3])
      return marks.join(',')
    })()`)
  const moves = async (selector, wait = 500) => {
    const before = await print(selector)
    await page.sleep(wait)
    const after = await print(selector)
    return Boolean(before && after && before !== after)
  }
  const logInAs = async (person) => {
    await page.goto('/login')
    await page.need('No account yet?')
    await page.type('input[name="username"]', person.username)
    await page.type('input[name="password"]', person.password)
    await page.click('Log in')
    if (!(await page.atHomeAs(person.username))) throw new Error(`Could not log in as ${person.username}. The page shows: ${await page.text()}`)
  }
  const logOut = async () => {
    await page.goto('/')
    await page.openAccount()
    await page.click('Log out')
    await page.need('No account yet?')
  }
  const problemSays = async (start) => (await page.waitFor(async () => (await textOf(`${LOOP} [data-loop-problem]`)).startsWith(start), { timeout: 20000 })) && (await page.waitFor(async () => !(await page.has('Checking the video…'))))

  // --- The admin gives a song its loop video -----------------------------------------------
  await page.setSize(1280, 800, false)
  await logInAs(admin)
  await page.goto(`/admin/releases/${id}/tracks/${video.id}`)
  await page.waitFor(() => exists(LOOP))
  check('the song page has a Loop video card, empty at first', (await attr(LOOP, 'data-song-loop')) === 'none' && (await page.has('Choose a video')) && !(await exists(`${LOOP} video`)), await textOf(LOOP))
  check('it says what a loop video has to be', (await textOf(LOOP)).includes('MP4 file, 10 seconds at most and 8 MB at most'), await textOf(LOOP))

  await page.setFiles(PICK, [coverFile])
  check('a picture is refused, with the reason', await problemSays('A loop video has to be an MP4 file.'), await textOf(`${LOOP} [data-loop-problem]`))
  await page.setFiles(PICK, [longClip])
  check('a clip longer than ten seconds is refused, with its length', await problemSays('This video is 11.6 seconds long. A loop video can be 10 seconds at most'), await textOf(`${LOOP} [data-loop-problem]`))
  await page.setFiles(PICK, [bigClip])
  check('a file over 8 MB is refused, with its size', await problemSays('This video is 8.5 MB. A loop video can be 8 MB at most'), await textOf(`${LOOP} [data-loop-problem]`))
  await page.setFiles(PICK, [fakeClip])
  check('a file that is only named like an MP4 is refused', await problemSays('This file is named like an MP4 but is not one.'), await textOf(`${LOOP} [data-loop-problem]`))
  check('nothing was uploaded or saved by any of them', (await savedPath()) === null && (await clipsInStorage()).length === 0 && (await attr(LOOP, 'data-song-loop')) === 'none', `${await savedPath()} ${show(await clipsInStorage())}`)

  await page.setFiles(PICK, [goodClip])
  check('a good clip is uploaded and becomes the song\'s loop video', await page.waitFor(async () => (await attr(LOOP, 'data-song-loop')) === 'set', { timeout: 60000 }), await textOf(LOOP))
  const firstPath = await savedPath()
  check('it is kept in the song\'s own folder, and the song points at it', new RegExp(`^songs/${video.id}/loop-[0-9a-f]{8}\\.mp4$`).test(firstPath ?? '') && show(await clipsInStorage()) === show([firstPath?.split('/').pop()]), `${firstPath} ${show(await clipsInStorage())}`)
  check('the earlier refusal is gone from the card', !(await exists(`${LOOP} [data-loop-problem]`)))
  const PREVIEW = `${LOOP} [data-loop-preview] video`
  check('the card shows the clip playing, silent, over and over', (await page.waitFor(async () => ((await clip(PREVIEW))?.ready ?? 0) >= 2, { timeout: 20000 })) && (await runs(PREVIEW)) && (await clip(PREVIEW)).muted && (await clip(PREVIEW)).loop, show(await clip(PREVIEW)))
  check('and says how long and how big it is', (await textOf(`${LOOP} [data-loop-note]`)).startsWith('2.0 seconds, 62 KB. On a phone the clip fills the whole screen'), await textOf(`${LOOP} [data-loop-note]`))
  check('the visualizer card says the video plays in its place', (await textOf('[data-song-look] [data-look-overruled]')).startsWith('This song has a loop video'), await textOf('[data-song-look]'))
  check('the button now offers to replace it', (await page.has('Replace the video')) && (await page.has('Remove the video')) && !(await page.has('Choose a video')))
  await page.js(`document.querySelector(${show(LOOP)}).scrollIntoView({ block: 'start' })`)
  await page.sleep(400)
  await page.shot('loopvideo-1-admin-card')

  await page.setFiles(PICK, [goodClip])
  check('replacing it saves the new clip under a new name', await page.waitFor(async () => ![null, firstPath].includes(await savedPath()), { timeout: 60000 }), await savedPath())
  const path = await savedPath()
  check('and deletes the old file', await page.waitFor(async () => show(await clipsInStorage()) === show([path.split('/').pop()])), show(await clipsInStorage()))
  await page.reload()
  await page.waitFor(() => exists(LOOP))
  check('after a reload the clip is still on the song, with its length', (await attr(LOOP, 'data-song-loop')) === 'set' && (await page.waitFor(async () => (await textOf(`${LOOP} [data-loop-note]`)).startsWith('2.0 seconds. On a phone'), { timeout: 20000 })), await textOf(`${LOOP} [data-loop-note]`))

  // --- Who may do what with the file -----------------------------------------------------------
  const friendFiles = friendLogin.client.storage.from('media')
  const link = await friendFiles.createSignedUrl(path, 60)
  const fetched = link.data ? await fetch(link.data.signedUrl, { headers: { range: 'bytes=0-15' } }) : null
  check('a friend the release is for can load the video', Boolean(fetched) && [200, 206].includes(fetched.status) && (fetched.headers.get('content-type') ?? '').startsWith('video/mp4'), show(link.error ?? fetched?.status))
  const shut = await outsiderLogin.client.storage.from('media').createSignedUrl(path, 60)
  check('a friend it is not for cannot', !shut.data?.signedUrl, show(shut.error ?? shut.data))
  const forged = await friendLogin.client.from('songs').update({ loop_video_path: null }).eq('id', video.id).select()
  check('a friend cannot take the video off the song', (forged.data ?? []).length === 0 && (await savedPath()) === path, show(forged.error ?? forged.data))
  const planted = await friendFiles.upload(`songs/${video.id}/loop-0badf00d.mp4`, new Blob([readFileSync(goodClip)], { type: 'video/mp4' }), { contentType: 'video/mp4' })
  const wiped = await friendFiles.remove([path])
  check('or upload one, or delete the file', Boolean(planted.error) && (wiped.data ?? []).length === 0 && show(await clipsInStorage()) === show([path.split('/').pop()]), `${show(planted.error?.message)} ${show(wiped.data)} ${show(await clipsInStorage())}`)

  // --- The friend plays the song: the video is the backdrop ------------------------------------
  await page.setSize(390, 844, true)
  await logOut()
  await logInAs(friend)
  await page.goto(`/release/${id}`)
  await page.need('3 tracks')
  await page.clickSelector(`${ROWS}:nth-child(1) button`)
  if (!(await page.waitFor(() => exists(MINI)))) throw new Error(`The song did not start. The page shows: ${await page.text()}`)
  await press(MINI, 'Open the player')
  await page.waitFor(() => exists(NOW))
  await sounding()
  check('the loop video plays behind a song that has one', await page.waitFor(() => exists(`${NOW} video[data-loop-video="playing"]`), { timeout: 30000 }), await attr(VIDEO, 'data-loop-video'))
  // The screen is still sliding up when a quick video starts.
  await page.waitFor(async () => (await clip(VIDEO)).covers)
  let seen = await clip(VIDEO)
  check('silent, over and over, filling the whole screen', seen !== null && seen.muted && seen.loop && seen.covers && seen.fit === 'cover' && seen.width === 360 && (await runs(VIDEO)), show(seen))
  check('under a shade that is darkest at the foot, so the words and buttons stay readable', (await attr(`${NOW} [data-loop-shade]`, 'data-loop-shade')) === 'light' && (await css(`${NOW} [data-loop-shade]`, 'backgroundImage')).endsWith('rgba(0, 0, 0, 0.86))') && !sideways(await css(`${NOW} [data-loop-shade]`, 'backgroundImage')), await css(`${NOW} [data-loop-shade]`, 'backgroundImage'))
  check('the video takes the visualizer\'s place', !(await exists(CANVAS)) && !(await exists(`${NOW} .drift`)))
  check('the big cover makes room for it: the cover sits small beside the title', (await exists(`${NOW} [data-cover="away"]`)) && show(await coverWidths(NOW)) === show([56]), show(await coverWidths(NOW)))
  check('the time bar is still the waveform', await exists(`${SEEK}[data-wave]`))
  check('Now Playing with a video fits a phone screen', await page.js(`document.documentElement.scrollWidth <= window.innerWidth + 1`))
  await page.shot('loopvideo-2-now-playing-phone')

  await press(NOW, 'Pause')
  await page.waitFor(async () => (await playLabel(NOW)) === 'Play')
  check('the video goes on while the song is paused', await runs(VIDEO))
  await press(NOW, 'Play')
  await sounding()
  // The tab goes to the back: the page is told so, the way a browser tells it.
  await page.js(`(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')) })()`)
  check('the video pauses while the tab is hidden', await page.waitFor(async () => (await clip(VIDEO)).paused), show(await clip(VIDEO)))
  await page.js(`(() => { delete document.hidden; document.dispatchEvent(new Event('visibilitychange')) })()`)
  check('and goes on when the tab is back', (await page.waitFor(async () => !(await clip(VIDEO)).paused)) && (await runs(VIDEO)), show(await clip(VIDEO)))

  await page.click('Lyrics')
  check('the words of the song are read on top of the video', (await page.waitFor(() => exists(`${NOW} [role="group"][aria-label="Lyrics"]`))) && (await exists(`${NOW} video[data-loop-video="playing"]`)) && (await page.has(WORDS[1].text)))
  check('and the shade grows darker for them', (await attr(`${NOW} [data-loop-shade]`, 'data-loop-shade')) === 'dim' && (await page.waitFor(async () => (await css(`${NOW} [data-loop-shade]`, 'backgroundColor')) === 'rgba(0, 0, 0, 0.42)')), await css(`${NOW} [data-loop-shade]`, 'backgroundColor'))
  await page.sleep(500)
  await page.shot('loopvideo-3-lyrics-on-video')
  await page.click('Lyrics')
  await page.waitFor(async () => !(await exists(`${NOW} [role="group"][aria-label="Lyrics"]`)))

  await page.setLessMotion(true)
  check('a device that asks for less motion gets no video: the cover is back, over colors that stand still', (await page.waitFor(async () => !(await exists(VIDEO)))) && !(await exists(CANVAS)) && !(await exists(`${NOW} [data-loop-shade]`)) && (await coverWidths(NOW)).some((width) => width > 200), show(await coverWidths(NOW)))
  await page.setLessMotion(false)
  check('the video is back when the device stops asking', await page.waitFor(() => exists(`${NOW} video[data-loop-video="playing"]`), { timeout: 20000 }))

  await press(NOW, 'Next song')
  if (!(await page.waitFor(async () => (await titleIn(NOW)) === words.title))) throw new Error(`"${words.title}" did not come on. The page shows: ${await page.text()}`)
  await sounding()
  check('a song without a loop video has its visualizer and its big cover', (await page.waitFor(() => exists(`${NOW} canvas[data-visualizer="bars"]`))) && !(await exists(VIDEO)) && !(await exists(`${NOW} [data-loop-shade]`)) && (await coverWidths(NOW)).some((width) => width > 200), show(await coverWidths(NOW)))

  // --- Immersive mode ----------------------------------------------------------------------------
  const OPEN = `${NOW} button[aria-label="Immersive mode"]`
  check('on a phone there is no immersive button', (await css(OPEN, 'display')) === 'none', await css(OPEN, 'display'))
  await page.setSize(1280, 800, false)
  check('on a laptop there is', await page.waitFor(async () => (await css(OPEN, 'display')) === 'flex'), await css(OPEN, 'display'))
  // The song repeats, so it stays on while the check looks around.
  await page.clickSelector(`${NOW} button[data-repeat]`)
  await page.clickSelector(`${NOW} button[data-repeat]`)
  if ((await attr(`${NOW} button[data-repeat]`, 'data-repeat')) !== 'one') throw new Error('Could not set the song to repeat.')

  await page.clickSelector(OPEN)
  check('the button opens immersive mode', await page.waitFor(() => exists(STAGE)))
  check('the usual buttons make way', !(await page.has('Credits')) && !(await page.has('Up next')) && !(await exists(OPEN)))
  const lineSize = async () => parseFloat(await css(`${STAGE} [data-line]`, 'fontSize'))
  check('the words are big', (await exists(`${STAGE} [data-big]`)) && (await lineSize()) >= 40, await lineSize())
  check('the line being sung is marked', await page.waitFor(() => exists(`${STAGE} [data-line][aria-current="true"]`), { timeout: 12000 }))
  check('the visualizer goes on behind them', (await exists(`${NOW} canvas[data-visualizer="bars"]`)) && (await moves(CANVAS)))
  check('the song\'s name, the time bar and Play are there', (await titleIn(STAGE)) === words.title && (await exists(`${STAGE} [role="slider"][data-wave]`)) && (await playLabel(STAGE)) === 'Pause', await titleIn(STAGE))
  check('immersive mode fits the screen', await page.js(`document.documentElement.scrollWidth <= window.innerWidth + 1 && document.querySelector(${show(`${STAGE} [role="slider"]`)}).getBoundingClientRect().right <= window.innerWidth`))

  // The controls fade when nothing moves.
  const CONTROLS = `${STAGE} [data-immersive-controls]`
  const wake = () => page.js(`document.querySelector(${show(STAGE)}).dispatchEvent(new PointerEvent('pointermove', { bubbles: true }))`)
  const idle = () => exists(`${NOW} [data-immersive][data-idle]`)
  await wake()
  const moved = Date.now()
  check('right after a move of the mouse the controls are there', !(await idle()) && (await page.waitFor(async () => (await css(CONTROLS, 'opacity')) === '1')), await css(CONTROLS, 'opacity'))
  await page.shot('loopvideo-4-immersive-lyrics')
  const faded = await page.waitFor(idle, { timeout: 8000 })
  const took = Date.now() - moved
  check('after three seconds without a move they fade away', faded && took >= 2700 && took <= 5200, `${took} ms`)
  check('they are gone from sight and from under the mouse, and the pointer hides', (await page.waitFor(async () => (await css(CONTROLS, 'opacity')) === '0')) && (await css(CONTROLS, 'pointerEvents')) === 'none' && (await css(STAGE, 'cursor')) === 'none', `${await css(CONTROLS, 'opacity')} ${await css(STAGE, 'cursor')}`)
  check('the words stay', (await exists(`${STAGE} [data-line]`)) && (await page.has(WORDS[0].text)))
  await page.shot('loopvideo-5-immersive-controls-gone')
  await wake()
  check('a move of the mouse brings them back', !(await idle()) && (await page.waitFor(async () => (await css(CONTROLS, 'opacity')) === '1')) && (await css(STAGE, 'cursor')) !== 'none')
  await page.waitFor(idle, { timeout: 8000 })
  await key('Shift')
  check('so does a key', !(await idle()))

  // Keys.
  await key('Home', `document.querySelector(${show(`${STAGE} [role="slider"]`)})`)
  await page.waitFor(async () => (await secondAt(`${STAGE} [role="slider"]`)) <= 1)
  await key('ArrowRight')
  check('the right arrow jumps five seconds ahead', await page.waitFor(async () => Math.abs((await secondAt(`${STAGE} [role="slider"]`)) - 5.5) <= 1.5), await secondAt(`${STAGE} [role="slider"]`))
  await key('ArrowLeft')
  check('the left arrow jumps back', await page.waitFor(async () => (await secondAt(`${STAGE} [role="slider"]`)) <= 2), await secondAt(`${STAGE} [role="slider"]`))
  await key(' ')
  check('Space pauses the song', await page.waitFor(async () => (await playLabel(STAGE)) === 'Play'), await playLabel(STAGE))
  await key(' ')
  check('and plays it again', (await page.waitFor(async () => (await playLabel(STAGE)) === 'Pause')) && (await sounding()))
  await key('Escape')
  check('Escape leaves immersive mode, not the player', (await page.waitFor(async () => !(await exists(STAGE)))) && (await exists(NOW)) && (await page.has('Credits')) && (await titleIn(NOW)) === words.title)
  check('and puts the keyboard back on the button that opened it', (await page.waitFor(() => page.js(`document.activeElement?.getAttribute('aria-label') === 'Immersive mode'`))))

  await page.clickSelector(OPEN)
  await page.waitFor(() => exists(STAGE))
  await press(STAGE, 'Leave immersive mode')
  check('its own button leaves it too', (await page.waitFor(async () => !(await exists(STAGE)))) && (await exists(NOW)))

  // A song without lyrics, then the one with the video.
  await page.clickSelector(OPEN)
  await page.waitFor(() => exists(STAGE))
  await press(STAGE, 'Next song')
  if (!(await page.waitFor(async () => (await titleIn(STAGE)) === plain.title))) throw new Error(`"${plain.title}" did not come on. The page shows: ${await page.text()}`)
  await sounding()
  check('a song without lyrics shows its cover, big, over its visualizer', !(await exists(`${STAGE} [data-line]`)) && (await coverWidths(STAGE)).some((width) => width >= 300) && (await page.waitFor(() => exists(`${NOW} canvas[data-visualizer="glow"]`))), show(await coverWidths(STAGE)))
  await wake()
  await page.sleep(600)
  await page.shot('loopvideo-6-immersive-cover')
  await press(STAGE, 'Previous song')
  await page.waitFor(async () => (await titleIn(STAGE)) === words.title)
  await press(STAGE, 'Previous song')
  if (!(await page.waitFor(async () => (await titleIn(STAGE)) === video.title))) throw new Error(`"${video.title}" did not come on. The page shows: ${await page.text()}`)
  await sounding()
  check('in immersive mode the loop video fills the screen behind the words', (await page.waitFor(() => exists(`${NOW} video[data-loop-video="playing"]`), { timeout: 30000 })) && (await clip(VIDEO)).covers && (await runs(VIDEO)) && (await exists(`${STAGE} [data-big]`)), show(await clip(VIDEO)))
  check('under the darker shade, with the cover small beside the name', (await attr(`${NOW} [data-loop-shade]`, 'data-loop-shade')) === 'dim' && show(await coverWidths(STAGE)) === show([48]), show(await coverWidths(STAGE)))
  await wake()
  await page.sleep(600)
  await page.shot('loopvideo-7-immersive-video')
  await press(STAGE, 'Leave immersive mode')
  await page.waitFor(async () => !(await exists(STAGE)))
  check('back in the player the video still plays, and the words are a choice again', (await exists(`${NOW} video[data-loop-video="playing"]`)) && (await attr(`${NOW} [data-loop-shade]`, 'data-loop-shade')) === 'light' && (await page.has('Lyrics')))
  check('on a laptop the shade is dark at the side, where the title and buttons stand there', sideways(await css(`${NOW} [data-loop-shade]`, 'backgroundImage')), await css(`${NOW} [data-loop-shade]`, 'backgroundImage'))
  await page.sleep(500)
  await page.shot('loopvideo-8-now-playing-laptop')
  await press(NOW, 'Pause')

  // --- The admin takes the video away -----------------------------------------------------------
  await page.setSize(390, 844, true)
  await logOut()
  await logInAs(admin)
  await page.goto(`/admin/releases/${id}/tracks/${video.id}`)
  await page.waitFor(async () => (await attr(LOOP, 'data-song-loop')) === 'set')
  await page.click('Remove the video')
  check('removing the video asks first', await page.waitFor(async () => (await textOf(LOOP)).includes('Remove the loop video from this song?')), await textOf(LOOP))
  await page.click('Cancel')
  check('Cancel keeps it', (await page.waitFor(() => page.has('Replace the video'))) && (await savedPath()) === path)
  await page.click('Remove the video')
  await page.waitFor(async () => (await textOf(LOOP)).includes('Remove the loop video from this song?'))
  await page.click('Remove the video')
  check('saying yes takes it off the song', (await page.waitFor(async () => (await attr(LOOP, 'data-song-loop')) === 'none', { timeout: 20000 })) && (await savedPath()) === null && (await page.has('Choose a video')), await savedPath())
  check('and deletes the file', await page.waitFor(async () => (await clipsInStorage()).length === 0), show(await clipsInStorage()))
  check('the visualizer card no longer says a video plays in its place', !(await exists('[data-song-look] [data-look-overruled]')))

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
