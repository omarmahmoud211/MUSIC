// Screen check for step 1.8: drives a hidden browser through the lyrics.
//
// The admin types the words of a song, times them with the tap-along tool
// (the tap button, the Space key, undo, a nudge, moving all lines, timing
// again from a line), downloads them as an LRC file, imports one, and removes
// lyrics again. Then a friend plays the release: timed lyrics follow the song
// and a tap on a line jumps there, an Arabic line reads from the right in the
// Arabic typeface, a song with untimed words shows them plain, and a song
// without lyrics shows its cover.
//
// It uses throwaway accounts and a throwaway release on the real project. The
// release goes out to the throwaway friend only, so no real friend ever sees
// it. Everything is deleted at the end.
//
// Run it with the other screen checks:   npm run screens:check
// or alone:   node --env-file=.env.local supabase/checks/lyrics_screens.mjs [address of the app]

import { randomUUID } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { hexToRgb } from '../../src/lib/color.ts'
import { logIn, makeAccount, removeCheckReleases, reporter } from './lib/api.mjs'
import { openBrowser } from './lib/browser.mjs'
import { writePng } from './lib/png.mjs'
import { longSong, TEST_SONG_SECONDS } from './lib/songs.mjs'
import { CHECK_LABEL, removeCheckData } from './lib/sql.mjs'

const baseUrl = process.argv[2] ?? 'http://localhost:5173'
const title = `${CHECK_LABEL}: lyrics test`
const { check, finish } = reporter()
const show = (value) => JSON.stringify(value)

try {
  await fetch(baseUrl)
} catch {
  console.error(`Nothing answers at ${baseUrl}. Start the app first:  npm run dev`)
  process.exit(1)
}

const folder = mkdtempSync(join(tmpdir(), 'music-lyrics-'))
const coverFile = join(folder, 'cover.png')
writePng(coverFile, 600, 600, (x, y) => (y < 300 ? hexToRgb('#16324f') : hexToRgb(x < 300 ? '#e0b05a' : '#f3ead9')))
const PALETTE = ['#16324f', '#e0b05a', '#f3ead9', '#8a5a2b', '#2c5d8a']

const ARABIC = 'يا ليل يا عين'
const WORDS = ['First line', 'Second line', '', ARABIC, 'Last line']
// An LRC file: a note about the song, four lines and a gap with a time of its own.
const LRC = ['[ti:Check]', '[00:01.00]Line one', `[00:04.00]${ARABIC}`, '[00:07.00]', '[00:09.00]Line three', '[00:12.00]Line four'].join('\r\n')
const lrcFile = join(folder, 'check.lrc')
writeFileSync(lrcFile, LRC)

const SONGS = [
  { title: 'Timed', times: 6 },
  { title: 'Plain', times: 2 },
  { title: 'Wordless', times: 2 },
]

