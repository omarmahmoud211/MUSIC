// Screen check for step 2.5: release completion and the shuffle lock. Three
// throwaway friends get a throwaway EP of three short songs. The first hears
// two of them (reported straight to the server, the way the app reports),
// then plays the third in the browser: the check watches the shuffle button
// go from a padlock with "2 of 3 heard" to plain Shuffle the moment the song
// has been heard, and reads the completion the server wrote. The second
// friend hears the songs out of order; the third hears nothing. The admin
// then reads who finished on the Stats screen and changes the lock on the
// release's Tracks step, and the check asks the server what that means for
// each friend.
//
// The release goes out to the throwaway friends only, so no real friend ever
// sees it. Everything is deleted at the end, and the Rules screen's shuffle
// lock is put back the way it was.
//
// Run it with the other screen checks:   npm run screens:check
// or alone:   node --env-file=.env.local supabase/checks/shufflelock_screens.mjs [address of the app]

import { randomUUID } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { hexToRgb } from '../../src/lib/color.ts'
import { logIn, makeAccount, removeCheckReleases, reporter } from './lib/api.mjs'
import { openBrowser } from './lib/browser.mjs'
import { writePng } from './lib/png.mjs'
import { TEST_SONG_SECONDS, testSong } from './lib/songs.mjs'
import { CHECK_LABEL, removeCheckData } from './lib/sql.mjs'

const baseUrl = process.argv[2] ?? 'http://localhost:5173'
const title = `${CHECK_LABEL}: shuffle lock test`
const { check, finish } = reporter()
const show = (value) => JSON.stringify(value)

try {
  await fetch(baseUrl)
} catch {
  console.error(`Nothing answers at ${baseUrl}. Start the app first:  npm run dev`)
  process.exit(1)
}

const folder = mkdtempSync(join(tmpdir(), 'music-shufflelock-'))
const coverFile = join(folder, 'cover.png')
writePng(coverFile, 600, 600, (x, y) => hexToRgb(x > y ? '#1d3557' : '#e9c46a'))
const PALETTE = ['#1d3557', '#e9c46a', '#f1faee', '#a8dadc', '#e63946']

const SONG_MS = Math.round(TEST_SONG_SECONDS * 1000)
const SONGS = ['First', 'Second', 'Third'].map((name) => ({ title: name, id: randomUUID(), versionId: randomUUID() }))
const WHOLE = new Array(100).fill(1)
const NONE = new Array(100).fill(0)

const NOW = '[role="dialog"][aria-label="Now playing"]'
const MINI = '[data-mini-player]'
const ROWS = 'section[aria-labelledby="tracks-heading"] ol > li'
const LOCKED = 'main [data-shuffle="locked"]'
const OPEN = 'main [data-shuffle="open"]'

