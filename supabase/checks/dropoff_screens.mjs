// Screen check for step 2.4: the drop-off map on a song's Stats screen. Two
// throwaway friends get a throwaway release. Their listens are reported
// straight to the server, the way the app reports them, each with the parts
// of the song it heard and the place it stopped at. The check then reads the
// map: its summary, the line, the dots where listens stopped, what pointing
// at a moment says (mouse and keyboard), and the table under it. The admin's
// own listen is left out, and a friend who asks for the map is refused.
//
// The release goes out to the throwaway friends only, so no real friend ever
// sees it. Everything is deleted at the end.
//
// Run it with the other screen checks:   npm run screens:check
// or alone:   node --env-file=.env.local supabase/checks/dropoff_screens.mjs [address of the app]

import { randomUUID } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { hexToRgb } from '../../src/lib/color.ts'
import { logIn, makeAccount, removeCheckReleases, reporter } from './lib/api.mjs'
import { openBrowser } from './lib/browser.mjs'
import { writePng } from './lib/png.mjs'
import { testSong } from './lib/songs.mjs'
import { CHECK_LABEL, removeCheckData, sql } from './lib/sql.mjs'

const baseUrl = process.argv[2] ?? 'http://localhost:5173'
const title = `${CHECK_LABEL}: drop-off test`
const { check, finish } = reporter()
const show = (value) => JSON.stringify(value)

try {
  await fetch(baseUrl)
} catch {
  console.error(`Nothing answers at ${baseUrl}. Start the app first:  npm run dev`)
  process.exit(1)
}

const folder = mkdtempSync(join(tmpdir(), 'music-dropoff-'))
const coverFile = join(folder, 'cover.png')
writePng(coverFile, 600, 600, (x, y) => hexToRgb(x + y < 600 ? '#0b3954' : '#ff6663'))
const PALETTE = ['#0b3954', '#ff6663', '#e0ff4f', '#bfd7ea', '#fefffe']

