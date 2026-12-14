// Screen check for step 2.3: the Stats screens of the admin panel. Three
// throwaway friends get a throwaway release. Two of them "listen" (their
// listens are reported straight to the server, the way the app reports them),
// one never does, and the throwaway admin listens too. The check then reads
// the Stats screens: the totals, the finish rate, the row and bar of every
// track, the friends by name, and that the admin's own listens are left out.
// A friend is refused, on the screen and behind it.
//
// The release goes out to the throwaway friends only, so no real friend ever
// sees it. Everything is deleted at the end.
//
// Run it with the other screen checks:   npm run screens:check
// or alone:   node --env-file=.env.local supabase/checks/stats_screens.mjs [address of the app]

import { randomUUID } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { hexToRgb } from '../../src/lib/color.ts'
import { listenedFor } from '../../src/lib/statsInfo.ts'
import { logIn, makeAccount, removeCheckReleases, reporter } from './lib/api.mjs'
import { openBrowser } from './lib/browser.mjs'
import { writePng } from './lib/png.mjs'
import { testSong } from './lib/songs.mjs'
import { CHECK_LABEL, removeCheckData, sql } from './lib/sql.mjs'

const baseUrl = process.argv[2] ?? 'http://localhost:5173'
const title = `${CHECK_LABEL}: stats test`
const { check, finish } = reporter()
const show = (value) => JSON.stringify(value)

try {
  await fetch(baseUrl)
} catch {
  console.error(`Nothing answers at ${baseUrl}. Start the app first:  npm run dev`)
  process.exit(1)
}

const folder = mkdtempSync(join(tmpdir(), 'music-stats-'))
const coverFile = join(folder, 'cover.png')
writePng(coverFile, 600, 600, (x, y) => hexToRgb(y < 300 ? '#3a1c71' : x < 300 ? '#d76d77' : '#ffaf7b'))
const PALETTE = ['#3a1c71', '#d76d77', '#ffaf7b', '#2a1454', '#f7e8d0']