const mine = { usernames: [] }
let page
let api
// What the Rules screen's shuffle lock said before this check, when it had to be changed.
let rulesBefore = null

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
  const [keen, late, fresh] = await Promise.all(people.map(async (person) => ({ ...person, ...(await logIn(person.username, person.password)) })))
  await removeCheckReleases(api)
  const bucket = api.storage.from('media')

  // The check needs the Rules screen to say "locked", as it does from the start.
  const rules = await api.from('settings').select('default_shuffle_lock').eq('id', 1).single()
  if (rules.error) throw new Error(`Could not read the rules: ${rules.error.message}`)
  if (!rules.data.default_shuffle_lock) {
    rulesBefore = false
    const set = await api.from('settings').update({ default_shuffle_lock: true }).eq('id', 1)
    if (set.error) throw new Error(`Could not set the rules: ${set.error.message}`)
  }

  // --- An EP that is out, for the three throwaway friends only -----------------------------
  const made = await api.from('releases').insert({ title, type: 'ep' }).select().single()
  if (made.error) throw new Error(`Could not start a release: ${made.error.message}`)
  const id = made.data.id
  const cover = new Blob([readFileSync(coverFile)], { type: 'image/png' })
  const setUp = [
    await api.from('releases').update({ audience_mode: 'selected' }).eq('id', id),
    await api.from('release_audience').insert([keen, late, fresh].map((person) => ({ release_id: id, user_id: person.id }))),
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

  // --- Helpers --------------------------------------------------------------------------------
  // One whole listen of a song, reported the way the app does: once as it
  // starts, once as it ends.
  const hear = async (person, song) => {
    const session = randomUUID()
    for (const ending of [false, true]) {
      const { error } = await person.client.rpc('report_listen', {
        p_session_id: session,
        p_song_id: song.id,
        p_version_id: song.versionId,
        p_release_id: id,
        p_heard_ms: ending ? SONG_MS : 0,
        p_buckets: ending ? WHOLE : NONE,
        p_exit_ms: ending ? SONG_MS : 0,
        p_end_reason: ending ? 'finished' : null,
      })
      if (error) throw new Error(`Could not report a listen: ${error.message}`)
    }
  }
  // What the server says of a person and this release, in a few words.
  const progressOf = async (person) => {
    const { data, error } = await person.client.rpc('release_progress', { p_release_id: id })
    if (error) return `refused ${error.code}`
    const row = Array.isArray(data) ? data[0] : data
    return `${row.heard} of ${row.tracks}, ${row.lock_on ? (row.shuffle_locked ? 'locked' : 'open') : 'no lock'}${row.strict ? ', in order' : ''}${row.listener_number ? `, listener ${row.listener_number}` : ''}`
  }
  const completions = async (client = api) => {
    const { data, error } = await client.from('release_completions').select('user_id, listener_number, in_order').eq('release_id', id).order('listener_number')
    if (error) return `refused ${error.code}`
    const names = new Map([[keen.id, 'keen'], [late.id, 'late'], [fresh.id, 'fresh']])
    return data.map((row) => `${names.get(row.user_id) ?? 'someone'} is ${row.listener_number}${row.in_order ? ' in order' : ''}`).join(', ')
  }
  const release = async () => {
    const { data, error } = await api.from('releases').select('shuffle_lock, shuffle_lock_mode').eq('id', id).single()
    if (error) throw new Error(`Could not read the release: ${error.message}`)
    return `${data.shuffle_lock} ${data.shuffle_lock_mode}`
  }

  page = await openBrowser(baseUrl)
  const tidy = (text) => text.replace(/\s+/g, ' ').trim()
  const exists = (selector) => page.js(`Boolean(document.querySelector(${show(selector)}))`)
  const textOf = async (selector) => tidy(await page.js(`document.querySelector(${show(selector)})?.innerText ?? ''`))
  const attr = (selector, name) => page.js(`document.querySelector(${show(selector)})?.getAttribute(${show(name)}) ?? null`)
  const fitsScreen = () =>
    page.js(`document.documentElement.scrollWidth <= window.innerWidth + 1 &&
      [...document.querySelectorAll('main *')].every((item) => item.getClientRects().length === 0 || item.getBoundingClientRect().right <= window.innerWidth + 1)`)
  // How much of the line along the locked button is filled, in percent.
  const filled = () =>
    page.js(`(() => { const line = document.querySelector('[data-lock-share]'); if (!line) return null
      return Math.round((line.getBoundingClientRect().width / line.parentElement.getBoundingClientRect().width) * 100) })()`)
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
  const openRelease = async () => {
    await page.goto(`/release/${id}`)
    await page.need('3 tracks')
    if (!(await page.waitFor(async () => (await exists(LOCKED)) || ((await exists(OPEN)) && !(await page.js(`document.querySelector(${show(OPEN)}).disabled`)))))) {
      throw new Error(`The shuffle button never settled. The page shows: ${await page.text()}`)
    }
  }

  // --- Before anything is heard ----------------------------------------------------------------
  check('before anything is heard the server says: locked, 0 of 3', (await progressOf(keen)) === '0 of 3, locked', await progressOf(keen))
  await logInAs(keen)
  await openRelease()
  check('the shuffle button is a padlock that says 0 of 3 heard', (await textOf(LOCKED)) === '0 of 3 heard' && (await attr(LOCKED, 'aria-label')) === 'Shuffle is locked: 0 of 3 heard', `${await textOf(LOCKED)} / ${await attr(LOCKED, 'aria-label')}`)
  check('the line along its foot is empty', (await filled()) === 0, await filled())
  check('it says nothing more until it is pressed', !(await exists('[data-lock-hint]')))
  await page.clickSelector(LOCKED)
  check(
    'pressed, it says what opens it',
    (await page.waitFor(async () => (await textOf('[data-lock-hint]')) === 'Shuffle opens once you have heard every track in full: 3 tracks to go.')) && (await attr(LOCKED, 'aria-expanded')) === 'true',
    await textOf('[data-lock-hint]'),
  )
  check('and nothing starts playing', !(await exists(MINI)))
  check('the locked button fits a phone screen', await fitsScreen())

  // --- Two of three heard ------------------------------------------------------------------------
  await hear(keen, one)
  await hear(keen, two)
  check('with two tracks heard the server says 2 of 3, still locked, and has written no completion', (await progressOf(keen)) === '2 of 3, locked' && (await completions()) === '', `${await progressOf(keen)} / ${await completions()}`)
  await page.reload()
  await openRelease()
  check('the button now says 2 of 3 heard', (await textOf(LOCKED)) === '2 of 3 heard', await textOf(LOCKED))
  check('and its line is two thirds full', (await filled()) === 67, await filled())
  await page.shot('shufflelock-1-release-locked')

  // --- The player obeys --------------------------------------------------------------------------
  // The third song is put on. It is three seconds long, so it is paused at once.
  await page.clickSelector(`${ROWS}:nth-child(3) button`)
  if (!(await page.waitFor(() => exists(MINI)))) throw new Error(`The song did not start. The page shows: ${await page.text()}`)
  await page.clickSelector(`${MINI} button[aria-label="Pause"]`)
  await page.waitFor(() => exists(`${MINI} button[aria-label="Play"]`))
  await page.clickSelector(`${MINI} button[aria-label="Open the player"]`)
  await page.waitFor(() => exists(NOW))
  check(
    'in Now Playing the shuffle button is a padlock too',
    (await page.waitFor(() => exists(`${NOW} [data-shuffle="locked"]`))) && (await attr(`${NOW} [data-shuffle="locked"]`, 'aria-label')) === 'Shuffle is locked: 2 of 3 heard' && !(await exists(`${NOW} [data-shuffle="open"]`)),
    await attr(`${NOW} [data-shuffle="locked"]`, 'aria-label'),
  )
  await page.clickSelector(`${NOW} [data-shuffle="locked"]`)
  check(
    'pressed, it says how far the listener is and what is left',
    await page.waitFor(async () => (await textOf(`${NOW} [data-lock-hint]`)) === '2 of 3 heard. Shuffle opens once you have heard every track in full: 1 track to go.'),
    await textOf(`${NOW} [data-lock-hint]`),
  )
  await page.sleep(500)
  await page.shot('shufflelock-2-now-playing-locked')

  // --- The last track is heard ---------------------------------------------------------------------
  await page.clickSelector(`${NOW} button[aria-label="Play"]`)
  check('the moment the last track has been heard, the padlock in Now Playing turns into the shuffle button', await page.waitFor(() => exists(`${NOW} [data-shuffle="open"]`), { timeout: 30000 }))
  check('it is off, and nothing more is said about a lock', (await attr(`${NOW} [data-shuffle="open"]`, 'aria-pressed')) === 'false' && !(await exists(`${NOW} [data-lock-hint]`)))
  check('the server wrote the completion: the first listener, in order', (await page.waitFor(async () => (await completions()) === 'keen is 1 in order')) && (await progressOf(keen)) === '3 of 3, open, listener 1', `${await completions()} / ${await progressOf(keen)}`)
  await page.clickSelector(`${NOW} [data-shuffle="open"]`)
  check('shuffle can be switched on now', await page.waitFor(async () => (await attr(`${NOW} [data-shuffle="open"]`, 'aria-pressed')) === 'true'))
  await page.clickSelector(`${NOW} [data-shuffle="open"]`)
  await page.clickSelector(`${NOW} button[aria-label="Close the player"]`).catch(() => page.js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))`))
  await page.waitFor(async () => !(await exists(NOW)))
  check(
    'on the release page the padlock is gone: the button says Shuffle, with a line that it has opened',
    (await page.waitFor(() => exists(OPEN))) && !(await exists(LOCKED)) && (await textOf(OPEN)) === 'Shuffle' && (await textOf('main [data-lock-hint]')) === 'You have heard every track. Shuffle is open.',
    `${await textOf(OPEN)} / ${await textOf('main [data-lock-hint]')}`,
  )
  await page.shot('shufflelock-3-release-open')
  await page.reload()
  await openRelease()
  check('opened again later, it is plain Shuffle with no more words', (await exists(OPEN)) && !(await exists(LOCKED)) && !(await exists('main [data-lock-hint]')))

  // --- The other two friends --------------------------------------------------------------------------
  await hear(late, three)
  await hear(late, two)
  await hear(late, one)
  check('a second friend who hears the tracks out of order is listener 2, not in order', (await completions()) === 'keen is 1 in order, late is 2' && (await progressOf(late)) === '3 of 3, open, listener 2', `${await completions()} / ${await progressOf(late)}`)
  check('friends can read each other\'s completions of a release they share', (await completions(fresh.client)) === 'keen is 1 in order, late is 2', await completions(fresh.client))
  const forged = await fresh.client.from('release_completions').insert({ user_id: fresh.id, release_id: id, listener_number: 3 })
  const bumped = await late.client.from('release_completions').update({ listener_number: 1 }).eq('user_id', late.id).select()
  check('nobody can write a completion by hand or change their number', forged.error?.code === '42501' && bumped.error?.code === '42501' && (await completions()) === 'keen is 1 in order, late is 2', show([forged.error?.code, bumped.error?.code]))
  check('the friend who has heard nothing is still locked', (await progressOf(fresh)) === '0 of 3, locked', await progressOf(fresh))

  // --- The admin ---------------------------------------------------------------------------------------
  await logOut()
  await page.setSize(1280, 800, false)
  await logInAs(admin)
  await page.goto(`/release/${id}`)
  await page.need('3 tracks')
  check('the admin is never locked: plain Shuffle, without having heard a thing', (await page.waitFor(async () => (await exists(OPEN)) && !(await page.js(`document.querySelector(${show(OPEN)}).disabled`)))) && !(await exists(LOCKED)) && (await progressOf(adminLogin)) === '0 of 3, open', await progressOf(adminLogin))

  await page.goto(`/admin/stats/${id}`)
  await page.need('Friends')
  check('the Stats screen says how many friends have heard the whole release', await page.waitFor(async () => (await textOf('[data-completions]')) === '2 of 3 friends have heard the whole release.'), await textOf('[data-completions]'))
  const friendLine = (person) => textOf(`[data-friend-stats="${person.username}"]`)
  check('the first to finish is Listener #1, in order', (await friendLine(keen)).includes('Listener #1') && /Heard the whole release .+, in order\./.test(await friendLine(keen)), await friendLine(keen))
  check('the second is Listener #2, without "in order"', (await friendLine(late)).includes('Listener #2') && /Heard the whole release [^,]+\.$/.test(await friendLine(late)), await friendLine(late))
  check('the friend who has not finished has no number', !(await friendLine(fresh)).includes('Listener') && !(await friendLine(fresh)).includes('whole release'), await friendLine(fresh))
  await page.shot('shufflelock-4-stats')

  // --- The lock of one release ---------------------------------------------------------------------------
  await page.goto(`/admin/releases/${id}/tracks`)
  await page.waitFor(() => exists('[data-shuffle-lock]'))
  const picked = (name) => page.js(`document.querySelector('[data-shuffle-lock] input[value=${show(name)}]')?.checked ?? null`)
  const pick = (name) => page.clickSelector(`[data-shuffle-lock] input[value=${show(name)}]`)
  check(
    'the Tracks step of an EP has the shuffle lock: it follows the Rules screen, which says locked',
    (await picked('rules')) === true && (await page.waitText('Right now the Rules screen says: locked.')) && (await picked('all_tracks')) === true && (await release()) === 'null all_tracks',
    await release(),
  )
  await page.js(`document.querySelector('[data-shuffle-lock]').scrollIntoView({ block: 'start' })`)
  await page.sleep(300)
  await page.shot('shufflelock-5-wizard')
  await pick('off')
  check('"Not locked" is saved at once, and the question of what opens it goes away', (await page.waitFor(async () => (await release()) === 'false all_tracks')) && (await page.waitFor(async () => !(await exists('[data-shuffle-mode]')))), await release())
  check('the friend who has heard nothing can shuffle now', (await progressOf(fresh)) === '0 of 3, no lock', await progressOf(fresh))
  await pick('on')
  await page.waitFor(() => exists('[data-shuffle-mode]'))
  await pick('in_order')
  check('"Locked" and "in order" are saved', await page.waitFor(async () => (await release()) === 'true in_order'), await release())
  check('in order, the friend who has heard nothing is locked again', (await progressOf(fresh)) === '0 of 3, locked, in order', await progressOf(fresh))
  check('so is the one who heard the tracks the wrong way round: one track counts', (await progressOf(late)) === '1 of 3, locked, in order, listener 2', await progressOf(late))
  check('the one who heard them in order stays open', (await progressOf(keen)) === '3 of 3, open, in order, listener 1', await progressOf(keen))
  await page.reload()
  await page.waitFor(() => exists('[data-shuffle-lock]'))
  check('the choice is still there after a reload', (await page.waitFor(async () => (await picked('on')) === true)) && (await picked('in_order')) === true)
  await pick('all_tracks')
  await pick('rules')
  check('back to following the Rules screen, any order', await page.waitFor(async () => (await release()) === 'null all_tracks'), await release())
  check('and the friend who finished out of order has shuffle again', (await progressOf(late)) === '3 of 3, open, listener 2', await progressOf(late))
  check('the Tracks step still fits the screen', await fitsScreen())

  check('no errors in the browser console', page.errors.length === 0, page.errors.join(' | '))
} catch (error) {
  check('the check ran to the end', false, error instanceof Error ? error.message : String(error))
} finally {
  try {
    if (api && rulesBefore !== null) {
      const { error } = await api.from('settings').update({ default_shuffle_lock: rulesBefore }).eq('id', 1)
      check('the Rules screen\'s shuffle lock is put back', !error, error?.message)
    }
  } catch (error) {
    check('the Rules screen\'s shuffle lock is put back', false, String(error))
  }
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
