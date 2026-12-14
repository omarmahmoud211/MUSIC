// Screen check for step 3.4: lyric moments and line notes.
//
// The admin opens a line in the timing tool, gives it a moment (Hit, Glow,
// Shake or Flash) and a note, corrects the words and reads an LRC file over
// them: the moments and the notes stay. Then a friend plays the song with the
// words open: the Hit lands over the whole screen and goes away, the Glow is
// on its line while it is sung, the screen shakes once and flashes once, a
// line with a note has a dot that opens it, a device that asks for less
// motion gets no shake and no flash, and immersive mode plays them too.
//
// It uses throwaway accounts and a throwaway release on the real project. The
// release goes out to the throwaway friend only, so no real friend ever sees
// it. Everything is deleted at the end.
//
// Run it with the other screen checks:   npm run screens:check
// or alone:   node --env-file=.env.local supabase/checks/moments_screens.mjs [address of the app]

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
const title = `${CHECK_LABEL}: moments test`
const { check, finish } = reporter()
const show = (value) => JSON.stringify(value)

try {
  await fetch(baseUrl)
} catch {
  console.error(`Nothing answers at ${baseUrl}. Start the app first:  npm run dev`)
  process.exit(1)
}

const folder = mkdtempSync(join(tmpdir(), 'music-moments-'))
const coverFile = join(folder, 'cover.png')
writePng(coverFile, 600, 600, (x, y) => (y < 300 ? hexToRgb('#1d1233') : hexToRgb(x < 300 ? '#ff5d8f' : '#ffd166')))
const PALETTE = ['#1d1233', '#ff5d8f', '#ffd166', '#5b3fa8', '#f4ecff']

const ARABIC = 'يا ليل يا عين'
// The lines as the admin finds them: every line half a second late.
const FIRST = [
  { t: 1.5, text: 'Opening line' },
  { t: 4.5, text: 'The big line' },
  { t: 7.5, text: 'A glowing line' },
  { t: 10.5, text: ARABIC },
  { t: null, text: '' },
  { t: 13.5, text: 'A shaking line' },
  { t: 16, text: 'A flashing line' },
]
// An LRC file with the right times (and the corrected words of the second line).
const LRC = ['[00:01.00]Opening line', '[00:04.00]The biggest line', '[00:07.00]A glowing line', `[00:10.00]${ARABIC}`, '[00:12.00]', '[00:13.00]A shaking line', '[00:15.50]A flashing line'].join('\r\n')
const lrcFile = join(folder, 'moments.lrc')
writeFileSync(lrcFile, LRC)
// What the database must hold in the end.
const LAST = [`1|Opening line|-|-`, `4|The biggest line|hit|First take.`, `7|A glowing line|glow|-`, `10|${ARABIC}|-|Written on a train.`, `12||-|-`, `13|A shaking line|shake|-`, `15.5|A flashing line|flash|-`]
const PLAIN = [
  { t: null, text: 'Plain one', note: 'A plain note.' },
  { t: null, text: 'Plain two' },
]

const SONGS = [
  { title: 'Moments', times: 8 },
  { title: 'Plain', times: 2 },
]

const MINI = '[data-mini-player]'
const NOW = '[role="dialog"][aria-label="Now playing"]'
const SEEK = `${NOW} [role="slider"]`
const VIEW = `${NOW} [role="group"][aria-label="Lyrics"]`
const STAGE = `${NOW} [data-immersive]`
const BOX = 'textarea[name="lyrics"]'
const NOTE_BOX = 'textarea[name="line-note"]'
const EXTRAS = '[data-line-extras]'
const HIT = `${NOW} [data-moment="hit"]`
const FLASH = `${NOW} [data-moment="flash"]`