const MINI = '[data-mini-player]'
const NOW = '[role="dialog"][aria-label="Now playing"]'
const SEEK = `${NOW} [role="slider"]`
const VIEW = `${NOW} [role="group"][aria-label="Lyrics"]`
const COVER = `${NOW} img[alt^="The cover of"]`
const BOX = 'textarea[name="lyrics"]'
const TAP = 'button[data-tap]'
const LINES = 'ol[aria-label="Lines"] > li[data-line]'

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
  const made = await api.from('releases').insert({ title, type: 'ep' }).select().single()
  if (made.error) throw new Error(`Could not start a release: ${made.error.message}`)
  const id = made.data.id
  const cover = new Blob([readFileSync(coverFile)], { type: 'image/png' })
  const setUp = [
    await api.from('releases').update({ audience_mode: 'selected' }).eq('id', id),
    await api.from('release_audience').insert({ release_id: id, user_id: friendLogin.id }),
    ...(await Promise.all(['cover.jpg', 'cover_blur.jpg'].map((name) => bucket.upload(`releases/${id}/${name}`, cover, { contentType: 'image/png', cacheControl: '3600', upsert: true })))),
    await api.from('releases').update({ cover_path: `releases/${id}/cover.jpg`, cover_blur_path: `releases/${id}/cover_blur.jpg`, palette: PALETTE }).eq('id', id),
  ]
  const songs = []
  for (const song of SONGS) {
    const songId = randomUUID()
    const versionId = randomUUID()
    const place = `songs/${songId}/${versionId}`
    setUp.push(
      await bucket.upload(`${place}/audio.mp3`, new Blob([longSong(song.times)], { type: 'audio/mpeg' }), { contentType: 'audio/mpeg', cacheControl: '31536000' }),
      await bucket.upload(`${place}/analysis.json`, new Blob(['{}'], { type: 'application/json' }), { contentType: 'application/json', cacheControl: '31536000' }),
      await api.rpc('add_track', { p_release_id: id, p_song_id: songId, p_version_id: versionId, p_title: song.title, p_duration_ms: Math.round(TEST_SONG_SECONDS * song.times * 1000) }),
    )
    songs.push({ ...song, songId, versionId })
  }
  const [timedSong, plainSong, wordlessSong] = songs
  setUp.push(await api.rpc('publish_release', { p_release_id: id }))
  const problem = setUp.find((answer) => answer.error)?.error
  if (problem) throw new Error(`Could not make the release: ${problem.message}`)

  // What the database holds for a song.
  const saved = async (song) => {
    const { data, error } = await api.from('song_versions').select('lyrics, lyrics_plain').eq('id', song.versionId).single()
    if (error) throw new Error(`Could not read the saved lyrics: ${error.message}`)
    return data
  }

  // The same, once it is what the check waits for (saving takes a moment).
  const settled = async (song, ok) => {
    let data = await saved(song)
    await page.waitFor(async () => {
      data = await saved(song)
      return ok(data)
    })
    return data
  }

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
  const fitsScreen = () =>
    page.js(`document.documentElement.scrollWidth <= window.innerWidth + 1 &&
      [...document.querySelectorAll('#root *')].every((item) => item.closest('[aria-hidden="true"]') || item.getClientRects().length === 0 || item.getBoundingClientRect().right <= window.innerWidth + 1)`)
  const summary = () => textOf('[data-lyrics-summary]')
  const savedNote = () => page.waitFor(async () => (await textOf('[role="status"]')) === 'Saved' || (await page.text()).includes('Saved'))
  // The clock of the timing tool, in seconds.
  const clock = async () => {
    const [minutes, seconds] = (await textOf('[aria-label="Place in the song"]')).split(':')
    return Number(minutes) * 60 + Number(seconds)
  }
  // The times the timing tool shows, line by line (null where a line has none).
  const shownTimes = () =>
    page.js(`[...document.querySelectorAll(${show(`${LINES} [data-time]`)})].map((item) => { const text = item.innerText.trim(); if (text.startsWith('-')) return null; const [m, s] = text.split(':'); return Number(m) * 60 + Number(s) })`)
  const tapWords = () => textOf(`${TAP} span:nth-child(2)`)
  // The row of a line, by its place in the lyrics (the gap between the verses counts).
  const rowButton = (place) => `ol[aria-label="Lines"] > li[data-line="${place}"] > button`
  const space = () => page.js(`(() => { for (const type of ['keydown', 'keyup']) document.body.dispatchEvent(new KeyboardEvent(type, { code: 'Space', key: ' ', bubbles: true, cancelable: true })) })()`)
  const lyricsPage = (song) => `/admin/releases/${id}/tracks/${song.songId}/lyrics`

  // --- The admin: the song page ------------------------------------------------------------
  await logInOnScreen(admin)
  await page.goto(`/admin/releases/${id}/tracks/${timedSong.songId}`)
  await page.need('Track 1 of 3')
  check('the song page has a Lyrics part that says there are none yet', (await page.waitText('No lyrics yet.')) && (await page.has('Edit the lyrics')), await page.text())
  await page.click('Edit the lyrics')
  check('it opens the lyrics page of the song', (await page.waitFor(async () => (await page.path()) === lyricsPage(timedSong))) && (await page.waitText('Lyrics of Timed')) && (await page.waitFor(async () => (await summary()) === 'No lyrics yet.')), await page.text())
  check('with no words there is nothing to time yet', (await attr('[role="tab"]:nth-child(2)', 'disabled')) !== null && (await attr('[role="tab"]:nth-child(1)', 'aria-selected')) === 'true')

  // --- Words ---------------------------------------------------------------------------------
  await page.type(BOX, `  ${WORDS.slice(0, 2).join('\n')}\n\n\n${WORDS.slice(3).join('\n')}\n`)
  check('typed words are counted as lines', await page.waitFor(async () => (await summary()) === '4 lines, not timed yet. Friends see them as plain words.'), await summary())
  check('they save by themselves', await savedNote())
  const first = await settled(timedSong, (data) => Array.isArray(data.lyrics) && data.lyrics.length === 5)
  check('the database has the lines (one gap between the verses) and the plain words', show(first.lyrics) === show(WORDS.map((text) => ({ t: null, text }))) && first.lyrics_plain === WORDS.join('\n'), show(first))
  check('the words page fits a phone screen', await fitsScreen())
  await page.shot('lyrics-1-words-phone')

  // --- Timing: taps -----------------------------------------------------------------------------
  await page.click('Timing')
  check('the timing tool shows the first line to tap', (await page.waitFor(() => exists(TAP))) && (await tapWords()) === 'First line' && (await textOf(TAP)).includes('Play the song'), await textOf(TAP))
  check('every line is listed without a time, the first marked as next', show(await shownTimes()) === show([null, null, null, null]) && (await textOf(rowButton(0))).includes('Next'), show(await shownTimes()))
  await page.clickSelector(TAP)
  check('the first tap starts the song', await page.waitFor(async () => (await textOf(TAP)).includes('Tap when this line starts') && (await clock()) > 0.4, { timeout: 15000 }), await textOf(TAP))
  check('the song plays through the app’s own player', (await exists(MINI)) && (await textOf(MINI)).includes('Timed'))
  await page.waitFor(async () => (await clock()) >= 1)
  await page.clickSelector(TAP)
  const afterTap = await clock()
  let times = await shownTimes()
  check('a tap gives the line the time the song is at', times[0] !== null && times[0] >= 0.9 && times[0] <= afterTap + 0.05 && afterTap - times[0] < 0.6, `${show(times)} at ${afterTap}`)
  check('the next line comes up', (await tapWords()) === 'Second line' && (await textOf(rowButton(1))).includes('Next'), await tapWords())
  await page.sleep(700)
  await space()
  times = await shownTimes()
  check('the Space key taps too', (await page.waitFor(async () => (await shownTimes())[1] !== null)) && (await tapWords()) === ARABIC, show(await shownTimes()))
  times = await shownTimes()
  check('the second line starts after the first', times[1] > times[0], show(times))
  await page.shot('lyrics-2-timing-phone')

  const beforeUndo = await clock()
  await page.click('Undo')
  check('Undo takes the last tap back', (await page.waitFor(async () => (await shownTimes())[1] === null)) && (await tapWords()) === 'Second line', show(await shownTimes()))
  check('and the song goes back a few seconds', await page.waitFor(async () => (await clock()) < beforeUndo - 0.5), `${beforeUndo} -> ${await clock()}`)
  await page.waitFor(async () => (await clock()) > (await shownTimes())[0] + 0.5)
  for (const words of ['Second line', ARABIC, 'Last line']) {
    if ((await tapWords()) !== words) throw new Error(`The tap button shows "${await tapWords()}", not "${words}".`)
    await page.clickSelector(TAP)
    await page.sleep(600)
  }
  times = await shownTimes()
  check('with the last tap every line has a time, in order', times.every((time) => time !== null) && times.every((time, place) => place === 0 || time > times[place - 1]), show(times))
  check('the tool says the timing is done', (await page.waitText('Every line has a time.')) && !(await exists(TAP)) && (await summary()) === '4 lines, all timed. The words move with the song.', await summary())
  check('the line being sung is marked while the song plays', await page.waitFor(async () => (await attr(`${LINES} > button[aria-current="true"]`, 'aria-current')) === 'true'))
  await page.click('Pause')
  const tapped = await settled(timedSong, (data) => data.lyrics.filter((line) => line.text !== '').every((line) => typeof line.t === 'number'))
  check('the times are saved, the gap between the verses without one', tapped.lyrics.length === 5 && tapped.lyrics[2].t === null && tapped.lyrics.filter((line) => line.text !== '').every((line) => typeof line.t === 'number'), show(tapped.lyrics))

  // --- Timing: fine work ----------------------------------------------------------------------------
  const before = await shownTimes()
  await page.clickSelector(rowButton(1))
  check('a tap on a line opens what can be done with it', (await page.waitFor(() => page.has('0.1 s later'))) && (await page.has('Play from here')) && (await page.has('Time again from here')))
  await page.click('0.1 s later')
  check('a nudge moves that line by a tenth of a second, and no other', await page.waitFor(async () => { const now = await shownTimes(); return Math.abs(now[1] - before[1] - 0.1) < 0.011 && now[0] === before[0] && now[2] === before[2] }), `${show(before)} -> ${show(await shownTimes())}`)
  await page.click('0.1 s earlier')
  await page.waitFor(async () => Math.abs((await shownTimes())[1] - before[1]) < 0.011)
  await page.click('All 0.1 s later')
  check('all lines can be moved together', await page.waitFor(async () => (await shownTimes()).every((time, place) => Math.abs(time - before[place] - 0.1) < 0.011)), `${show(before)} -> ${show(await shownTimes())}`)
  await page.type('input[name="seconds"]', '-0.1')
  await page.click('Move')
  check('or by a number of seconds that is typed in', await page.waitFor(async () => (await shownTimes()).every((time, place) => Math.abs(time - before[place]) < 0.011)), `${show(before)} -> ${show(await shownTimes())}`)
  await page.click('Play from here')
  check('Play from here plays the song from that line', await page.waitFor(async () => (await textOf(`${LINES} > button[aria-current="true"]`)).includes('Second line') && (await clock()) >= before[1], { timeout: 15000 }), await textOf(`${LINES} > button[aria-current="true"]`))
  await page.click('Pause')
  await page.clickSelector(rowButton(3))
  await page.click('Time again from here')
  check('Time again from here takes the times away from that line on', (await page.waitFor(async () => show((await shownTimes()).map((time) => time === null)) === show([false, false, true, true]))) && (await tapWords()) === ARABIC, show(await shownTimes()))
  check('the timing tool fits a phone screen', await fitsScreen())
  await page.shot('lyrics-3-timing-again-phone')
  await page.clickSelector(TAP)
  await page.waitFor(async () => (await textOf(TAP)).includes('Tap when this line starts') && (await clock()) > (await shownTimes())[1] + 0.3, { timeout: 15000 })
  await page.clickSelector(TAP)
  await page.sleep(600)
  await page.clickSelector(TAP)
  check('and the rest can be tapped in again', await page.waitFor(async () => (await shownTimes()).every((time) => time !== null) && (await summary()).includes('all timed')), show(await shownTimes()))
  await page.click('Pause')
  await savedNote()

  // --- Words again: corrections, the LRC file -----------------------------------------------------------
  await page.click('Words')
  check('back on Words, the box holds the words', (await page.waitFor(() => exists(BOX))) && (await page.js(`document.querySelector(${show(BOX)}).value`)) === WORDS.join('\n'))
  await page.type(BOX, WORDS.join('\n').replace('Second line', 'Second lime'))
  check('correcting a word keeps the times', (await page.waitFor(async () => (await summary()) === '4 lines, all timed. The words move with the song.')) && (await savedNote()))
  const corrected = await settled(timedSong, (data) => data.lyrics[1]?.text === 'Second lime')
  check('the corrected line is saved with its time', corrected.lyrics[1].text === 'Second lime' && typeof corrected.lyrics[1].t === 'number', show(corrected.lyrics))

  await page.js(`(() => { window.__download = null; HTMLAnchorElement.prototype.click = function () { window.__download = { name: this.download, href: this.href } } })()`)
  await page.click('Download as LRC')
  const download = await page.js(`(async () => window.__download && { name: window.__download.name, text: await (await fetch(window.__download.href)).text() })()`)
  check('Download gives an LRC file named after the song', download?.name === 'Timed.lrc' && /^\[00:0\d\.\d\d\]First line\n\[00:\d\d\.\d\d\]Second lime\n\[00:\d\d\.\d\d\]/.test(download.text) && download.text.includes(ARABIC), show(download))

  await page.setFiles('input[aria-label="Lyrics file"]', [lrcFile])
  check('importing a file over lyrics asks first', await page.waitText('Replace the lyrics of this song with “check.lrc”?'), await page.text())
  await page.click('Replace')
  check('the LRC file brings its lines and its times', (await page.waitFor(async () => (await summary()) === '4 lines, all timed. The words move with the song.')) && (await page.js(`document.querySelector(${show(BOX)}).value`)) === ['Line one', ARABIC, '', 'Line three', 'Line four'].join('\n'), await summary())
  const imported = await settled(timedSong, (data) => data.lyrics[0]?.text === 'Line one')
  check('they are saved as in the file', show(imported.lyrics) === show([{ t: 1, text: 'Line one' }, { t: 4, text: ARABIC }, { t: 7, text: '' }, { t: 9, text: 'Line three' }, { t: 12, text: 'Line four' }]), show(imported.lyrics))

  // --- Another song: plain words; a third: times typed in, then removed ------------------------------------
  await page.goto(lyricsPage(plainSong))
  await page.need('Lyrics of Plain')
  await page.waitFor(() => exists(BOX))
  await page.type(BOX, `Only words\n${ARABIC}\n\nNo times here`)
  check('a second song gets words without times', (await page.waitFor(async () => (await summary()).startsWith('3 lines, not timed yet'))) && (await settled(plainSong, (data) => Array.isArray(data.lyrics) && data.lyrics.length === 4)).lyrics_plain.startsWith('Only words'), await summary())

  await page.goto(lyricsPage(wordlessSong))
  await page.need('Lyrics of Wordless')
  await page.waitFor(() => exists(BOX))
  await page.type(BOX, 'A line\n[00:02.50]A line with a time')
  check('text with times in it is noticed', await page.waitText('This text has times in it'), await page.text())
  await page.click('Read the times')
  check('Read the times keeps the timed line', (await page.waitFor(async () => (await summary()).startsWith('1 line, all timed'))) && (await page.js(`document.querySelector(${show(BOX)}).value`)) === 'A line with a time', await summary())
  await page.click('Remove the lyrics')
  await page.need('Remove the lyrics of this song, with their times?')
  await page.click('Remove')
  check('lyrics can be removed', (await page.waitFor(async () => (await summary()) === 'No lyrics yet.')) && (await savedNote()), await summary())
  const removed = await settled(wordlessSong, (data) => data.lyrics === null)
  check('the database holds nothing for that song any more', removed.lyrics === null && removed.lyrics_plain === null, show(removed))

  await page.setSize(1280, 800)
  await page.goto(lyricsPage(timedSong))
  await page.need('Lyrics of Timed')
  await page.waitFor(() => exists(BOX))
  await page.click('Timing')
  await page.waitText('Every line has a time.')
  check('the timing tool fits a laptop screen', await fitsScreen())
  await page.shot('lyrics-4-timing-laptop')
  await page.setSize(390, 844, true)
  await page.goto(`/admin/releases/${id}/tracks/${timedSong.songId}`)
  check('the song page now says how far its lyrics are', await page.waitText('4 lines, all timed.'), await page.text())

  // --- The friend ---------------------------------------------------------------------------------------
  await page.goto('/')
  await page.openAccount()
  await page.click('Log out')
  await page.need('No account yet?')
  await logInOnScreen(friend)
  await page.need(title)
  await page.waitFor(() => page.js(`[...document.querySelectorAll('button')].some((button) => button.innerText.trim() === 'Play' && !button.disabled)`))
  await page.click('Play')
  await page.waitFor(async () => (await textOf(`${MINI} button[aria-label="Open the player"]`)).includes('Timed'))
  await page.clickSelector(`${MINI} button[aria-label="Open the player"]`)
  await page.waitFor(() => exists(NOW))
  check('a song with lyrics has a Lyrics button on the Now Playing screen', await page.waitFor(() => page.has('Lyrics')), await textOf(NOW))
  check('the cover shows until the friend asks for the words', !(await exists(VIEW)) && (await page.waitFor(() => exists(COVER))))
  await page.click('Lyrics')
  check('Lyrics shows the words in place of the cover, line by line', (await page.waitFor(() => exists(VIEW))) && (await attr(VIEW, 'data-synced')) === 'true' && (await page.js(`[...document.querySelectorAll(${show(`${VIEW} button`)})].map((line) => line.innerText.trim())`)).join('|') === ['Line one', ARABIC, 'Line three', 'Line four'].join('|'), await textOf(VIEW))
  const second = async () => Number(await attr(SEEK, 'aria-valuenow'))
  const lineOn = () => textOf(`${VIEW} button[aria-current="true"]`)
  await page.js(`[...document.querySelectorAll(${show(`${VIEW} button`)})].find((line) => line.innerText.includes('Line three')).click()`)
  check('a tap on a line jumps the song there', await page.waitFor(async () => (await second()) >= 9 && (await second()) <= 11 && (await lineOn()) === 'Line three'), `${await second()} / ${await lineOn()}`)
  await page.sleep(900)
  const placed = await page.js(`(() => { const view = document.querySelector(${show(VIEW)}).getBoundingClientRect(); const line = document.querySelector(${show(`${VIEW} button[aria-current="true"]`)}).getBoundingClientRect(); return { off: Math.abs((line.top + line.bottom) / 2 - (view.top + view.bottom) / 2), height: view.height } })()`)
  check('the line being sung sits in the middle of the view', placed.off <= placed.height * 0.2, show(placed))
  const looks = await page.js(`(() => { const lines = [...document.querySelectorAll(${show(`${VIEW} button`)})]; const style = (line) => getComputedStyle(line); return { on: Number(style(lines[2]).opacity), past: Number(style(lines[0]).opacity), ahead: Number(style(lines[3]).opacity), grown: style(lines[2]).scale === '1.05' && style(lines[0]).scale === 'none', arabic: style(lines[1]).direction, latin: style(lines[0]).direction, dir: lines[1].getAttribute('dir') } })()`)
  check('it is bright and a little bigger; the lines before it are dim', looks.on === 1 && looks.grown && looks.past < 0.4 && looks.ahead > looks.past && looks.ahead < 1, show(looks))
  check('the Arabic line reads from the right, the English ones from the left', looks.arabic === 'rtl' && looks.latin === 'ltr' && looks.dir === 'auto', show(looks))
  const fonts = await page.js(`document.fonts.ready.then(() => [...document.fonts].filter((font) => font.status === 'loaded').map((font) => font.family.replace(/["']/g, '')))`)
  check('the two typefaces of the app are in use: Inter, and IBM Plex Sans Arabic for Arabic', fonts.includes('Inter Variable') && fonts.includes('IBM Plex Sans Arabic'), show([...new Set(fonts)]))
  check('the lyrics fit a phone screen', await fitsScreen())
  await page.shot('lyrics-5-friend-synced-phone')

  await page.clickSelector(`${NOW} button[aria-label="Pause"]`)
  await page.waitFor(() => exists(`${NOW} button[aria-label="Play"]`))
  const key = (name) => page.js(`(() => { const bar = document.querySelector(${show(SEEK)}); bar.focus(); bar.dispatchEvent(new KeyboardEvent('keydown', { key: ${show(name)}, bubbles: true })) })()`)
  await key('Home')
  check('before the first line no line is marked', await page.waitFor(async () => (await second()) === 0 && !(await exists(`${VIEW} button[aria-current="true"]`))), await lineOn())
  await key('ArrowRight')
  check('moving the song marks the line sung there', await page.waitFor(async () => (await lineOn()) === ARABIC), await lineOn())

  await page.clickSelector(`${NOW} button[aria-label="Next song"]`)
  check('the next song has words without times: they show plain', (await page.waitFor(async () => (await textOf(`${NOW} h1`)) === 'Plain' && (await attr(VIEW, 'data-synced')) === 'false')) && (await page.js(`[...document.querySelectorAll(${show(`${VIEW} p`)})].map((line) => line.innerText.trim())`)).join('|') === ['Only words', ARABIC, 'No times here'].join('|') && !(await exists(`${VIEW} button`)), await textOf(VIEW))
  await page.sleep(500)
  await page.shot('lyrics-6-friend-plain-phone')
  await page.clickSelector(`${NOW} button[aria-label="Next song"]`)
  check('a song without lyrics shows its cover and no Lyrics button', (await page.waitFor(async () => (await textOf(`${NOW} h1`)) === 'Wordless' && !(await exists(VIEW)))) && !(await page.has('Lyrics')) && (await page.waitFor(() => exists(COVER))), await textOf(NOW))
  await page.clickSelector(`${NOW} button[aria-label="Previous song"]`)
  check('back on a song with words they show again, as the friend left them', await page.waitFor(async () => (await textOf(`${NOW} h1`)) === 'Plain' && (await exists(VIEW))), await textOf(NOW))
  await page.click('Lyrics')
  check('the Lyrics button puts the cover back', (await page.waitFor(async () => !(await exists(VIEW)))) && (await page.waitFor(() => exists(COVER))))

  await page.setSize(1280, 800)
  // Previous starts a song again once it has played three seconds, so it may take two presses.
  for (let tries = 0; tries < 3 && (await textOf(`${NOW} h1`)) !== 'Timed'; tries++) {
    await page.clickSelector(`${NOW} button[aria-label="Previous song"]`)
    await page.waitFor(async () => (await textOf(`${NOW} h1`)) === 'Timed', { timeout: 2500 })
  }
  await page.click('Lyrics')
  await page.waitFor(() => exists(VIEW))
  await page.sleep(1500)
  check('the lyrics fit a laptop screen', await fitsScreen())
  await page.shot('lyrics-7-friend-synced-laptop')
  await page.setSize(390, 844, true)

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
