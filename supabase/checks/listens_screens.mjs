// Screen check for step 2.1: counting listens. A friend plays a real release
// in a hidden browser, and the check reads what the server noted about each
// listen: that it knows a song the moment it sounds, that a pause reports
// what was heard, that a jump in the song is not counted as heard, that a
// song ends as finished, skipped or closed, what counts as a play and as a
// full listen, and that the totals per song follow.
//
// The listens are read the way the friend's own app would read them, so this
// also shows that a friend can read their own listens.
//
// It uses throwaway accounts and a throwaway release on the real project. The
// release goes out to the throwaway friend only, so no real friend ever sees
// it. Everything is deleted at the end.
//
// Run it with the other screen checks:   npm run screens:check
// or alone:   node --env-file=.env.local supabase/checks/listens_screens.mjs [address of the app]

import { randomUUID } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { hexToRgb } from '../../src/lib/color.ts'
import { logIn, makeAccount, removeCheckReleases, reporter } from './lib/api.mjs'
import { openBrowser } from './lib/browser.mjs'
import { writePng } from './lib/png.mjs'
import { longSong, TEST_SONG_SECONDS } from './lib/songs.mjs'
import { CHECK_LABEL, removeCheckData } from './lib/sql.mjs'

const baseUrl = process.argv[2] ?? 'http://localhost:5173'
const title = `${CHECK_LABEL}: listens test`
const { check, finish } = reporter()
const show = (value) => JSON.stringify(value)

try {
  await fetch(baseUrl)
} catch {
  console.error(`Nothing answers at ${baseUrl}. Start the app first:  npm run dev`)
  process.exit(1)
}

const folder = mkdtempSync(join(tmpdir(), 'music-listens-'))
const coverFile = join(folder, 'cover.png')
writePng(coverFile, 600, 600, (x, y) => hexToRgb(y < 300 ? '#16324f' : x < 300 ? '#f2c14e' : '#f7f4ea'))
const PALETTE = ['#16324f', '#f2c14e', '#f7f4ea', '#2a628f', '#13293d']

