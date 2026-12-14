// Screen check for step 3.3: the release tour and end credits.
// A throwaway admin gives a throwaway EP a note and a voice note through the
// real screen (after trying files that must be refused) and looks at the tour
// and the end credits in the preview. A throwaway friend then opens the EP in
// a real browser: the tour starts by itself, card after card, once; it can be
// replayed, skipped and walked with the keys; Start listening plays the EP,
// and when its last song has been heard the credits roll. A single shows the
// first card only. Then the admin adds an intro video, sees it open the tour,
// and takes everything away again.
//
// The releases go out to the throwaway friend only, so no real friend ever
// sees them. Everything is deleted at the end.
//
// Run it with the other screen checks:   npm run screens:check
// or alone:   node --env-file=.env.local supabase/checks/tour_screens.mjs [address of the app]

import { randomUUID } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { hexToRgb } from '../../src/lib/color.ts'
import { logIn, makeAccount, removeCheckReleases, reporter } from './lib/api.mjs'
import { openBrowser } from './lib/browser.mjs'
import { writePng } from './lib/png.mjs'
import { TEST_SONG_SECONDS, testSong } from './lib/songs.mjs'
import { CHECK_LABEL, removeCheckData } from './lib/sql.mjs'

const baseUrl = process.argv[2] ?? 'http://localhost:5173'
const title = `${CHECK_LABEL}: tour test`
const singleTitle = `${CHECK_LABEL}: tour single`
const { check, finish } = reporter()
const show = (value) => JSON.stringify(value)

try {
  await fetch(baseUrl)
} catch {
  console.error(`Nothing answers at ${baseUrl}. Start the app first:  npm run dev`)
  process.exit(1)
}

// The files the admin picks. The clips and the long recording were made once
// with a video tool and are kept beside the checks; the rest is made here.
const fixture = (name) => fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url))
const goodClip = fixture('loop.mp4')
const longClip = fixture('intro-too-long.mp4')
const longNote = fixture('note-too-long.mp3')
const folder = mkdtempSync(join(tmpdir(), 'music-tour-'))
const coverFile = join(folder, 'cover.png')
writePng(coverFile, 600, 600, (x, y) => hexToRgb((x + y) % 300 < 150 ? '#2b1055' : '#ff8fab'))
const goodNote = join(folder, 'note.mp3')
writeFileSync(goodNote, testSong())
const bigNote = join(folder, 'big.mp3')
writeFileSync(bigNote, new Uint8Array(Math.round(10.5 * 1024 * 1024)))
const fakeClip = join(folder, 'fake.mp4')
writeFileSync(fakeClip, 'This is a text file that somebody named like a video.')
const PALETTE = ['#2b1055', '#ff8fab', '#7597de', '#f7f7ff', '#ffd6a5']
const NOTE = 'I made these three songs in one winter. Play them in order, loud, and tell me which one stays with you.'

const SONG_MS = Math.round(TEST_SONG_SECONDS * 1000)
const SONGS = ['Opening song', 'Middle song', 'Closing song'].map((name) => ({ title: name, id: randomUUID(), versionId: randomUUID() }))
const ONLY = { title: 'Only song', id: randomUUID(), versionId: randomUUID() }