// The server is told each song is 3 minutes 20 long, so 1% of it is two
// seconds. The file behind it is the short test tone: nothing is played here.
const SONG_MS = 200_000
const SONGS = ['Heard', 'Unheard'].map((name) => ({ title: name, id: randomUUID(), versionId: randomUUID() }))
// The first so-many parts heard so-many times each, the rest not at all.
const parts = (count, times = 1) => [...new Array(count).fill(times), ...new Array(100 - count).fill(0)]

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
  const people = [await makeAccount(), await makeAccount()]
  mine.usernames.push(admin.username, ...people.map((person) => person.username))
  const adminLogin = await logIn(admin.username, admin.password)
  api = adminLogin.client
  const [first, second] = await Promise.all(people.map(async (person) => ({ ...person, ...(await logIn(person.username, person.password)) })))
  await removeCheckReleases(api)
  const bucket = api.storage.from('media')

  // --- A release that is out, for the two throwaway friends only -------------------------
  const made = await api.from('releases').insert({ title, type: 'single' }).select().single()
  if (made.error) throw new Error(`Could not start a release: ${made.error.message}`)
  const id = made.data.id
  const cover = new Blob([readFileSync(coverFile)], { type: 'image/png' })
  const setUp = [
    await api.from('releases').update({ audience_mode: 'selected' }).eq('id', id),
    await api.from('release_audience').insert([first, second].map((person) => ({ release_id: id, user_id: person.id }))),
    ...(await Promise.all(['cover.jpg', 'cover_blur.jpg'].map((name) => bucket.upload(`releases/${id}/${name}`, cover, { contentType: 'image/png', cacheControl: '3600', upsert: true })))),
    await api.from('releases').update({ cover_path: `releases/${id}/cover.jpg`, cover_blur_path: `releases/${id}/cover_blur.jpg`, palette: PALETTE }).eq('id', id),
  ]
  for (const song of SONGS) {
    const place = `songs/${song.id}/${song.versionId}`
    setUp.push(
      await bucket.upload(`${place}/audio.mp3`, new Blob([testSong()], { type: 'audio/mpeg' }), { contentType: 'audio/mpeg', cacheControl: '31536000' }),
      await bucket.upload(`${place}/analysis.json`, new Blob(['{}'], { type: 'application/json' }), { contentType: 'application/json', cacheControl: '31536000' }),
      await api.rpc('add_track', { p_release_id: id, p_song_id: song.id, p_version_id: song.versionId, p_title: song.title, p_duration_ms: SONG_MS }),
    )
  }
  setUp.push(await api.rpc('publish_release', { p_release_id: id }))
  const problem = setUp.find((answer) => answer.error)?.error
  if (problem) throw new Error(`Could not make the release: ${problem.message}`)
  const [heard, unheard] = SONGS

  // --- The listens of the first song --------------------------------------------------------
  const LISTENS = [
    // Two that played to the end.
    { who: first, heard: SONG_MS, buckets: parts(100), exit: SONG_MS, end: 'finished' },
    { who: second, heard: SONG_MS, buckets: parts(100), exit: SONG_MS, end: 'finished' },
    // Two that stopped 40% in (1:20): a skip, and the app closed after hearing that stretch twice.
    { who: first, heard: 80_000, buckets: parts(40), exit: 80_000, end: 'skipped' },
    { who: second, heard: 160_000, buckets: parts(40, 2), exit: 81_000, end: 'closed' },
    // One that stopped 10% in (0:20).
    { who: second, heard: 20_000, buckets: parts(10), exit: 20_000, end: 'skipped' },
    // The admin's own skip half-way, which the map leaves out.
    { who: adminLogin, heard: 100_000, buckets: parts(50, 9), exit: 100_000, end: 'skipped' },
  ].map((listen) => ({ ...listen, id: randomUUID() }))
  const send = async (listen, opening) => {
    const { error } = await listen.who.client.rpc('report_listen', {
      p_session_id: listen.id,
      p_song_id: heard.id,
      p_version_id: heard.versionId,
      p_release_id: id,
      p_heard_ms: opening ? 0 : listen.heard,
      p_buckets: opening ? parts(0) : listen.buckets,
      p_exit_ms: opening ? 0 : listen.exit,
      p_end_reason: opening ? null : listen.end,
    })
    if (error) throw new Error(`Could not report a listen: ${error.message}`)
  }
  // Each listen begins, is moved an hour into the past (the server refuses
  // heard time that is ahead of its own clock), and then reports its end.
  for (const listen of LISTENS) await send(listen, true)
  sql(`update public.listen_sessions set started_at = now() - interval '1 hour' where id in (${LISTENS.map((listen) => `'${listen.id}'`).join(', ')});`)
  for (const listen of LISTENS) await send(listen, false)

  const forged = await first.client.rpc('listen_dropoff', { p_release_id: id, p_song_id: heard.id })
  check('a friend who asks the server for the drop-off map is refused', forged.error?.code === '42501' && !forged.data, show(forged.error ?? forged.data))

  // --- Helpers ------------------------------------------------------------------------------------
  page = await openBrowser(baseUrl)
  const tidy = (text) => text.replace(/\s+/g, ' ').trim()
  const textOf = async (selector) => tidy(await page.js(`document.querySelector(${show(selector)})?.innerText ?? ''`))
  const PLOT = '[data-dropoff-plot]'
  const READOUT = '[data-dropoff-readout]'
  const fitsScreen = () =>
    page.js(`document.documentElement.scrollWidth <= window.innerWidth + 1 &&
      [...document.querySelectorAll('main *')].every((item) => item.getClientRects().length === 0 || item.getBoundingClientRect().right <= window.innerWidth + 1)`)
  // Moves the mouse to a place across the drawing: 0 is its left edge, 1 its right.
  const pointAt = (across) =>
    page.js(`(() => { const plot = document.querySelector(${show(PLOT)}); const box = plot.getBoundingClientRect()
      plot.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerType: 'mouse', clientX: box.left + box.width * ${across}, clientY: box.top + box.height / 2 })) })()`)
  const press = (key, shift = false) =>
    page.js(`document.querySelector(${show(PLOT)}).dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: ${show(key)}, shiftKey: ${shift} }))`)
  const spoken = () => page.js(`document.querySelector(${show(PLOT)}).getAttribute('aria-valuetext')`)

  await page.goto('/login')
  await page.need('No account yet?')
  await page.type('input[name="username"]', admin.username)
  await page.type('input[name="password"]', admin.password)
  await page.click('Log in')
  if (!(await page.atHomeAs(admin.username))) throw new Error(`Could not log in as the admin. The page shows: ${await page.text()}`)

  // --- The map of a song with listens ----------------------------------------------------------
  await page.goto(`/admin/stats/${id}/${heard.id}`)
  await page.need('Track 1 of 2')
  check('the song screen has a drop-off map', (await page.waitText('Drop-off map')) && (await page.js(`Boolean(document.querySelector(${show(PLOT)}))`)), await page.text())
  check(
    'it says in words how the listens ended and where most stopped',
    (await textOf('[data-dropoff-summary]')) === '5 listens. 2 played to the end, 3 stopped before it. Most stops, 2, were around 1:20.',
    await textOf('[data-dropoff-summary]'),
  )
  check('the legend names the line and the dots', (await textOf('[data-dropoff] [data-legend]')) === 'Times heard A listen stopped here', await textOf('[data-dropoff] [data-legend]'))
  const line = await page.js(`document.querySelector('${PLOT} svg path[stroke]').getAttribute('d')`)
  check(
    'the line is as high as each part was heard: six times at the start, five until 1:20, twice after',
    line.startsWith('M0 0H1') && line.includes('H10V8.33H11') && line.includes('H40V33.33H41') && line.endsWith('H100'),
    line.slice(0, 200),
  )
  check(
    'the numbers along the side are round, the ones underneath are moments of the song',
    show(await page.js(`[...document.querySelector(${show(PLOT)}).previousElementSibling.children].map((item) => item.innerText)`)) === show(['0', '2', '4', '6']) &&
      show(await page.js(`[...document.querySelector(${show(PLOT)}).parentElement.nextElementSibling.children].map((item) => item.innerText)`)) === show(['0:00', '0:50', '1:40', '2:30', '3:20']),
    await textOf('[data-dropoff]'),
  )
  const dots = await page.js(`(() => { const box = document.querySelector(${show(PLOT)}).getBoundingClientRect()
    return [...document.querySelectorAll('[data-stop]')].map((dot) => { const own = dot.getBoundingClientRect()
      return { part: Number(dot.dataset.stop), across: Math.round(((own.left + own.width / 2 - box.left) / box.width) * 1000) / 10, up: Math.round(((box.bottom - (own.top + own.height / 2)) / box.height) * 100) } }) })()`)
  check(
    'a dot marks each place where listens stopped, on the line, and the admin’s own stop is not among them',
    show(dots) === show([{ part: 10, across: 10.5, up: 83 }, { part: 40, across: 40.5, up: 33 }]),
    show(dots),
  )
  check('nothing is read out until a moment is pointed at', !(await page.js(`Boolean(document.querySelector(${show(READOUT)}))`)))
  check('the drop-off map fits a phone screen', await fitsScreen())
  await page.sleep(300)
  await page.shot('dropoff-1-phone')

  // --- Pointing at a moment -----------------------------------------------------------------------
  await pointAt(0.405)
  check('pointing at 1:20 reads out how often it was heard and that two listens stopped there', await page.waitFor(async () => (await textOf(READOUT)) === '2 times heard at 1:20 2 listens stopped here'), await textOf(READOUT))
  await page.shot('dropoff-2-pointing-phone')
  await pointAt(0.999)
  check('at the far right the readout stays on the screen', (await page.waitFor(async () => (await textOf(READOUT)) === '2 times heard at 3:18')) && (await page.js(`document.querySelector(${show(READOUT)}).getBoundingClientRect().right <= window.innerWidth`)), await textOf(READOUT))
  await pointAt(0.001)
  check('and at the far left too', (await page.waitFor(async () => (await textOf(READOUT)) === '6 times heard at 0:00')) && (await page.js(`document.querySelector(${show(READOUT)}).getBoundingClientRect().left >= 0`)), await textOf(READOUT))
  await page.js(`document.querySelector(${show(PLOT)}).dispatchEvent(new PointerEvent('pointerout', { bubbles: true, pointerType: 'mouse', relatedTarget: document.body }))`)
  check('when the mouse leaves, the readout goes', await page.waitFor(async () => !(await page.js(`Boolean(document.querySelector(${show(READOUT)}))`))))

  // --- The same with the keyboard ---------------------------------------------------------------------
  await page.js(`document.querySelector(${show(PLOT)}).focus()`)
  check('with the keyboard on it, the map starts at the beginning of the song', await page.waitFor(async () => (await textOf(READOUT)) === '6 times heard at 0:00'), await textOf(READOUT))
  await press('ArrowRight', true)
  check('Shift and an arrow move ten parts', (await page.waitFor(async () => (await textOf(READOUT)) === '5 times heard at 0:20 1 listen stopped here')) && (await spoken()) === '0:20: heard 5 times, 1 listen stopped here', `${await textOf(READOUT)} | ${await spoken()}`)
  await press('ArrowLeft')
  check('an arrow moves one', (await page.waitFor(async () => (await textOf(READOUT)) === '6 times heard at 0:18')) && (await spoken()) === '0:18: heard 6 times', `${await textOf(READOUT)} | ${await spoken()}`)
  await press('End')
  check('End goes to the last part', await page.waitFor(async () => (await textOf(READOUT)) === '2 times heard at 3:18'), await textOf(READOUT))
  await press('Escape')
  check('Escape puts the readout away', await page.waitFor(async () => !(await page.js(`Boolean(document.querySelector(${show(READOUT)}))`))))

  // --- The table ------------------------------------------------------------------------------------------
  check('the table is folded away at first', !(await page.js(`document.querySelector('[data-dropoff] details').open`)))
  await page.clickSelector('[data-dropoff] details summary')
  const rows = (await page.js(`[...document.querySelectorAll('[data-dropoff] tbody tr')].map((row) => row.innerText)`)).map(tidy)
  check(
    'opened, it gives the same numbers in ten stretches',
    rows.length === 10 && rows[0] === '0:00 to 0:20 6 0' && rows[1] === '0:20 to 0:40 5 1' && rows[4] === '1:20 to 1:40 2 2' && rows[9] === '3:00 to 3:20 2 0',
    show(rows),
  )
  check('with the table open the screen still fits a phone', await fitsScreen())

  // --- A song nobody started --------------------------------------------------------------------------------
  await page.goto(`/admin/stats/${id}/${unheard.id}`)
  await page.need('Track 2 of 2')
  check('a song nobody started says so and draws nothing', (await page.waitFor(async () => (await textOf('[data-dropoff-summary]')) === 'Nobody has started this song yet.')) && !(await page.js(`Boolean(document.querySelector(${show(PLOT)}))`)), await textOf('[data-dropoff]'))

  // --- A laptop-sized screen -----------------------------------------------------------------------------------
  await page.setSize(1280, 800, false)
  await page.goto(`/admin/stats/${id}/${heard.id}`)
  await page.need('Track 1 of 2')
  await page.waitFor(() => page.js(`Boolean(document.querySelector(${show(PLOT)}))`))
  check('the drop-off map fits a laptop screen', await fitsScreen())
  await pointAt(0.105)
  await page.waitFor(async () => (await textOf(READOUT)) !== '')
  await page.sleep(300)
  await page.shot('dropoff-3-laptop')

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