// All three songs are shorter than the 30 seconds of the play rule, so a play
// is (nearly) the whole song. The first is long enough to pause and jump in.
const SONGS = [
  { title: 'Opening', times: 6 },
  { title: 'Middle', times: 2 },
  { title: 'Closing', times: 4 },
].map((song) => ({ ...song, bytes: longSong(song.times), ms: Math.round(TEST_SONG_SECONDS * song.times * 1000) }))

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
  for (const song of SONGS) {
    song.id = randomUUID()
    song.versionId = randomUUID()
    const place = `songs/${song.id}/${song.versionId}`
    setUp.push(
      await bucket.upload(`${place}/audio.mp3`, new Blob([song.bytes], { type: 'audio/mpeg' }), { contentType: 'audio/mpeg', cacheControl: '31536000' }),
      await bucket.upload(`${place}/analysis.json`, new Blob(['{}'], { type: 'application/json' }), { contentType: 'application/json', cacheControl: '31536000' }),
      await api.rpc('add_track', { p_release_id: id, p_song_id: song.id, p_version_id: song.versionId, p_title: song.title, p_duration_ms: song.ms }),
    )
  }
  setUp.push(await api.rpc('publish_release', { p_release_id: id }))
  const problem = setUp.find((answer) => answer.error)?.error
  if (problem) throw new Error(`Could not make the release: ${problem.message}`)
  const [opening, middle, closing] = SONGS

  // --- Helpers ---------------------------------------------------------------------------
  // The friend's listens of one song, oldest first, read as the friend.
  const listensOf = async (song) => {
    const { data, error } = await friendLogin.client.from('listen_sessions').select('*').eq('song_id', song.id).order('started_at')
    if (error) throw new Error(`Could not read the listens: ${error.message}`)
    return data
  }
  const lastOf = async (song) => (await listensOf(song)).at(-1) ?? null
  // Waits until the newest listen of a song is as asked; answers with it either way.
  const until = async (song, wanted, timeout = 12000) => {
    await page.waitFor(async () => {
      const listen = await lastOf(song)
      return Boolean(listen && wanted(listen))
    }, { timeout })
    return lastOf(song)
  }
  const totals = async () => {
    const { data, error } = await friendLogin.client.from('song_totals').select('*')
    if (error) throw new Error(`Could not read the totals: ${error.message}`)
    return data.map((row) => `${SONGS.find((song) => song.id === row.song_id)?.title}: ${row.plays} / ${row.full_listens} / ${row.first_full_at !== null}`).sort().join(', ')
  }
  // The parts of the song that were heard, as hundredths from..to.
  const heardParts = (listen, from, to) => listen.buckets.slice(from, to).filter((part) => part > 0).length
  const brief = (listen) => (listen ? show({ ...listen, buckets: listen.buckets.join('') }) : 'no listen')

  page = await openBrowser(baseUrl)
  const exists = (selector) => page.js(`Boolean(document.querySelector(${show(selector)}))`)
  const textOf = (selector) => page.js(`document.querySelector(${show(selector)})?.innerText ?? ''`)
  const attr = (selector, name) => page.js(`document.querySelector(${show(selector)})?.getAttribute(${show(name)}) ?? null`)
  const second = async () => Number(await attr(SEEK, 'aria-valuenow'))
  const nowTitle = () => textOf(`${NOW} h1`)
  const playLabel = (where) => page.js(`document.querySelector(${show(where)})?.querySelector('button[aria-label="Play"], button[aria-label="Pause"]')?.getAttribute('aria-label') ?? ''`)
  const press = (where, label) => page.clickSelector(`${where} button[aria-label=${show(label)}]`)
  const sounding = (where = MINI) => page.waitFor(async () => (await playLabel(where)) === 'Pause' && (await page.js('navigator.mediaSession.playbackState')) === 'playing')

  await page.goto('/login')
  await page.need('No account yet?')
  await page.type('input[name="username"]', friend.username)
  await page.type('input[name="password"]', friend.password)
  await page.click('Log in')
  if (!(await page.atHomeAs(friend.username))) throw new Error(`Could not log in. The page shows: ${await page.text()}`)
  await page.need(title)
  await page.waitFor(() => page.js(`[...document.querySelectorAll('button')].some((button) => button.innerText.trim() === 'Play' && !button.disabled)`))
  check('before anything is played there are no listens', (await listensOf(opening)).length === 0 && (await totals()) === '')

  // --- The moment a song sounds -------------------------------------------------------------
  await page.click('Play')
  if (!(await sounding())) throw new Error(`The song did not start. The page shows: ${await page.text()}`)
  let listen = await until(opening, () => true)
  check(
    'the moment a song sounds the server knows of the listen: whose, which song, which mix, from which release',
    listen !== null && listen.user_id === friendLogin.id && listen.version_id === opening.versionId && listen.release_id === id && listen.end_reason === null && !listen.is_play && !listen.is_full && listen.buckets.length === 100,
    brief(listen),
  )
  const firstId = listen?.id

  // --- A pause ------------------------------------------------------------------------------
  await press(MINI, 'Open the player')
  await page.waitFor(() => exists(NOW))
  await page.waitFor(async () => (await second()) >= 3)
  await press(NOW, 'Pause')
  await page.waitFor(async () => (await playLabel(NOW)) === 'Play')
  const pausedAt = (await second()) * 1000
  listen = await until(opening, (row) => row.heard_ms >= 2000)
  check('a pause reports what was heard so far', listen.heard_ms >= 2000 && listen.heard_ms <= pausedAt + 1200 && listen.heard_ms >= pausedAt - 1500, `${brief(listen)} paused at ${pausedAt}`)
  check('and where the song stands', Math.abs(listen.exit_ms - pausedAt) <= 1200 && listen.end_reason === null && listen.id === firstId, `${listen.exit_ms} / ${pausedAt}`)
  const heardAtPause = listen.heard_ms

  // --- A jump is not heard time ----------------------------------------------------------------
  await page.clickSelector(SEEK)
  await page.waitFor(async () => Math.abs((await second()) * 1000 - opening.ms / 2) <= 1500)
  await press(NOW, 'Play')
  await sounding(NOW)
  await page.sleep(2400)
  await press(NOW, 'Next song')
  await page.waitFor(async () => (await nowTitle()) === 'Middle')
  listen = await until(opening, (row) => row.end_reason !== null)
  check('moving on to the next song closes the listen as skipped', listen.end_reason === 'skipped' && listen.id === firstId, brief(listen))
  check(
    'a jump in the song is not counted as heard: only what played before and after it',
    listen.heard_ms >= heardAtPause + 1200 && listen.heard_ms <= heardAtPause + 4200 && listen.exit_ms >= opening.ms / 2 && listen.heard_ms < listen.exit_ms - 3000,
    brief(listen),
  )
  check(
    'the parts of the song say the same: heard at the start and from the middle on, not in between',
    heardParts(listen, 0, 12) >= 8 && heardParts(listen, 30, 46) === 0 && heardParts(listen, 50, 62) >= 6 && heardParts(listen, 75, 100) === 0,
    brief(listen),
  )
  check('a third of a song is not a play', !listen.is_play && !listen.is_full && (await totals()) === '', `${brief(listen)} ${await totals()}`)

  // --- A song played to its end ---------------------------------------------------------------
  await page.waitFor(async () => (await nowTitle()) === 'Closing' && (await playLabel(NOW)) === 'Pause', { timeout: 20000 })
  listen = await until(middle, (row) => row.end_reason !== null)
  check('a song that plays to its end is finished, and stands at its end', listen.end_reason === 'finished' && listen.exit_ms === middle.ms, brief(listen))
  check('nearly all of it was heard, never more than there is', listen.heard_ms >= middle.ms * 0.8 && listen.heard_ms <= middle.ms * 1.05 && heardParts(listen, 0, 100) >= 80, brief(listen))
  check('it counts as a play and as a full listen', listen.is_play && listen.is_full, brief(listen))
  check('the totals of that song say one play, one full listen', (await totals()) === 'Middle: 1 / 1 / true', await totals())

  // --- The page goes away -----------------------------------------------------------------------
  await until(closing, () => true)
  // Long enough for a second and a half of sound, also when the song takes
  // a moment to start over a slow connection.
  await page.sleep(3500)
  await page.reload()
  listen = await until(closing, (row) => row.end_reason !== null)
  check('closing the page still gets the listen through, as closed', listen.end_reason === 'closed' && listen.heard_ms >= 1500 && listen.heard_ms <= closing.ms, brief(listen))
  if (!(await page.atHomeAs(friend.username))) throw new Error(`The app did not come back. The page shows: ${await page.text()}`)

  // --- The same song again ------------------------------------------------------------------------
  await page.need(title)
  await page.click('Open')
  await page.need('3 tracks')
  await page.clickSelector(`${ROWS}:nth-child(2) button`)
  await sounding()
  await page.waitFor(async () => (await listensOf(middle)).length === 2 && (await lastOf(middle)).end_reason === 'finished', { timeout: 20000 })
  const again = await listensOf(middle)
  check('playing a song again is a new listen', again.length === 2 && again[0].id !== again[1].id && again[1].end_reason === 'finished' && again[1].is_full, show(again.map(brief)))
  check('and the totals count it: two plays, two full listens', (await totals()) === 'Middle: 2 / 2 / true', await totals())

  // --- Logging out ---------------------------------------------------------------------------------
  await page.waitFor(async () => (await listensOf(closing)).length === 2)
  await page.sleep(1500)
  await page.openAccount()
  await page.click('Log out')
  await page.need('No account yet?')
  await page.waitFor(async () => (await lastOf(closing)).end_reason !== null)
  const left = await listensOf(closing)
  check('logging out closes the listen that was going on', left.length === 2 && left[1].end_reason === 'closed' && left[1].heard_ms >= 800, show(left.map(brief)))
  check('in all: one listen of the first song, two of each of the others', (await listensOf(opening)).length === 1 && (await listensOf(middle)).length === 2 && left.length === 2)

  // --- What the admin sees, and what a friend cannot do ------------------------------------------
  const seen = await api.from('listen_sessions').select('id').eq('release_id', id)
  check('the admin reads the friend’s listens', !seen.error && seen.data.length === 5, show(seen.error ?? seen.data.length))
  const forged = await friendLogin.client.from('listen_sessions').update({ is_full: true }).eq('id', firstId).select()
  check('a friend cannot change a listen by hand', Boolean(forged.error) || forged.data.length === 0, show(forged.error ?? forged.data))
  const ahead = await friendLogin.client.rpc('report_listen', {
    p_session_id: randomUUID(),
    p_song_id: opening.id,
    p_version_id: opening.versionId,
    p_release_id: id,
    p_heard_ms: opening.ms,
    p_buckets: new Array(100).fill(1),
    p_exit_ms: opening.ms,
    p_end_reason: 'finished',
  })
  check('nor claim a whole song in one go: the server holds it against its own clock', ahead.error?.code === '22023' && (await listensOf(opening)).length === 1, show(ahead.error ?? ahead.data))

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