// The server is told each song is three minutes long. The file behind it is
// the short test tone: nothing is played in this check.
const SONG_MS = 180_000
const SONGS = ['One', 'Two', 'Three'].map((name) => ({ title: name, id: randomUUID(), versionId: randomUUID() }))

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
  const people = [await makeAccount(), await makeAccount(), await makeAccount()]
  mine.usernames.push(admin.username, ...people.map((person) => person.username))
  const adminLogin = await logIn(admin.username, admin.password)
  api = adminLogin.client
  const [keen, casual, quiet] = await Promise.all(people.map(async (person) => ({ ...person, ...(await logIn(person.username, person.password)) })))
  await removeCheckReleases(api)
  const bucket = api.storage.from('media')

  // --- A release that is out, for the three throwaway friends only -----------------------
  const made = await api.from('releases').insert({ title, type: 'ep' }).select().single()
  if (made.error) throw new Error(`Could not start a release: ${made.error.message}`)
  const id = made.data.id
  const cover = new Blob([readFileSync(coverFile)], { type: 'image/png' })
  const setUp = [
    await api.from('releases').update({ audience_mode: 'selected' }).eq('id', id),
    await api.from('release_audience').insert([keen, casual, quiet].map((person) => ({ release_id: id, user_id: person.id }))),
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
  const [one, two, three] = SONGS

  // --- The listens ----------------------------------------------------------------------------
  // What counts depends on the rules of the moment, so the listens are sized by them.
  const rules = await api.from('settings').select('*').eq('id', 1).single()
  if (rules.error) throw new Error(`Could not read the rules: ${rules.error.message}`)
  const PLAY_MS = rules.data.play_seconds * 1000
  if (rules.data.daily_full_listen_cap < 2 || PLAY_MS * 100 >= SONG_MS * Math.min(rules.data.full_listen_percent, 98)) {
    throw new Error('The listen rules are too unusual for this check: it needs a daily limit of 2 or more, and a play that is shorter than a full listen of a 3-minute song.')
  }
  // Too short to be a play or a full listen under any rules.
  const A_MOMENT = 500
  const LISTENS = [
    // The keen friend: every track in full, the first one twice, and one skip of it.
    { who: keen, song: one, heard: SONG_MS, end: 'finished' },
    { who: keen, song: one, heard: SONG_MS, end: 'finished' },
    { who: keen, song: one, heard: A_MOMENT, end: 'skipped' },
    { who: keen, song: two, heard: SONG_MS, end: 'finished' },
    { who: keen, song: three, heard: SONG_MS, end: 'finished' },
    // The casual friend: a play of the first track that was skipped, and a glance at the second.
    { who: casual, song: one, heard: PLAY_MS, end: 'skipped' },
    { who: casual, song: two, heard: A_MOMENT, end: 'closed' },
    // The admin's own listen, which the stats leave out.
    { who: adminLogin, song: one, heard: SONG_MS, end: 'finished' },
  ].map((listen) => ({ ...listen, id: randomUUID() }))
  const send = async (listen, heard, end) => {
    const { error } = await listen.who.client.rpc('report_listen', {
      p_session_id: listen.id,
      p_song_id: listen.song.id,
      p_version_id: listen.song.versionId,
      p_release_id: id,
      p_heard_ms: heard,
      p_buckets: new Array(100).fill(heard >= SONG_MS ? 1 : 0),
      p_exit_ms: Math.min(heard, SONG_MS),
      p_end_reason: end,
    })
    if (error) throw new Error(`Could not report a listen: ${error.message}`)
  }
  // Each listen begins, is moved an hour into the past (the server refuses
  // heard time that is ahead of its own clock), and then reports its end.
  for (const listen of LISTENS) await send(listen, 0, null)
  sql(`update public.listen_sessions set started_at = now() - interval '1 hour' where id in (${LISTENS.map((listen) => `'${listen.id}'`).join(', ')});`)
  for (const listen of LISTENS) await send(listen, listen.heard, listen.end)

  const forged = await keen.client.rpc('listen_stats', {})
  check('a friend who asks the server for the stats is refused', forged.error?.code === '42501' && !forged.data, show(forged.error ?? forged.data))

  // --- Helpers ------------------------------------------------------------------------------------
  page = await openBrowser(baseUrl)
  const logInOnScreen = async (person) => {
    await page.goto('/login')
    await page.need('No account yet?')
    await page.type('input[name="username"]', person.username)
    await page.type('input[name="password"]', person.password)
    await page.click('Log in')
    if (!(await page.atHomeAs(person.username))) throw new Error(`Could not log in as ${person.username}. The page shows: ${await page.text()}`)
  }
  const tidy = (text) => text.replace(/\s+/g, ' ').trim()
  // The text of every thing that matches, in order.
  const texts = async (selector) => (await page.js(`[...document.querySelectorAll(${show(selector)})].map((item) => item.innerText)`)).map(tidy)
  const tile = async (label) => tidy(await page.js(`document.querySelector(${show(`[data-tile="${label}"]`)})?.innerText ?? ''`))
  // How long each bar is, as a share of the room it has (0 to 100), and how
  // wide its two parts are against each other.
  const bars = () =>
    page.js(`[...document.querySelectorAll('[data-bar]')].map((bar) => {
      const parts = [...bar.firstElementChild.children].map((part) => part.getBoundingClientRect().width)
      return { share: Math.round((bar.firstElementChild.getBoundingClientRect().width / bar.getBoundingClientRect().width) * 100), parts: parts.length, ratio: parts.length === 2 ? Math.round((parts[0] / parts[1]) * 10) / 10 : null, label: bar.getAttribute('aria-label') }
    })`)
  const meters = () => page.js(`[...document.querySelectorAll('[data-meter]')].map((meter) => Math.round((meter.firstElementChild.getBoundingClientRect().width / meter.getBoundingClientRect().width) * 100))`)
  const fitsScreen = () =>
    page.js(`document.documentElement.scrollWidth <= window.innerWidth + 1 &&
      [...document.querySelectorAll('main *')].every((item) => item.getClientRects().length === 0 || item.getBoundingClientRect().right <= window.innerWidth + 1)`)
  const rowOf = `[...document.querySelectorAll('[data-release-stats]')].find((row) => row.innerText.includes(${show(title)}))`

  // --- A friend has no way in -------------------------------------------------------------------
  await logInOnScreen(keen)
  await page.goto('/admin/stats')
  check('a friend who types the address of the Stats screen is refused', (await page.waitText('Admin only')) && !(await page.text()).includes('Finish rate'), await page.text())
  await page.goto('/')
  await page.openAccount()
  await page.click('Log out')
  await page.need('No account yet?')

  // --- The Stats screen -----------------------------------------------------------------------------
  await logInOnScreen(admin)
  await page.openAccount()
  await page.click('Open the admin panel')
  await page.need('Hi,')
  check(
    'the dashboard shows how the latest release is doing',
    await page.waitFor(async () => tidy(await page.js(`document.querySelector('[data-latest-release]')?.innerText ?? ''`)).includes(`${title} 5 plays, 4 full listens, 2 listeners`)),
    await page.text(),
  )
  await page.click('Stats')
  check('the menu opens the Stats screen', (await page.waitText('How your friends listen')) && (await page.path()) === '/admin/stats', await page.path())
  await page.waitFor(() => page.js(`Boolean(${rowOf})`))
  const row = tidy(await page.js(`${rowOf}?.innerText ?? ''`))
  check('the release is listed with its plays and full listens', row.includes('5 plays, 4 full listens'), row)
  check('with its listeners, its last listen and its finish rate', row.includes('EP, 2 listeners, last listen just now') && row.includes('57% finished'), row)
  check('the four headline numbers are there', (await texts('[data-tile]')).length === 4 && (await tile('Plays')) !== '' && (await tile('Time listened')) !== '', show(await texts('[data-tile]')))
  check('the Stats screen fits a phone screen', await fitsScreen())
  await page.sleep(300)
  await page.shot('stats-1-all-phone')

  // --- One release -------------------------------------------------------------------------------------
  await page.js(`${rowOf}.click()`)
  check('a release opens its own numbers', (await page.waitText('All stats')) && (await page.path()) === `/admin/stats/${id}` && (await page.waitFor(async () => (await texts('[data-track-stats]')).length === 3)), await page.path())
  check(
    'plays, full listens, finish rate and listeners of the release',
    show([await tile('Plays'), await tile('Full listens'), await tile('Finish rate'), await tile('Listeners')]) === show(['Plays 5', 'Full listens 4', 'Finish rate 57% of 7 starts', 'Listeners 2 of 3']),
    show(await texts('[data-tile]')),
  )
  const trackRows = await texts('[data-track-stats]')
  check(
    'every track has its row, in the order of the release',
    show(trackRows) ===
      show(['1 One 3 plays 2 full listens, finished 50% of 4 starts', '2 Two 1 play 1 full listen, finished 50% of 2 starts', '3 Three 1 play 1 full listen, finished 100% of 1 start']),
    show(trackRows),
  )
  const trackBars = await bars()
  check('the longest bar belongs to the most played track, the others are their share of it', show(trackBars.map((bar) => bar.share)) === show([100, 33, 33]), show(trackBars))
  check('a bar shows full listens first and the other plays after', trackBars[0].parts === 2 && trackBars[0].ratio >= 1.8 && trackBars[0].ratio <= 2.2 && trackBars[1].parts === 1, show(trackBars))
  check('each bar says its numbers in words too, and the legend names the two greens', trackBars[0].label === '3 plays, 2 heard in full' && tidy(await page.js(`document.querySelector('[data-legend]')?.innerText ?? ''`)) === 'Heard in full Other plays', show(trackBars))
  const friendRows = await texts('[data-friend-stats]')
  check(
    'the friends who get the release are listed by name, the keenest first',
    show(await page.js(`[...document.querySelectorAll('[data-friend-stats]')].map((item) => item.dataset.friendStats)`)) === show([keen.username, casual.username, quiet.username]),
    show(friendRows),
  )
  check(
    'each with what they heard',
    friendRows[0].includes('3 of 3 tracks') && friendRows[0].includes('4 plays, 4 full listens, last listened just now') && friendRows[1].includes('0 of 3 tracks') && friendRows[1].includes('1 play, 0 full listens') && friendRows[2].endsWith('Has not listened yet'),
    show(friendRows),
  )
  check('and a bar for how much of the release they heard in full', show(await meters()) === show([100, 0, 0]), show(await meters()))
  check('the admin is not among the listeners', !friendRows.some((text) => text.includes(`@${admin.username}`)), show(friendRows))
  check('the release screen fits a phone screen', await fitsScreen())
  await page.sleep(300)
  await page.shot('stats-2-release-phone')

  // --- One song --------------------------------------------------------------------------------------------
  await page.clickSelector('[data-track-stats]')
  check('a track opens the numbers of its song', (await page.waitText('Track 1 of 3')) && (await page.path()) === `/admin/stats/${id}/${one.id}`, await page.path())
  check(
    'plays, full listens, finish rate and skips of the song',
    show([await tile('Plays'), await tile('Full listens'), await tile('Finish rate'), await tile('Skips')]) === show(['Plays 3', 'Full listens 2', 'Finish rate 50% of 4 starts', 'Skips 2 moved on to another song']),
    show(await texts('[data-tile]')),
  )
  const summary = tidy(await page.js(`document.querySelector('[data-song-summary]')?.innerText ?? ''`))
  check('with how many friends played it and for how long', summary === `2 friends have played it, for ${listenedFor(2 * SONG_MS + A_MOMENT + PLAY_MS)} of listening in all. Last listen just now.`, summary)
  const songRows = await texts('[data-friend-stats]')
  check(
    'each friend with their plays of this song',
    songRows.length === 3 && songRows[0].includes('2 plays') && songRows[0].includes(`2 full listens, ${listenedFor(2 * SONG_MS + A_MOMENT)} of listening`) && songRows[1].includes('1 play') && songRows[1].includes('0 full listens') && songRows[2].endsWith('Has not listened yet'),
    show(songRows),
  )
  const songBars = await bars()
  check('and a bar each: twice as long for twice the plays, none for nobody', show(songBars.map((bar) => bar.share)) === show([100, 50, 0]) && songBars[0].parts === 1 && songBars[2].label === 'No plays', show(songBars))
  check('the song screen fits a phone screen', await fitsScreen())
  await page.sleep(300)
  await page.shot('stats-3-song-phone')
  await page.click(title)
  check('the link above the song goes back to its release', (await page.waitText('All stats')) && (await page.path()) === `/admin/stats/${id}`, await page.path())
  await page.click('All stats')
  check('and from there back to all stats', (await page.waitText('How your friends listen')) && (await page.path()) === '/admin/stats', await page.path())

  // --- Addresses that lead nowhere -------------------------------------------------------------------------
  await page.goto(`/admin/stats/${randomUUID()}`)
  check('a release that does not exist says so', await page.waitText('No such release'), await page.text())
  await page.goto(`/admin/stats/${id}/${randomUUID()}`)
  check('and so does a song that is not on the release', await page.waitText('No such song'), await page.text())

  // --- A laptop-sized screen -----------------------------------------------------------------------------------
  await page.setSize(1280, 800, false)
  await page.goto(`/admin/stats/${id}`)
  await page.need('All stats')
  await page.waitFor(async () => (await texts('[data-track-stats]')).length === 3)
  check('the release screen fits a laptop screen, with the menu on the left', (await fitsScreen()) && (await page.js(`document.querySelector('aside nav a[href$="/admin/stats"]')?.getClientRects().length > 0`)), await page.text())
  check('on a laptop the four numbers stand in one row', await page.js(`new Set([...document.querySelectorAll('[data-tile]')].map((item) => Math.round(item.getBoundingClientRect().top))).size === 1`))
  await page.sleep(300)
  await page.shot('stats-4-release-laptop')

  // --- A friend who is removed from the release is no longer counted as missing -----------------------------
  const dropped = await api.rpc('set_audience', { p_release_id: id, p_mode: 'selected', p_user_ids: [keen.id, casual.id] })
  if (dropped.error) throw new Error(`Could not change who gets the release: ${dropped.error.message}`)
  await page.reload()
  await page.need('All stats')
  check('when a friend no longer gets the release, the listeners are counted out of those who do', await page.waitFor(async () => (await tile('Listeners')) === 'Listeners 2 of 2'), await tile('Listeners'))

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