// Runs in the page before the app: keeps a list of every Hit and Flash that
// is put on the screen, and of every 300 ms shake, so that none is missed
// between two looks at the page.
const RECORDER = `(() => {
  window.__moments = []
  window.__shakes = []
  const real = Element.prototype.animate
  Element.prototype.animate = function (frames, options) {
    const ms = typeof options === 'number' ? options : options && options.duration
    if (ms === 300) window.__shakes.push({ on: this.getAttribute('role'), frames: frames.length })
    return real.apply(this, arguments)
  }
  new MutationObserver((changes) => {
    for (const change of changes)
      for (const node of change.addedNodes) {
        if (node.nodeType !== 1) continue
        const found = node.matches('[data-moment]') ? [node] : [...node.querySelectorAll('[data-moment]')]
        for (const item of found) {
          const style = getComputedStyle(item)
          const box = item.getBoundingClientRect()
          window.__moments.push({
            kind: item.dataset.moment,
            text: item.textContent.trim(),
            pointer: style.pointerEvents,
            color: style.backgroundColor,
            covers: box.width >= innerWidth - 2 && box.height >= innerHeight - 2,
            inside: Boolean(item.closest('[role="dialog"]')),
          })
        }
      }
  }).observe(document, { childList: true, subtree: true })
})()`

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
  const [momentsSong, plainSong] = songs
  const words = (lines) => lines.map((line) => line.text).join('\n')
  setUp.push(
    await api.from('song_versions').update({ lyrics: FIRST, lyrics_plain: words(FIRST) }).eq('id', momentsSong.versionId),
    await api.from('song_versions').update({ lyrics: PLAIN, lyrics_plain: words(PLAIN) }).eq('id', plainSong.versionId),
    await api.rpc('publish_release', { p_release_id: id }),
  )
  const problem = setUp.find((answer) => answer.error)?.error
  if (problem) throw new Error(`Could not make the release: ${problem.message}`)

  // What the database holds for a song, one short text a line: time|words|moment|note.
  const saved = async (song) => {
    const { data, error } = await api.from('song_versions').select('lyrics').eq('id', song.versionId).single()
    if (error) throw new Error(`Could not read the saved lyrics: ${error.message}`)
    return (data.lyrics ?? []).map((line) => `${line.t ?? ''}|${line.text}|${line.effect ?? '-'}|${line.note ?? '-'}`)
  }
  // The same, once it is what the check waits for (saving takes a moment).
  const settled = async (song, ok) => {
    let lines = await saved(song)
    await page.waitFor(async () => {
      lines = await saved(song)
      return ok(lines)
    })
    return lines
  }

  // --- Helpers ---------------------------------------------------------------------------
  page = await openBrowser(baseUrl)
  await page.setSize(390, 844, true)
  await page.beforeLoad(RECORDER)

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
  const css = (selector, name) => page.js(`(() => { const item = document.querySelector(${show(selector)}); return item ? getComputedStyle(item)[${show(name)}] : null })()`)
  const fitsScreen = () =>
    page.js(`document.documentElement.scrollWidth <= window.innerWidth + 1 &&
      [...document.querySelectorAll('#root *')].every((item) => item.closest('[aria-hidden="true"]') || item.getClientRects().length === 0 || item.getBoundingClientRect().right <= window.innerWidth + 1)`)
  const lyricsPage = (song) => `/admin/releases/${id}/tracks/${song.songId}/lyrics`
  const row = (place) => `ol[aria-label="Lines"] > li[data-line="${place}"]`
  const rowButton = (place) => `${row(place)} > button`
  // The moment buttons of the opened line that are pressed in.
  const pressed = () => page.js(`[...document.querySelectorAll('${EXTRAS} [role="group"][aria-label="Moment"] button')].filter((button) => button.getAttribute('aria-pressed') === 'true').map((button) => button.innerText.trim())`)
  const says = () => textOf(`${EXTRAS} [data-moment-says]`)
  const openRow = async (place) => {
    await page.clickSelector(rowButton(place))
    if (!(await page.waitFor(() => exists(`${row(place)} ${EXTRAS}`)))) throw new Error(`Line ${place} did not open. The page shows: ${await page.text()}`)
  }

  // --- The admin: moments and notes in the timing tool ---------------------------------------
  await logInOnScreen(admin)
  await page.goto(lyricsPage(momentsSong))
  await page.need('Lyrics of Moments')
  await page.waitFor(() => exists(BOX))
  await page.click('Timing')
  await page.need('Every line has a time.')
  check('a line that is not opened shows no moment and no note box', !(await exists(EXTRAS)))

  await openRow(1)
  const offered = await page.js(`[...document.querySelectorAll('${EXTRAS} [role="group"][aria-label="Moment"] button')].map((button) => button.innerText.trim())`)
  check('an opened line offers the four moments, and None', offered.join() === 'None,Hit,Glow,Shake,Flash', show(offered))
  check('a line starts with no moment', (await pressed()).join() === 'None' && (await says()).includes('A moment is an effect'), `${show(await pressed())} / ${await says()}`)
  check('and it has a box for a note', (await exists(`${EXTRAS} ${NOTE_BOX}`)) && (await page.js(`document.querySelector(${show(NOTE_BOX)}).value`)) === '')

  await page.click('Glow')
  check('picking Glow marks it, says what it does and labels the line', (await page.waitFor(async () => (await pressed()).join() === 'Glow')) && (await says()).includes('bloom') && (await textOf(rowButton(1))).includes('Glow'), `${show(await pressed())} / ${await says()} / ${await textOf(rowButton(1))}`)
  await page.click('Hit')
  check('a line carries one moment: Hit takes the place of Glow', (await page.waitFor(async () => (await pressed()).join() === 'Hit')) && (await says()).includes('whole screen') && !(await textOf(rowButton(1))).includes('Glow') && (await textOf(rowButton(1))).includes('Hit'), `${show(await pressed())} / ${await textOf(rowButton(1))}`)
  let lines = await settled(momentsSong, (now) => now[1] === '4.5|The big line|hit|-')
  check('the moment is saved by itself', lines[1] === '4.5|The big line|hit|-', show(lines))

  await page.type(NOTE_BOX, 'First take.')
  check('a note typed on the line labels it', await page.waitFor(async () => (await textOf(rowButton(1))).includes('Note')), await textOf(rowButton(1)))
  lines = await settled(momentsSong, (now) => now[1] === '4.5|The big line|hit|First take.')
  check('the note is saved by itself, beside the moment', lines[1] === '4.5|The big line|hit|First take.', show(lines))
  check('the opened line fits a phone screen', await fitsScreen())
  await page.shot('moments-1-timing-phone')

  await openRow(2)
  check('opening another line closes the first', (await page.js(`document.querySelectorAll(${show(EXTRAS)}).length`)) === 1 && (await pressed()).join() === 'None', show(await pressed()))
  await page.click('Glow')
  await openRow(3)
  await page.type(NOTE_BOX, 'Written on a train.')
  await openRow(5)
  await page.click('Shake')
  await openRow(6)
  await page.click('Flash')
  await openRow(0)
  await page.click('Shake')
  await page.waitFor(async () => (await pressed()).join() === 'Shake')
  await page.click('None')
  check('None takes a moment away again', (await page.waitFor(async () => (await pressed()).join() === 'None')) && !(await textOf(rowButton(0))).includes('Shake'), `${show(await pressed())} / ${await textOf(rowButton(0))}`)
  const AFTER_TOOL = ['1.5|Opening line|-|-', '4.5|The big line|hit|First take.', '7.5|A glowing line|glow|-', `10.5|${ARABIC}|-|Written on a train.`, '||-|-', '13.5|A shaking line|shake|-', '16|A flashing line|flash|-']
  lines = await settled(momentsSong, (now) => now.join('\n') === AFTER_TOOL.join('\n'))
  check('every line holds what it was given, and the times are as they were', lines.join('\n') === AFTER_TOOL.join('\n'), show(lines))
  const labels = await page.js(`[...document.querySelectorAll('ol[aria-label="Lines"] > li[data-line] > button')].map((button) => ['Hit', 'Glow', 'Shake', 'Flash', 'Note'].filter((label) => [...button.querySelectorAll('span')].some((span) => span.innerText.trim() === label)).join('+'))`)
  check('the list shows which lines carry what', labels.join() === ',Hit+Note,Glow,Note,Shake,Flash', show(labels))

  // Correcting the words, and reading a file over them.
  await page.click('Words')
  await page.waitFor(() => exists(BOX))
  await page.type(BOX, words(FIRST).replace('The big line', 'The biggest line'))
  lines = await settled(momentsSong, (now) => now[1] === '4.5|The biggest line|hit|First take.')
  check('a line whose words are corrected keeps its time, its moment and its note', lines[1] === '4.5|The biggest line|hit|First take.' && lines[6] === '16|A flashing line|flash|-', show(lines))
  await page.setFiles('input[aria-label="Lyrics file"]', [lrcFile])
  await page.need('Replace the lyrics of this song with “moments.lrc”?')
  await page.click('Replace')
  lines = await settled(momentsSong, (now) => now.join('\n') === LAST.join('\n'))
  check('an LRC file read over the lyrics brings its times; the moments and notes stay on their lines', lines.join('\n') === LAST.join('\n'), show(lines))

  // A line without a time.
  await page.goto(lyricsPage(plainSong))
  await page.need('Lyrics of Plain')
  await page.waitFor(() => exists(BOX))
  await page.click('Timing')
  await page.waitFor(() => exists(rowButton(1)))
  check('a note that is already there shows in the list', (await textOf(rowButton(0))).includes('Note'), await textOf(rowButton(0)))
  await openRow(1)
  await page.click('Hit')
  check('a moment on a line without a time says it waits for one', await page.waitFor(async () => (await says()).includes('It plays once the line has a time.')), await says())
  lines = await settled(plainSong, (now) => now[1] === '|Plain two|hit|-')
  check('it is saved all the same', lines.join('\n') === ['|Plain one|-|A plain note.', '|Plain two|hit|-'].join('\n'), show(lines))

  await page.setSize(1280, 800)
  await page.goto(lyricsPage(momentsSong))
  await page.need('Lyrics of Moments')
  await page.waitFor(() => exists(BOX))
  await page.click('Timing')
  await page.need('Every line has a time.')
  await openRow(1)
  check('the lines come back as they were saved', (await pressed()).join() === 'Hit' && (await page.js(`document.querySelector(${show(NOTE_BOX)}).value`)) === 'First take.' && (await textOf(rowButton(1))).includes('The biggest line'), `${show(await pressed())} / ${await textOf(rowButton(1))}`)
  check('the opened line fits a laptop screen', await fitsScreen())
  await page.shot('moments-2-timing-laptop')
  await page.setSize(390, 844, true)

  // --- The friend ---------------------------------------------------------------------------------------
  await page.goto('/')
  await page.openAccount()
  await page.click('Log out')
  await page.need('No account yet?')
  await logInOnScreen(friend)
  await page.need(title)
  await page.waitFor(() => page.js(`[...document.querySelectorAll('button')].some((button) => button.innerText.trim() === 'Play' && !button.disabled)`))
  await page.click('Play')
  await page.waitFor(async () => (await textOf(`${MINI} button[aria-label="Open the player"]`)).includes('Moments'))
  await page.clickSelector(`${MINI} button[aria-label="Open the player"]`)
  await page.waitFor(() => exists(NOW))
  await page.waitFor(() => page.has('Lyrics'))
  await page.click('Lyrics')
  await page.waitFor(() => exists(VIEW))

  const second = async () => Number(await attr(SEEK, 'aria-valuenow'))
  const lineOn = () => textOf(`${VIEW} button[aria-current="true"]`)
  const tapLine = (text) => page.js(`[...document.querySelectorAll(${show(`${NOW} [role="group"][aria-label="Lyrics"] button[data-line]`)})].find((line) => line.innerText.trim() === ${show(text)}).click()`)
  const moments = (kind) => page.js(`window.__moments.filter((moment) => moment.kind === ${show(kind)})`)
  const shakes = () => page.js('window.__shakes')
  const lastMoment = () => attr(VIEW, 'data-last-moment')
  const pause = async () => {
    await page.clickSelector(`${NOW} button[aria-label="Pause"]`)
    await page.waitFor(() => exists(`${NOW} button[aria-label="Play"]`))
  }

  const marked = await page.js(`[...document.querySelectorAll(${show(`${VIEW} button[data-line]`)})].map((line) => line.dataset.effect ?? '-')`)
  check('the friend gets the lines with their moments', marked.join() === '-,hit,glow,-,shake,flash', show(marked))

  // From the first line on: the Hit comes three seconds later.
  await tapLine('Opening line')
  check('Hit: as its line starts, the line lands over the screen', await page.waitFor(() => exists(HIT), { timeout: 12000 }), `second ${await second()}, line ${await lineOn()}`)
  const landed = await page.js(`(() => {
    const hit = document.querySelector(${show(HIT)}); if (!hit) return null
    const words = hit.querySelector('p'); const screen = document.querySelector(${show(NOW)}).getBoundingClientRect(); const box = hit.getBoundingClientRect()
    const small = parseFloat(getComputedStyle(document.querySelector(${show(`${VIEW} button[data-line]`)})).fontSize)
    return { text: words.innerText.trim(), covers: Math.abs(box.width - screen.width) <= 2 && Math.abs(box.height - screen.height) <= 2, pointer: getComputedStyle(hit).pointerEvents, hidden: hit.getAttribute('aria-hidden'),
      size: parseFloat(getComputedStyle(words).fontSize), small, lasts: getComputedStyle(words).animationDuration, name: getComputedStyle(words).animationName, dir: words.getAttribute('dir'), wide: words.offsetWidth, room: innerWidth }
  })()`)
  check('it shows the words of that line, far larger than the list', landed?.text === 'The biggest line' && landed.size >= landed.small * 1.5, show(landed))
  check('it covers the whole Now Playing screen and lets taps through', landed?.covers && landed.pointer === 'none' && landed.hidden === 'true', show(landed))
  check('it scales in, and stays until a little before the next line', landed?.name === 'moment-hit' && landed.lasts === '2.2s', show(landed))
  check('the large line fits the screen', landed && landed.wide <= landed.room, show(landed))
  check('the song is at that line', (await lineOn()) === 'The biggest line' && (await second()) >= 3 && (await second()) <= 6, `${await second()} / ${await lineOn()}`)
  await page.sleep(500)
  await page.shot('moments-3-hit-phone')
  check('the Hit goes away by itself', await page.waitFor(async () => !(await exists(HIT)), { timeout: 6000 }))

  check('Glow: the line glows while it is sung', await page.waitFor(async () => (await lineOn()) === 'A glowing line' && (await css(`${VIEW} button[aria-current="true"]`, 'animationName')) === 'moment-glow', { timeout: 10000 }), `${await lineOn()} / ${await css(`${VIEW} button[aria-current="true"]`, 'animationName')}`)
  await page.sleep(700)
  const bloom = await css(`${VIEW} button[aria-current="true"]`, 'textShadow')
  check('with a bloom of light around its words', typeof bloom === 'string' && bloom !== 'none' && /[1-9]\d*(\.\d+)?px/.test(bloom), bloom)
  await page.shot('moments-4-glow-phone')
  check('a line without a moment has none', (await css(`${VIEW} button[data-line="0"]`, 'animationName')) === 'none' && (await css(`${VIEW} button[data-line="0"]`, 'textShadow')) === 'none')
  check('the glow leaves with its line', await page.waitFor(async () => (await lineOn()) === ARABIC && (await css(`${VIEW} button[data-line="2"]`, 'animationName')) === 'none', { timeout: 10000 }), await lineOn())

  check('Shake: the screen shakes as its line starts', await page.waitFor(async () => (await shakes()).length === 1, { timeout: 12000 }), show(await shakes()))
  check('the whole Now Playing screen, for 300 ms', (await shakes())[0]?.on === 'dialog' && (await lineOn()) === 'A shaking line', `${show(await shakes())} / ${await lineOn()}`)

  check('Flash: the screen pulses once as its line starts', await page.waitFor(async () => (await moments('flash')).length === 1, { timeout: 12000 }), show(await moments('flash')))
  const pulse = (await moments('flash'))[0]
  check('in a color, over the whole screen, letting taps through', pulse && pulse.covers && pulse.inside && pulse.pointer === 'none' && pulse.color !== 'rgba(0, 0, 0, 0)' && pulse.color !== 'transparent', show(pulse))
  check('the flash is gone in half a second', await page.waitFor(async () => !(await exists(FLASH)), { timeout: 3000 }))
  await pause()
  const once = { hits: (await moments('hit')).length, flashes: (await moments('flash')).length, shakes: (await shakes()).length }
  check('each moment played once', once.hits === 1 && once.flashes === 1 && once.shakes === 1, show(once))

  // --- Line notes --------------------------------------------------------------------------------
  const dot = (place) => `${VIEW} [data-note-dot="${place}"]`
  const note = (place) => `${VIEW} [data-line-note="${place}"]`
  const bring = (selector) => page.js(`document.querySelector(${show(selector)}).scrollIntoView({ block: 'center' })`)
  const dots = await page.js(`[...document.querySelectorAll(${show(`${VIEW} [data-note-dot]`)})].map((item) => item.dataset.noteDot)`)
  check('the lines with a note, and only those, show a dot', dots.join() === '1,3', show(dots))
  check('nothing is open before a dot is tapped', !(await exists(`${VIEW} [data-line-note]`)) && (await attr(dot(1), 'aria-expanded')) === 'false')
  const sides = await page.js(`(() => { const at = (selector) => document.querySelector(selector).getBoundingClientRect(); const size = at(${show(dot(1))})
    return { latin: at(${show(dot(1))}).left >= at(${show(`${VIEW} button[data-line="1"]`)}).right - 1, arabic: at(${show(dot(3))}).right <= at(${show(`${VIEW} button[data-line="3"]`)}).left + 1, width: size.width, height: size.height } })()`)
  check('the dot stands at the end of its line: on the right for English, on the left for Arabic', sides.latin && sides.arabic, show(sides))
  check('it is big enough for a finger', sides.width >= 36 && sides.height >= 36, show(sides))

  const before = await second()
  await bring(dot(1))
  await page.sleep(300)
  await page.clickSelector(dot(1))
  check('a tap on the dot opens the note under the line', (await page.waitFor(() => exists(note(1)))) && (await textOf(note(1))).trim() === 'First take.' && (await attr(dot(1), 'aria-expanded')) === 'true' && (await attr(note(1), 'role')) === 'note', await textOf(note(1)))
  const under = await page.js(`document.querySelector(${show(note(1))}).getBoundingClientRect().top >= document.querySelector(${show(`${VIEW} button[data-line="1"]`)}).getBoundingClientRect().bottom - 1`)
  check('the note sits below its line', under)
  check('the tap moves nothing in the song', (await second()) === before && (await exists(`${NOW} button[aria-label="Play"]`)), `${before} -> ${await second()}`)
  await bring(dot(3))
  await page.sleep(300)
  await page.clickSelector(dot(3))
  check('opening another note closes the first', (await page.waitFor(() => exists(note(3)))) && !(await exists(note(1))) && (await textOf(note(3))).trim() === 'Written on a train.', await textOf(VIEW))
  check('the notes fit a phone screen', await fitsScreen())
  await page.sleep(450)
  const read = await page.js(`(() => { const item = document.querySelector(${show(note(3))}); const style = getComputedStyle(item); return { opacity: Number(style.opacity), color: style.color, ink: getComputedStyle(document.querySelector(${show(`${NOW} h1`)})).color } })()`)
  check('the note is as bright as the title of the song', read.opacity === 1 && read.color === read.ink, show(read))
  await page.shot('moments-5-note-phone')
  await page.clickSelector(dot(3))
  check('a second tap closes the note', (await page.waitFor(async () => !(await exists(note(3))))) && (await attr(dot(3), 'aria-expanded')) === 'false')

  // --- When a moment does not play ----------------------------------------------------------
  const key = (name) => page.js(`(() => { const bar = document.querySelector(${show(SEEK)}); bar.focus(); bar.dispatchEvent(new KeyboardEvent('keydown', { key: ${show(name)}, bubbles: true })) })()`)
  await page.click('Lyrics')
  await page.waitFor(async () => !(await exists(VIEW)))
  await key('Home')
  await page.waitFor(async () => (await second()) === 0)
  await page.clickSelector(`${NOW} button[aria-label="Play"]`)
  await page.waitFor(async () => (await second()) >= 6, { timeout: 20000 })
  check('with the words put away, nothing plays over the cover', (await moments('hit')).length === 1 && !(await exists(HIT)), show(await moments('hit')))
  await page.click('Lyrics')
  await page.waitFor(() => exists(VIEW))
  await page.sleep(500)
  check('opening the words in the middle of a line does not play its moment', (await moments('hit')).length === 1 && (await lastMoment()) !== 'hit:1', `${show(await moments('hit'))} / ${await lastMoment()}`)

  await tapLine('A flashing line')
  check('a tap on a line with a moment plays it', await page.waitFor(async () => (await moments('flash')).length === 2, { timeout: 8000 }), show(await moments('flash')))
  await pause()

  // --- Less motion ----------------------------------------------------------------------------
  await page.setLessMotion(true)
  await page.sleep(300)
  await tapLine('A shaking line')
  await page.waitFor(async () => (await lastMoment()) === 'shake:5', { timeout: 8000 })
  await page.sleep(500)
  check('with less motion the screen does not shake', (await lastMoment()) === 'shake:5' && (await shakes()).length === 1, `${await lastMoment()} / ${show(await shakes())}`)
  await page.waitFor(async () => (await lastMoment()) === 'flash:6', { timeout: 10000 })
  await page.sleep(400)
  check('and does not flash', (await lastMoment()) === 'flash:6' && (await moments('flash')).length === 2 && !(await exists(FLASH)), `${await lastMoment()} / ${show(await moments('flash'))}`)
  await tapLine('The biggest line')
  check('the Hit still shows the line, as a plain fade', (await page.waitFor(() => exists(HIT), { timeout: 8000 })) && (await css(`${HIT} p`, 'animationName')) === 'moment-veil', await css(`${HIT} p`, 'animationName'))
  await page.waitFor(async () => (await lineOn()) === 'A glowing line', { timeout: 10000 })
  await page.sleep(300)
  const still = { name: await css(`${VIEW} button[aria-current="true"]`, 'animationName'), shadow: await css(`${VIEW} button[aria-current="true"]`, 'textShadow') }
  check('the Glow is simply there, without moving', still.name === 'none' && still.shadow !== 'none', show(still))
  await pause()
  await page.setLessMotion(false)

  // --- Words without times ---------------------------------------------------------------------
  const flashesBefore = (await moments('flash')).length
  const hitsBefore = (await moments('hit')).length
  await page.clickSelector(`${NOW} button[aria-label="Next song"]`)
  check('the next song has plain words', await page.waitFor(async () => (await textOf(`${NOW} h1`)) === 'Plain' && (await attr(VIEW, 'data-synced')) === 'false'), await textOf(NOW))
  check('a note shows there too, behind its dot', (await page.waitFor(() => exists(dot(0)))) && !(await exists(dot(1))))
  await page.clickSelector(dot(0))
  check('and opens with a tap', (await page.waitFor(() => exists(note(0)))) && (await textOf(note(0))).trim() === 'A plain note.', await textOf(VIEW))
  await page.sleep(1200)
  await page.shot('moments-6-plain-note-phone')
  check('a line without a time never plays its moment', (await moments('hit')).length === hitsBefore && (await moments('flash')).length === flashesBefore && !(await exists(HIT)), show(await moments('hit')))

  // --- Immersive mode -----------------------------------------------------------------------------
  await page.setSize(1280, 800)
  // Previous starts a song again once it has played three seconds, so it may take two presses.
  for (let tries = 0; tries < 3 && (await textOf(`${NOW} h1`)) !== 'Moments'; tries++) {
    await page.clickSelector(`${NOW} button[aria-label="Previous song"]`)
    await page.waitFor(async () => (await textOf(`${NOW} h1`)) === 'Moments', { timeout: 2500 })
  }
  await page.waitFor(() => exists(VIEW))
  await page.clickSelector(`${NOW} button[aria-label="Immersive mode"]`)
  check('immersive mode shows the words with their dots', (await page.waitFor(() => exists(`${STAGE} [role="group"][aria-label="Lyrics"][data-big]`))) && (await page.waitFor(() => exists(`${STAGE} [data-note-dot="1"]`))))
  await tapLine('Opening line')
  check('a Hit plays in immersive mode too, over the whole screen', await page.waitFor(() => exists(HIT), { timeout: 12000 }), `second ${await second()}`)
  const wide = await page.js(`(() => { const hit = document.querySelector(${show(HIT)}); if (!hit) return null; const box = hit.getBoundingClientRect(); const words = hit.querySelector('p')
    return { covers: box.width >= innerWidth - 2 && box.height >= innerHeight - 2, text: words.innerText.trim(), fits: words.offsetWidth <= innerWidth, size: parseFloat(getComputedStyle(words).fontSize) } })()`)
  check('large enough to read across a room', wide?.covers && wide.text === 'The biggest line' && wide.fits && wide.size >= 90, show(wide))
  await page.sleep(500)
  await page.shot('moments-7-hit-immersive')
  await page.waitFor(async () => !(await exists(HIT)), { timeout: 6000 })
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