const MINI = '[data-mini-player]'
const TOUR = '[data-tour]'
const CREDITS = '[data-end-credits]'
const SETTINGS = '[data-tour-settings]'
const VOICE = `${SETTINGS} [data-tour-file="voice-note"]`
const INTRO = `${SETTINGS} [data-tour-file="intro-video"]`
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
  const outsider = await makeAccount()
  mine.usernames.push(admin.username, friend.username, outsider.username)
  const adminLogin = await logIn(admin.username, admin.password)
  api = adminLogin.client
  const friendLogin = await logIn(friend.username, friend.password)
  const outsiderLogin = await logIn(outsider.username, outsider.password)
  await removeCheckReleases(api)
  const bucket = api.storage.from('media')

  // --- An EP with credits and a single, both out for the throwaway friend only -------------
  const cover = new Blob([readFileSync(coverFile)], { type: 'image/png' })
  const makeRelease = async (name, type, songs) => {
    const made = await api.from('releases').insert({ title: name, type, shuffle_lock: false }).select().single()
    if (made.error) throw new Error(`Could not start a release: ${made.error.message}`)
    const releaseId = made.data.id
    const setUp = [
      await api.from('releases').update({ audience_mode: 'selected' }).eq('id', releaseId),
      await api.from('release_audience').insert({ release_id: releaseId, user_id: friendLogin.id }),
      ...(await Promise.all(['cover.jpg', 'cover_blur.jpg'].map((file) => bucket.upload(`releases/${releaseId}/${file}`, cover, { contentType: 'image/png', cacheControl: '3600', upsert: true })))),
      await api.from('releases').update({ cover_path: `releases/${releaseId}/cover.jpg`, cover_blur_path: `releases/${releaseId}/cover_blur.jpg`, palette: PALETTE }).eq('id', releaseId),
    ]
    for (const song of songs) {
      const place = `songs/${song.id}/${song.versionId}`
      setUp.push(
        await bucket.upload(`${place}/audio.mp3`, new Blob([testSong()], { type: 'audio/mpeg' }), { contentType: 'audio/mpeg', cacheControl: '31536000' }),
        await bucket.upload(`${place}/analysis.json`, new Blob(['{}'], { type: 'application/json' }), { contentType: 'application/json', cacheControl: '31536000' }),
        await api.rpc('add_track', { p_release_id: releaseId, p_song_id: song.id, p_version_id: song.versionId, p_title: song.title, p_duration_ms: SONG_MS }),
      )
    }
    setUp.push(await api.rpc('publish_release', { p_release_id: releaseId }))
    const problem = setUp.find((answer) => answer.error)?.error
    if (problem) throw new Error(`Could not make the release: ${problem.message}`)
    return releaseId
  }
  const id = await makeRelease(title, 'ep', SONGS)
  const singleId = await makeRelease(singleTitle, 'single', [ONLY])
  const extras = [
    await api.from('songs').update({ features: ['A Guest'] }).eq('id', SONGS[1].id),
    await api.from('credits').insert([
      { release_id: id, role: 'Producer', name: 'Check Producer', position: 1 },
      { release_id: id, role: 'Producer', name: 'Second Producer', position: 2 },
      { release_id: id, role: 'Cover art', name: 'A Painter', position: 3 },
      { song_id: SONGS[0].id, role: 'Writer', name: 'Check Writer', position: 1 },
    ]),
    // A single's tour is the first card only: this note must never show.
    await api.from('releases').update({ note_text: 'A note nobody reads on a single' }).eq('id', singleId),
  ]
  if (extras.some((answer) => answer.error)) throw new Error(`Could not add the credits: ${show(extras.map((answer) => answer.error?.message))}`)

  const saved = async () => {
    const { data, error } = await api.from('releases').select('note_text, note_audio_path, intro_video_path').eq('id', id).single()
    if (error) throw new Error(`Could not read the release: ${error.message}`)
    return data
  }
  // The tour's files in the release's folder, by name.
  const tourFiles = async () => {
    const { data, error } = await bucket.list(`releases/${id}`, { limit: 100 })
    if (error) throw new Error(`Could not list the release's files: ${error.message}`)
    return data
      .map((entry) => entry.name)
      .filter((name) => name.startsWith('note-') || name.startsWith('intro-'))
      .sort()
  }
  const views = async (client) => {
    const { data, error } = await client.from('tour_views').select('user_id, release_id')
    if (error) return `refused ${error.code}`
    return data.filter((row) => row.release_id === id || row.release_id === singleId).length
  }
  // Whether a person can get a file of the release, start to finish.
  const canLoad = async (client, path) => {
    const { data, error } = await client.storage.from('media').createSignedUrl(path, 60)
    if (error || !data?.signedUrl) return false
    return (await fetch(data.signedUrl)).ok
  }

  // --- Helpers --------------------------------------------------------------------------------
  page = await openBrowser(baseUrl, { overlays: true })
  const tidy = (text) => text.replace(/\s+/g, ' ').trim()
  const exists = (selector) => page.js(`Boolean(document.querySelector(${show(selector)}))`)
  const textOf = async (selector) => tidy(await page.js(`document.querySelector(${show(selector)})?.innerText ?? ''`))
  const attr = (selector, name) => page.js(`document.querySelector(${show(selector)})?.getAttribute(${show(name)}) ?? null`)
  const css = (selector, property) => page.js(`(() => { const found = document.querySelector(${show(selector)}); return found ? getComputedStyle(found)[${show(property)}] : null })()`)
  const sounding = () => page.waitFor(async () => (await page.js('navigator.mediaSession.playbackState')) === 'playing')
  const key = (name) => page.js(`document.body.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: ${show(name)} }))`)
  const card = () => attr(TOUR, 'data-tour')
  const onCard = (name, timeout = 9000) => page.waitFor(async () => (await card()) === name, { timeout })
  const gone = (selector, timeout = 4000) => page.waitFor(async () => !(await exists(selector)), { timeout })
  // The rows of the tour's tracklist: their words, or how they come in.
  const tourRows = (what) =>
    page.js(`[...document.querySelectorAll(${show(`${TOUR} [data-tour-row]`)})].map((row) => ${what === 'words' ? "row.innerText.replace(/\\s+/g, ' ').trim()" : "getComputedStyle(row).animationName + ' ' + getComputedStyle(row).animationDelay"})`)
  const covers = (selector) =>
    page.js(`(() => {
      const found = document.querySelector(${show(selector)})
      if (!found) return false
      const box = found.getBoundingClientRect()
      return box.left <= 0 && box.top <= 0 && box.right >= innerWidth && box.bottom >= innerHeight
    })()`)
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
  const refused = async (where, file, start) => {
    await page.setFiles(`${where} input[type="file"]`, [file])
    const said = await page.waitFor(async () => (await textOf(`${where} [data-file-problem]`)).startsWith(start), { timeout: 25000 })
    await page.waitFor(async () => !(await textOf(where)).includes('Checking '))
    return said
  }
  // Presses a button inside one card of the settings.
  const pressIn = (where, label) =>
    page.js(`(() => {
      const button = [...document.querySelectorAll(${show(`${where} button`)})].find((one) => one.innerText.trim() === ${show(label)})
      if (!button) return false
      button.click()
      return true
    })()`)

  // --- The admin writes a note and adds a voice note ---------------------------------------
  await page.setSize(1280, 800, false)
  await logInAs(admin)
  await page.goto(`/admin/releases/${id}/look`)
  await page.waitFor(() => exists(SETTINGS))
  check(
    'the Look step has the tour settings: a note, a voice note and an intro video, all empty',
    (await textOf(`${SETTINGS} h2`)) === 'Release tour' && (await exists(`${SETTINGS} textarea[name="note"]`)) && (await attr(VOICE, 'data-set')) === 'no' && (await attr(INTRO, 'data-set')) === 'no',
    await textOf(SETTINGS),
  )
  check('it says what the tour is', (await textOf(SETTINGS)).includes('The first time a friend opens this release, a short tour plays'), await textOf(SETTINGS))
  await page.type(`${SETTINGS} textarea[name="note"]`, NOTE)
  check('a note that is typed saves by itself', await page.waitFor(async () => (await saved()).note_text === NOTE, { timeout: 15000 }), show((await saved()).note_text))
  check('and the card counts its letters', (await textOf(SETTINGS)).includes(`${NOTE.length} of 600 letters`), await textOf(SETTINGS))

  check('a picture is refused as a voice note', await refused(VOICE, coverFile, 'A voice note has to be an MP3 or M4A file'), await textOf(VOICE))
  check('a recording over 10 MB is refused, with its size', await refused(VOICE, bigNote, 'This recording is 10.5 MB. A voice note can be 10 MB at most'), await textOf(VOICE))
  check('a recording over three minutes is refused, with its length', await refused(VOICE, longNote, 'This recording is 3:20 long. A voice note can be 3 minutes at most'), await textOf(VOICE))
  check('nothing was saved or uploaded by any of that', (await saved()).note_audio_path === null && (await tourFiles()).length === 0, show(await tourFiles()))

  await page.setFiles(`${VOICE} input[type="file"]`, [goodNote])
  check('a good recording is taken', await page.waitFor(async () => (await attr(VOICE, 'data-set')) === 'yes', { timeout: 40000 }), await textOf(VOICE))
  const notePath = (await saved()).note_audio_path
  check('it is kept in the folder of the release, under a new name', new RegExp(`^releases/${id}/note-[0-9a-f]{8}\\.mp3$`).test(notePath ?? ''), notePath)
  check('the card says how long and how big it is', (await textOf(`${VOICE} [data-file-facts]`)).startsWith('0:03, '), await textOf(VOICE))
  check('and plays it back', await page.waitFor(() => exists(`${VOICE} audio[controls]`)))
  check('the trouble of the earlier files is gone from the card', !(await exists(`${VOICE} [data-file-problem]`)))
  await page.setFiles(`${VOICE} input[type="file"]`, [goodNote])
  check('picking another recording replaces it', await page.waitFor(async () => ((await saved()).note_audio_path ?? notePath) !== notePath, { timeout: 40000 }), show(await saved()))
  check('and the old file is deleted', await page.waitFor(async () => show(await tourFiles()) === show([((await saved()).note_audio_path ?? '').split('/').pop()])), show(await tourFiles()))
  const voicePath = (await saved()).note_audio_path
  await page.shot('tour-1-settings')

  // --- The admin's preview shows the tour and the end credits --------------------------------
  await page.goto(`/preview/${id}`)
  await page.need('Play the tour')
  check('the preview does not start the tour by itself', !(await exists(TOUR)))
  await page.click('Play the tour')
  check('Play the tour starts it, with all four cards', (await page.waitFor(() => exists(TOUR))) && (await attr(TOUR, 'data-tour-cards')) === 'cover note tracks start', await attr(TOUR, 'data-tour-cards'))
  await page.sleep(2600)
  await page.shot('tour-2-cover-laptop')
  await page.click('Skip')
  check('Skip ends it', await gone(TOUR))
  check('looking at it in the preview is not noted as seen', (await views(api)) === 0, await views(api))
  await page.click('Roll the end credits')
  check('Roll the end credits rolls them', (await page.waitFor(() => exists(CREDITS))) && (await attr(CREDITS, 'data-end-credits')) === 'rolling')
  await page.sleep(4000)
  await page.shot('tour-3-credits-laptop')
  await page.clickSelector(`${CREDITS} [data-credits-close]`)
  check('and Skip ends them', await gone(CREDITS))

  // --- What the database lets a friend do -------------------------------------------------------
  check('the friend can load the voice note', await canLoad(friendLogin.client, voicePath))
  check('someone the release is not for cannot', !(await canLoad(outsiderLogin.client, voicePath)))
  const hack = await friendLogin.client.from('releases').update({ note_text: 'Mine now' }).eq('id', id).select('id')
  check('a friend cannot change the note', (hack.data ?? []).length === 0 && (await saved()).note_text === NOTE, show(hack))
  const forged = await friendLogin.client.from('tour_views').insert({ user_id: friendLogin.id, release_id: id })
  check('or write a tour view by hand', forged.error !== null && (await views(friendLogin.client)) === 0, show(forged.error))
  const dropped = await friendLogin.client.storage.from('media').upload(`releases/${id}/note-hack.mp3`, new Blob([testSong()], { type: 'audio/mpeg' }))
  check('or put a file into the release', dropped.error !== null, show(dropped.error))
  const peek = await outsiderLogin.client.rpc('see_tour', { p_release_id: id })
  check('someone the release is not for cannot mark its tour as seen', peek.error !== null, show(peek))

  // --- The friend opens the EP: the tour plays by itself ---------------------------------------
  await logOut()
  await page.setSize(390, 844, true)
  await logInAs(friend)
  await page.goto(`/release/${id}`)
  check('the first open starts the tour by itself', await page.waitFor(() => exists(TOUR), { timeout: 15000 }))
  const began = Date.now()
  check('with the cover card first, and four cards in all', (await card()) === 'cover' && (await attr(TOUR, 'data-tour-cards')) === 'cover note tracks start', `${await card()} / ${await attr(TOUR, 'data-tour-cards')}`)
  check('it lies over the whole screen', (await covers(TOUR)) && Number(await css(TOUR, 'zIndex')) >= 50, await css(TOUR, 'zIndex'))
  check(
    'the release color spreads over the screen, and the cover comes out of a blur',
    (await css(`${TOUR} .tour-fill`, 'animationName')) === 'tour-fill' && (await css(`${TOUR} .tour-cover`, 'animationName')) === 'tour-cover',
    `${await css(`${TOUR} .tour-fill`, 'animationName')} ${await css(`${TOUR} .tour-cover`, 'animationName')}`,
  )
  check('the card shows the title and says what the release is', (await textOf(`${TOUR} h2`)) === title && (await textOf(TOUR)).includes('3-track EP'), await textOf(TOUR))
  check('the tour is noted as seen the moment it starts', await page.waitFor(async () => (await views(friendLogin.client)) === 1), await views(friendLogin.client))
  await page.sleep(Math.max(2600 - (Date.now() - began), 0))
  await page.shot('tour-4-cover-phone')
  check('the cover card moves on by itself after about four seconds', (await onCard('note')) && Date.now() - began > 3300 && Date.now() - began < 8000, `${Date.now() - began} ms`)

  check('the second card shows the note', (await textOf(`${TOUR} [data-tour-note]`)) === tidy(NOTE), await textOf(`${TOUR} [data-tour-note]`))
  check('and the voice note', await exists(`${TOUR} [data-voice-note]`))
  // The voice note starts by itself where the browser allows; the button does the same.
  if (!(await page.waitFor(async () => (await attr(`${TOUR} [data-voice-note]`, 'data-voice-note')) === 'playing', { timeout: 1500 }))) {
    await page.clickSelector(`${TOUR} [data-voice-note] button`)
  }
  check('the voice note plays', await page.waitFor(async () => (await attr(`${TOUR} [data-voice-note]`, 'data-voice-note')) === 'playing'), await attr(`${TOUR} [data-voice-note]`, 'data-voice-note'))
  check('its button now says Pause', await exists(`${TOUR} [data-voice-note] button[aria-label="Pause the voice note"]`))
  await page.shot('tour-5-note-phone')
  const voiceBegan = Date.now()
  check('when the voice note has ended the tour goes on to the tracks', (await onCard('tracks', 12000)) && Date.now() - voiceBegan > 2000, `${Date.now() - voiceBegan} ms`)

  const rows = await tourRows('words')
  check('the third card lists the tracks in order, with the featured artist', show(rows) === show(['1 Opening song', '2 Middle song feat. A Guest', '3 Closing song']), show(rows))
  const delays = await tourRows('motion')
  check('the rows slide in one by one, 120 ms apart', show(delays) === show(['tour-row 0.3s', 'tour-row 0.42s', 'tour-row 0.54s']), show(delays))
  await page.sleep(900)
  await page.shot('tour-6-tracks-phone')
  check('the tracklist moves on by itself to the last card', await onCard('start'))
  check('the last card says Start listening', (await textOf(`${TOUR} [data-tour-start]`)) === 'Start listening' && (await textOf(`${TOUR} [data-tour-skip]`)) === 'Close', await textOf(TOUR))
  await page.sleep(700)
  await page.shot('tour-7-start-phone')
  await page.sleep(1500)
  await page.clickSelector(`${TOUR} h2`)
  check('the last card waits: no timer and no tap elsewhere ends it', (await card()) === 'start')
  await page.clickSelector(`${TOUR} [data-tour-skip]`)
  check('Close ends the tour, and no music starts', (await gone(TOUR)) && !(await exists(MINI)))
  check('the release page is under it', (await page.has('Replay the tour')) && (await page.js(`document.querySelectorAll(${show(ROWS)}).length`)) === 3)

  // --- Once only; replay; keys; less motion -----------------------------------------------------
  await page.reload()
  await page.need('Replay the tour')
  await page.sleep(2500)
  check('opening the release again does not play the tour again', !(await exists(TOUR)))
  await page.click('Replay the tour')
  check('Replay the tour plays it from the first card', (await page.waitFor(() => exists(TOUR))) && (await card()) === 'cover')
  await page.clickSelector(`${TOUR} .tour-cover`)
  check('a tap on the screen goes on to the next card', await onCard('note', 2000))
  await key('ArrowLeft')
  check('the left arrow goes back a card', await onCard('cover', 2000))
  await key('ArrowRight')
  await key('ArrowRight')
  check('the right arrow goes on', await onCard('tracks', 2000))
  await key('Escape')
  check('Escape ends the tour', await gone(TOUR))
  check('a replay is not counted again', (await views(friendLogin.client)) === 1, await views(friendLogin.client))

  await page.setLessMotion(true)
  await page.click('Replay the tour')
  await page.waitFor(() => exists(TOUR))
  check(
    'with less motion everything simply fades in',
    (await css(`${TOUR} .tour-fill`, 'animationName')) === 'fade-in' && (await css(`${TOUR} .tour-cover`, 'animationName')) === 'fade-in' && (await css(`${TOUR} .tour-title`, 'animationName')) === 'fade-in',
    `${await css(`${TOUR} .tour-fill`, 'animationName')} ${await css(`${TOUR} .tour-cover`, 'animationName')}`,
  )
  await key('ArrowRight')
  await key('ArrowRight')
  await onCard('tracks', 2000)
  const calmRows = await tourRows('motion')
  check('the tracks too, all together', show(calmRows) === show(['fade-in 0s', 'fade-in 0s', 'fade-in 0s']), show(calmRows))
  await key('Escape')
  await gone(TOUR)
  await page.setLessMotion(false)

  // --- Start listening, and the credits at the end ------------------------------------------------
  await page.click('Replay the tour')
  await page.waitFor(() => exists(TOUR))
  await key('ArrowRight')
  await key('ArrowRight')
  await key('ArrowRight')
  await onCard('start', 2000)
  await page.clickSelector(`${TOUR} [data-tour-start]`)
  check('Start listening ends the tour and plays the first song', (await gone(TOUR)) && (await page.waitFor(async () => (await textOf(MINI)).includes('Opening song'))) && (await sounding()), await textOf(MINI))
  check('no credits roll while songs are still to come', !(await exists(CREDITS)))
  check('when the last song of the EP has been heard, the credits roll', await page.waitFor(() => exists(CREDITS), { timeout: 40000 }))
  check('they lie over the whole screen, over the dimmed cover', (await covers(CREDITS)) && (await attr(CREDITS, 'data-end-credits')) === 'rolling' && (await exists(`${CREDITS} .credits-dim`)))
  const rolled = await textOf(`${CREDITS} [data-credits-roll]`)
  check('they name the release', rolled.startsWith(`${title} 3-track EP`), rolled)
  check('its credits, role by role', rolled.includes('Producer Check Producer Second Producer') && rolled.includes('Cover art A Painter'), rolled)
  check('and the credits of its songs', rolled.includes('Opening song Writer Check Writer'), rolled)
  const place = () => page.js(`document.querySelector(${show(`${CREDITS} [data-credits-roll]`)}).getBoundingClientRect().top`)
  const from = await place()
  await page.sleep(1000)
  const to = await place()
  check('they climb the screen at a calm pace', from - to > 25 && from - to < 80, `${from} -> ${to}`)
  check('the roll takes as long as the credits are tall', Number(await attr(CREDITS, 'data-roll-seconds')) >= 9, await attr(CREDITS, 'data-roll-seconds'))
  await page.sleep(2500)
  await page.shot('tour-8-credits-phone')
  const done = await friendLogin.client.from('release_completions').select('listener_number').eq('release_id', id).eq('user_id', friendLogin.id)
  check('the server has the friend down as the first to complete the EP', show(done.data) === show([{ listener_number: 1 }]), show(done))
  await page.clickSelector(`${CREDITS} [data-credits-close]`)
  check('Skip ends the credits', await gone(CREDITS))
  await page.clickSelector(`${ROWS}:nth-child(3) button`)
  await page.waitFor(async () => (await textOf(MINI)).includes('Closing song'))
  await page.sleep(SONG_MS + 4000)
  check('they roll once: hearing the last song again brings no credits', !(await exists(CREDITS)))

  // --- A single: the first card only ---------------------------------------------------------------
  await page.goto(`/release/${singleId}`)
  check('a single has a tour too', await page.waitFor(() => exists(TOUR), { timeout: 15000 }))
  const singleBegan = Date.now()
  check('of the first card only, also when it has a note', (await attr(TOUR, 'data-tour-cards')) === 'cover' && (await textOf(TOUR)).includes('Single') && !(await textOf(TOUR)).includes('nobody reads'), await textOf(TOUR))
  check('its button says Close', (await textOf(`${TOUR} [data-tour-skip]`)) === 'Close')
  check('it ends by itself', (await gone(TOUR, 9000)) && Date.now() - singleBegan > 3300, `${Date.now() - singleBegan} ms`)
  check('the page of a single has no credits to roll', (await page.has('Replay the tour')) && !(await page.has('Roll the end credits')))

  // --- The admin adds an intro video -----------------------------------------------------------------
  await logOut()
  await page.setSize(1280, 800, false)
  await logInAs(admin)
  await page.goto(`/admin/releases/${id}/look`)
  await page.waitFor(async () => (await attr(VOICE, 'data-set')) === 'yes')
  check('a picture is refused as an intro video', await refused(INTRO, coverFile, 'An intro video has to be an MP4 file'), await textOf(INTRO))
  check('a video over thirty seconds is refused, with its length', await refused(INTRO, longClip, 'This video is 31.5 seconds long. An intro video can be 30 seconds at most'), await textOf(INTRO))
  check('a file that only has the name of a video is refused', await refused(INTRO, fakeClip, 'This file is named like an MP4 but is not one'), await textOf(INTRO))
  await page.setFiles(`${INTRO} input[type="file"]`, [goodClip])
  check('a good video is taken', await page.waitFor(async () => (await attr(INTRO, 'data-set')) === 'yes', { timeout: 40000 }), await textOf(INTRO))
  const introPath = (await saved()).intro_video_path
  check('it is kept in the folder of the release, under a new name', new RegExp(`^releases/${id}/intro-[0-9a-f]{8}\\.mp4$`).test(introPath ?? ''), introPath)
  check('the card says how long and how big it is, and shows it', (await textOf(`${INTRO} [data-file-facts]`)) === '2.0 seconds, 62 KB.' && (await page.waitFor(() => exists(`${INTRO} video[controls]`))), await textOf(INTRO))
  check('the friend can load the intro video, someone else cannot', (await canLoad(friendLogin.client, introPath)) && !(await canLoad(outsiderLogin.client, introPath)))

  await page.goto(`/preview/${id}`)
  await page.need('Play the tour')
  await page.click('Play the tour')
  check(
    'the tour now opens with the intro video in the place of the cover',
    (await page.waitFor(() => exists(TOUR))) && (await card()) === 'intro' && (await attr(TOUR, 'data-tour-cards')) === 'intro note tracks start',
    await attr(TOUR, 'data-tour-cards'),
  )
  check('the video plays', await page.waitFor(async () => (await page.js(`(document.querySelector(${show(`${TOUR} video`)})?.currentTime ?? 0) > 0.2`)) === true, { timeout: 8000 }))
  await page.shot('tour-9-intro-laptop')
  check('when it has ended the tour goes on to the note', await onCard('note', 12000), await card())
  await key('Escape')
  await gone(TOUR)

  await page.setLessMotion(true)
  await page.click('Roll the end credits')
  await page.waitFor(() => exists(CREDITS))
  check(
    'with less motion the credits stand still and can be read at leisure',
    (await attr(CREDITS, 'data-end-credits')) === 'still' && (await textOf(`${CREDITS} [data-credits-close]`)) === 'Close' && (await css(CREDITS, 'overflowY')) === 'auto',
    await attr(CREDITS, 'data-end-credits'),
  )
  await page.sleep(900)
  await page.shot('tour-10-credits-still')
  await key('Escape')
  check('Escape closes them', await gone(CREDITS))
  await page.setLessMotion(false)

  // --- The admin takes everything away again ----------------------------------------------------------
  await page.goto(`/admin/releases/${id}/look`)
  await page.waitFor(async () => (await attr(INTRO, 'data-set')) === 'yes')
  await pressIn(INTRO, 'Remove the video')
  check('removing the video asks first', await page.waitFor(async () => (await textOf(INTRO)).includes('Remove the intro video from this release?')), await textOf(INTRO))
  await pressIn(INTRO, 'Cancel')
  check('Cancel keeps it', (await page.waitFor(async () => (await textOf(INTRO)).includes('Replace the video'))) && (await saved()).intro_video_path === introPath)
  await pressIn(INTRO, 'Remove the video')
  await page.waitFor(async () => (await textOf(INTRO)).includes('Remove the intro video from this release?'))
  await pressIn(INTRO, 'Remove the video')
  check('saying yes takes it off the release', (await page.waitFor(async () => (await attr(INTRO, 'data-set')) === 'no', { timeout: 20000 })) && (await saved()).intro_video_path === null, show(await saved()))
  await pressIn(VOICE, 'Remove the voice note')
  await page.waitFor(async () => (await textOf(VOICE)).includes('Remove the voice note from this release?'))
  await pressIn(VOICE, 'Remove the voice note')
  check('the voice note goes the same way', (await page.waitFor(async () => (await attr(VOICE, 'data-set')) === 'no', { timeout: 20000 })) && (await saved()).note_audio_path === null, show(await saved()))
  check('and both files are deleted', await page.waitFor(async () => (await tourFiles()).length === 0), show(await tourFiles()))
  await page.type(`${SETTINGS} textarea[name="note"]`, '')
  check('an emptied note is saved as no note', await page.waitFor(async () => (await saved()).note_text === null, { timeout: 15000 }), show(await saved()))
  await page.goto(`/preview/${id}`)
  await page.need('Play the tour')
  await page.click('Play the tour')
  check('without a note the tour leaves the note card out', (await page.waitFor(() => exists(TOUR))) && (await attr(TOUR, 'data-tour-cards')) === 'cover tracks start', await attr(TOUR, 'data-tour-cards'))
  await key('Escape')
  await gone(TOUR)

  check('no errors in the browser console', page.errors.length === 0, page.errors.join(' | '))
} catch (error) {
  check('the check ran to the end', false, error instanceof Error ? error.message : String(error))
} finally {
  try {
    if (api) {
      const left = await removeCheckReleases(api)
      check('the throwaway releases, their songs and their files are deleted', left.releases + left.songs + left.files === 0, show(left))
    }
  } catch (error) {
    check('the throwaway releases, their songs and their files are deleted', false, String(error))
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
