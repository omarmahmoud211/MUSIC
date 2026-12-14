// Screen check for step 3.5: new mixes of a song, and deluxe tracks. A
// throwaway admin has a throwaway EP of two songs that is out for two
// throwaway friends. On the Tracks step he adds deluxe songs (right away and
// at a set time), moves a drop on a song's page, uploads new mixes of a song,
// names one, changes which one friends hear, deletes one, and turns on
// "Older mixes". A friend then opens the release: the Deluxe line, the NEW
// tags, the track that is not out yet, the list of mixes and an older mix
// playing. The check also asks the server what each friend may see and how
// far along they are.
//
// The release goes out to the throwaway friends only, so no real friend ever
// sees it. Everything is deleted at the end.
//
// Run it with the other screen checks:   npm run screens:check
// or alone:   node --env-file=.env.local supabase/checks/versions_screens.mjs [address of the app]

import { randomUUID } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { hexToRgb } from '../../src/lib/color.ts'
import { cairoFields, cairoInstant } from '../../src/lib/schedule.ts'
import { logIn, makeAccount, removeCheckReleases, reporter } from './lib/api.mjs'
import { openBrowser } from './lib/browser.mjs'
import { writePng } from './lib/png.mjs'
import { longSong, TEST_SONG_SECONDS, testSong } from './lib/songs.mjs'
import { CHECK_LABEL, removeCheckData } from './lib/sql.mjs'

const baseUrl = process.argv[2] ?? 'http://localhost:5173'
const title = `${CHECK_LABEL}: mixes and deluxe test`
const { check, finish } = reporter()
const show = (value) => JSON.stringify(value)

try {
  await fetch(baseUrl)
} catch {
  console.error(`Nothing answers at ${baseUrl}. Start the app first:  npm run dev`)
  process.exit(1)
}

const folder = mkdtempSync(join(tmpdir(), 'music-versions-'))
const file = (name, bytes) => {
  const path = join(folder, name)
  writeFileSync(path, bytes)
  return path
}
const coverFile = join(folder, 'cover.png')
writePng(coverFile, 600, 600, (x, y) => hexToRgb(x + y > 600 ? '#264653' : '#e76f51'))
const PALETTE = ['#264653', '#e76f51', '#f4f1de', '#2a9d8f', '#e9c46a']
const files = {
  bonus: file('03 - Bonus.mp3', testSong()),
  later: file('04 - Later.mp3', testSong()),
  soon: file('05 - Soon.mp3', testSong()),
  // Twice as long as the first mix, so the two can be told apart by ear and by eye.
  longMix: file('one-new-mix.mp3', longSong(2)),
  shortMix: file('one-third-mix.mp3', testSong()),
}

const SONG_MS = Math.round(TEST_SONG_SECONDS * 1000)
const SONGS = ['One', 'Two'].map((name) => ({ title: name, id: randomUUID(), versionId: randomUUID() }))
const LYRICS = [
  { t: 0.4, text: 'First words' },
  { t: 1.6, text: 'Second words', effect: 'glow' },
]
const WHOLE = new Array(100).fill(1)
const NONE = new Array(100).fill(0)
const DAY = 86_400_000

const NOW = '[role="dialog"][aria-label="Now playing"]'
const SEEK = `${NOW} [role="slider"]`
const MINI = '[data-mini-player]'
const ROW = 'li[data-edition]'
const MIX = '[data-mixes] li[data-mix]'
const LIST = 'section[aria-labelledby="tracks-heading"]'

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
  const [keen, fresh] = await Promise.all(people.map(async (person) => ({ ...person, ...(await logIn(person.username, person.password)) })))
  await removeCheckReleases(api)
  const bucket = api.storage.from('media')

  // --- An EP of two songs that is out, for the two throwaway friends only ------------------
  const made = await api.from('releases').insert({ title, type: 'ep', shuffle_lock: true }).select().single()
  if (made.error) throw new Error(`Could not start a release: ${made.error.message}`)
  const id = made.data.id
  const cover = new Blob([readFileSync(coverFile)], { type: 'image/png' })
  const setUp = [
    await api.from('releases').update({ audience_mode: 'selected' }).eq('id', id),
    await api.from('release_audience').insert([keen, fresh].map((person) => ({ release_id: id, user_id: person.id }))),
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
  const [one, two] = SONGS
  setUp.push(
    await api.from('song_versions').update({ lyrics: LYRICS, lyrics_plain: LYRICS.map((line) => line.text).join('\n') }).eq('id', one.versionId),
    await api.rpc('publish_release', { p_release_id: id }),
  )
  const problem = setUp.find((answer) => answer.error)?.error
  if (problem) throw new Error(`Could not make the release: ${problem.message}`)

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
    return `${row.heard} of ${row.tracks}, ${row.shuffle_locked ? 'locked' : 'open'}`
  }
  // The tracks of the release as the database has them, or as a friend is given them.
  const dbTracks = async (client = api) => {
    const { data, error } = await client.from('release_tracks').select('song_id, edition, available_at, position, song:songs!inner(title, current_version_id)').eq('release_id', id).order('position')
    if (error) throw new Error(`Could not read the tracks: ${error.message}`)
    return data
  }
  const trackOf = async (name) => (await dbTracks()).find((track) => track.song.title === name)
  const titlesFor = async (client) => (await dbTracks(client)).map((track) => track.song.title).join(', ')
  // The mixes of the first song, the oldest first.
  const dbMixes = async (client = api) => {
    const { data, error } = await client.from('song_versions').select('id, label, duration_ms, lyrics, lyrics_plain, created_at').eq('song_id', one.id).order('created_at')
    if (error) throw new Error(`Could not read the mixes: ${error.message}`)
    return data
  }
  const currentMix = async () => (await trackOf('One')).song.current_version_id
  const releaseRow = async () => {
    const { data, error } = await api.from('releases').select('type, show_versions').eq('id', id).single()
    if (error) throw new Error(`Could not read the release: ${error.message}`)
    return data
  }

  page = await openBrowser(baseUrl)
  const tidy = (text) => text.replace(/\s+/g, ' ').trim()
  const exists = (selector) => page.js(`Boolean(document.querySelector(${show(selector)}))`)
  const count = (selector) => page.js(`document.querySelectorAll(${show(selector)}).length`)
  const textOf = async (selector) => tidy(await page.js(`document.querySelector(${show(selector)})?.innerText ?? ''`))
  const textsOf = async (selector) => (await page.js(`[...document.querySelectorAll(${show(selector)})].map((item) => item.innerText)`)).map(tidy)
  const attr = (selector, name) => page.js(`document.querySelector(${show(selector)})?.getAttribute(${show(name)}) ?? null`)
  const value = (selector) => page.js(`document.querySelector(${show(selector)})?.value ?? null`)
  const isChecked = (selector) => page.js(`document.querySelector(${show(selector)})?.checked ?? null`)
  const press = (selector) => page.js(`document.querySelector(${show(selector)}).click()`)
  // Presses the button with these words inside one part of the page.
  const pressIn = (selector, words) =>
    page.js(`(() => { const button = [...document.querySelectorAll(${show(`${selector} button`)})].find((item) => item.innerText.trim() === ${show(words)} && !item.disabled); button?.click(); return Boolean(button) })()`)
  const fitsScreen = () =>
    page.js(`document.documentElement.scrollWidth <= window.innerWidth + 1 &&
      [...document.querySelectorAll('#root *')].every((item) => item.closest('[aria-hidden="true"]') || item.closest('.sr-only') || item.getClientRects().length === 0 || item.getBoundingClientRect().right <= window.innerWidth + 1)`)
  // Puts a value into a date or time box the way a person's pick does.
  const setBox = (name, text) =>
    page.js(`(() => { const box = document.querySelector(${show(`input[name="${name}"]`)}); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(box, ${show(text)}); box.dispatchEvent(new Event('input', { bubbles: true })); box.dispatchEvent(new Event('change', { bubbles: true })) })()`)
  const setDrop = async (instant) => {
    const fields = cairoFields(instant)
    await setBox('deluxe-date', fields.date)
    await setBox('deluxe-time', fields.time)
    return cairoInstant(fields.date, fields.time)
  }
  const rowTitles = async () => (await page.js(`[...document.querySelectorAll(${show(`${ROW} input[name="title"]`)})].map((box) => box.value)`)).join(', ')
  const rowEditions = async () => (await page.js(`[...document.querySelectorAll(${show(ROW)})].map((row) => row.dataset.edition)`)).join(', ')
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
  const openTracks = async () => {
    await page.goto(`/admin/releases/${id}/tracks`)
    if (!(await page.waitFor(async () => (await count(ROW)) > 0 && (await exists('[data-older-mixes]')), { timeout: 25000 }))) throw new Error(`The Tracks step did not open. The page shows: ${await page.text()}`)
  }
  const openSong = async (songId) => {
    await page.goto(`/admin/releases/${id}/tracks/${songId}`)
    if (!(await page.waitFor(async () => (await count(MIX)) > 0, { timeout: 25000 }))) throw new Error(`The song page did not open. The page shows: ${await page.text()}`)
  }

  // --- Before anything is added: one friend has heard the whole release ---------------------
  await hear(keen, one)
  await hear(keen, two)
  check('a friend who heard both tracks has completed the release', (await progressOf(keen)) === '2 of 2, open', await progressOf(keen))
  check('one who heard nothing has shuffle locked', (await progressOf(fresh)) === '0 of 2, locked', await progressOf(fresh))

  // --- The Tracks step of a release that is out ---------------------------------------------
  await logInAs(admin)
  await openTracks()
  check('on a release that is out, the Tracks step says new songs become deluxe tracks', (await textOf('[data-deluxe-add]')).includes('Songs you add now become deluxe tracks') && (await page.has('Add deluxe songs')) && !(await page.has('Add songs')), await textOf('[data-deluxe-add]'))
  check('they come out right away unless a time is set', (await isChecked('input[name="deluxe-when"][value="now"]')) === true && !(await exists('input[name="deluxe-date"]')))
  check('the two tracks it came out with are not deluxe', (await rowEditions()) === 'standard, standard' && (await count(`${ROW} [data-deluxe-line]`)) === 0, await rowEditions())
  check('friends hear only the current mix until the admin says otherwise', (await isChecked('[data-older-mixes] input[value="off"]')) === true && (await releaseRow()).show_versions === false)

  // Out right away.
  const before = Date.now()
  await page.setFiles('input[name="songs"]', [files.bonus])
  check('a song added now becomes the third track, marked deluxe', await page.waitFor(async () => (await rowTitles()) === 'One, Two, Bonus' && (await rowEditions()) === 'standard, standard, deluxe', { timeout: 90000 }), `${await rowTitles()} / ${await rowEditions()}`)
  const bonus = await trackOf('Bonus')
  check('the database has it as a deluxe track that is out', bonus?.edition === 'deluxe' && bonus.available_at !== null && Date.parse(bonus.available_at) <= Date.now() + 2000 && Date.parse(bonus.available_at) >= before - 60000, show(bonus))
  check('its row says so', (await page.waitFor(async () => (await textOf(`${ROW}[data-edition="deluxe"] [data-deluxe-line]`)).startsWith('Deluxe Out since'))), await textOf(`${ROW}[data-edition="deluxe"] [data-deluxe-line]`))
  check('the count names the deluxe track', (await page.text()).includes('3 tracks (1 deluxe)'), tidy(await page.text()).slice(0, 300))
  check('the release keeps its type, and nothing suggests another', (await releaseRow()).type === 'ep' && !(await page.text()).includes('is usually'))
  check('the friends get it at once', (await titlesFor(keen.client)) === 'One, Two, Bonus', await titlesFor(keen.client))
  check('it does not count toward the release: the friend who finished stays finished', (await progressOf(keen)) === '2 of 2, open' && (await progressOf(fresh)) === '0 of 2, locked', `${await progressOf(keen)} / ${await progressOf(fresh)}`)

  // At a set time.
  await press('input[name="deluxe-when"][value="later"]')
  check('“Out at a set time” shows a day and a time on Cairo’s clock', (await page.waitFor(() => exists('input[name="deluxe-date"]'))) && (await exists('input[name="deluxe-time"]')) && (await textOf('[data-deluxe-add]')).includes('Time (Cairo)'))
  await setDrop(Date.now() - DAY)
  await page.setFiles('input[name="songs"]', [files.later])
  check('a time that has passed is refused, in words', await page.waitFor(async () => (await textOf('[data-deluxe-add] [role="alert"]')).includes('That time has passed')), await textOf('[data-deluxe-add] [role="alert"]'))
  await page.sleep(1200)
  check('and nothing is uploaded', (await rowTitles()) === 'One, Two, Bonus' && (await dbTracks()).length === 3, await rowTitles())
  const dropAt = await setDrop(Date.now() + 2 * DAY)
  check('a new pick takes the message away', await page.waitFor(async () => !(await exists('[data-deluxe-add] [role="alert"]'))))
  await page.setFiles('input[name="songs"]', [files.soon, files.later])
  check('two songs added for later join the list in the order of their names', await page.waitFor(async () => (await rowTitles()) === 'One, Two, Bonus, Later, Soon', { timeout: 120000 }), await rowTitles())
  const later = await trackOf('Later')
  const soon = await trackOf('Soon')
  check('the database has both as deluxe tracks with that drop time', [later, soon].every((track) => track?.edition === 'deluxe' && Date.parse(track.available_at) === dropAt), show([later, soon]))
  check('their rows say when they drop', (await textsOf(`${ROW} [data-deluxe-line]`)).filter((line) => line.startsWith('Deluxe Drops') && line.endsWith('(Cairo time)')).length === 2, show(await textsOf(`${ROW} [data-deluxe-line]`)))
  check('friends are not given them before their time', (await titlesFor(keen.client)) === 'One, Two, Bonus', await titlesFor(keen.client))
  check('the Tracks step fits a phone screen', await fitsScreen())
  await page.js(`document.querySelector('[data-deluxe-add]').scrollIntoView({ block: 'start' })`)
  await page.shot('versions-1-deluxe-add')

  // --- A deluxe track's own page -----------------------------------------------------------
  await openSong(soon.song_id)
  check('the page of a deluxe track that is not out says when it drops', (await attr('[data-song-deluxe]', 'data-song-deluxe')) === 'coming' && (await textOf('[data-drop-words]')).startsWith('Drops '), await textOf('[data-song-deluxe]'))
  check('its boxes hold that day and time', (await value('input[name="deluxe-date"]')) === cairoFields(dropAt).date && (await value('input[name="deluxe-time"]')) === cairoFields(dropAt).time, `${await value('input[name="deluxe-date"]')} ${await value('input[name="deluxe-time"]')}`)
  await page.click('Let it out right now')
  check('“Let it out right now” lets it out', await page.waitFor(async () => (await attr('[data-song-deluxe]', 'data-song-deluxe')) === 'out' && (await textOf('[data-drop-words]')).startsWith('Out since')), await textOf('[data-song-deluxe]'))
  check('and the friends get it', await page.waitFor(async () => (await titlesFor(keen.client)) === 'One, Two, Bonus, Soon'), await titlesFor(keen.client))
  check('a track that is out has no boxes to move it', !(await exists('input[name="deluxe-date"]')) && !(await page.has('Save the drop time')))

  await openSong(later.song_id)
  const movedTo = await setDrop(Date.now() + 5 * DAY)
  await page.click('Save the drop time')
  check('a drop that is still ahead can be moved', await page.waitFor(async () => Date.parse((await trackOf('Later')).available_at) === movedTo), show(await trackOf('Later')))
  check('the page says Saved and stays “coming”', (await page.waitText('Saved.')) && (await attr('[data-song-deluxe]', 'data-song-deluxe')) === 'coming')
  await setDrop(Date.now() - DAY)
  await page.click('Save the drop time')
  check('moving it into the past is refused', (await page.waitFor(async () => (await textOf('[data-song-deluxe] [role="alert"]')).includes('That time has passed'))) && Date.parse((await trackOf('Later')).available_at) === movedTo, await textOf('[data-song-deluxe]'))
  check('a track of the release as it came out has no deluxe card', (await openSong(one.id), !(await exists('[data-song-deluxe]'))))

  // --- The mixes of a song --------------------------------------------------------------------
  check('a song starts with one mix, the one friends hear', (await count(MIX)) === 1 && (await textOf(MIX)).startsWith('Mix 1 Friends hear this one'), await textOf(MIX))
  check('which cannot be deleted or swapped', (await count(`${MIX} button`)) === 0)
  await page.setFiles('input[name="mix"]', [files.longMix])
  check('a new mix is uploaded and the page says friends hear it now', await page.waitFor(() => exists('[data-mix-added]'), { timeout: 120000 }), await textOf('[data-mixes]'))
  let mixes = await dbMixes()
  const first = mixes[0]
  const second = mixes[1]
  check('the database has two mixes of the song, the new one current', mixes.length === 2 && first.id === one.versionId && (await currentMix()) === second?.id, show(mixes.map((mix) => mix.id)))
  check('the new mix has its own length', Math.abs((second?.duration_ms ?? 0) - 2 * SONG_MS) < 250, second?.duration_ms)
  check('and the lyrics of the mix before it, times and moments included', show(second?.lyrics) === show(LYRICS) && second?.lyrics_plain === first.lyrics_plain, show(second?.lyrics))
  check('the list shows the newest first, marked as the one friends hear', (await textsOf(`${MIX} > div:first-child`)).join(' | ') === 'Mix 2 Friends hear this one | Mix 1', (await textsOf(`${MIX} > div:first-child`)).join(' | '))
  check('the note points to the lyrics', (await textOf('[data-mix-added]')).includes('Move all lines') && (await page.has('Check the lyrics')))
  check('the page says friends hear only the current mix', (await textOf('[data-mixes]')).includes('Friends hear only the current mix'))
  check('a friend is given the current mix only', (await dbMixes(keen.client)).map((mix) => mix.id).join() === second.id, show((await dbMixes(keen.client)).map((mix) => mix.id)))
  check('the plays of the song stay: the friend who finished is still finished', (await progressOf(keen)) === '2 of 2, open', await progressOf(keen))

  // A name.
  await page.type(`[data-mix="${first.id}"] input[name="mix-name"]`, '  Demo  ')
  await page.js(`document.querySelector(${show(`[data-mix="${first.id}"] input[name="mix-name"]`)}).blur()`)
  check('a mix can be given a name, saved when the box is left', await page.waitFor(async () => (await dbMixes())[0].label === 'Demo'), show((await dbMixes())[0].label))
  check('the list calls it by that name', await page.waitFor(async () => (await textOf(`[data-mix="${first.id}"] > div:first-child`)) === 'Demo' && (await textOf(`[data-mix="${first.id}"]`)).includes('Name saved')), await textOf(`[data-mix="${first.id}"]`))

  // Which one friends hear.
  check('an older mix can be made the current one again', (await pressIn(`[data-mix="${first.id}"]`, 'Make this the current mix')) && (await page.waitFor(async () => (await currentMix()) === first.id)), await currentMix())
  check('the mark moves with it', await page.waitFor(async () => (await attr(`[data-mix="${first.id}"]`, 'data-current')) === 'yes' && (await attr(`[data-mix="${second.id}"]`, 'data-current')) === 'no'))
  check('and the note about the new mix is taken away', !(await exists('[data-mix-added]')))
  check('the friend is given that one now', (await dbMixes(keen.client)).map((mix) => mix.id).join() === first.id)

  // A third mix, then deleted.
  await page.setFiles('input[name="mix"]', [files.shortMix])
  check('a third mix becomes the current one in its turn', await page.waitFor(async () => (await count(MIX)) === 3 && (await dbMixes()).length === 3, { timeout: 120000 }), await textOf('[data-mixes]'))
  mixes = await dbMixes()
  const third = mixes[2]
  check('the list reads Mix 3, Mix 2, Demo', (await currentMix()) === third.id && (await textsOf(`${MIX} > div:first-child`)).join(' | ') === 'Mix 3 Friends hear this one | Mix 2 | Demo', (await textsOf(`${MIX} > div:first-child`)).join(' | '))
  check('the second mix is made the current one', (await pressIn(`[data-mix="${second.id}"]`, 'Make this the current mix')) && (await page.waitFor(async () => (await currentMix()) === second.id)) && (await page.waitFor(async () => (await attr(`[data-mix="${second.id}"]`, 'data-current')) === 'yes')))
  check('the current mix has no Delete button, the others do', (await count(`[data-mix="${second.id}"] button`)) === 0 && (await count(`[data-mix="${third.id}"] button`)) === 2)
  await pressIn(`[data-mix="${third.id}"]`, 'Delete this mix')
  check('deleting a mix asks first', (await page.waitText('for good?')) && (await dbMixes()).length === 3)
  await page.click('Yes, delete')
  check('then the mix is gone from the list and the database', await page.waitFor(async () => (await count(MIX)) === 2 && (await dbMixes()).length === 2, { timeout: 30000 }), await textOf('[data-mixes]'))
  const leftFiles = await bucket.list(`songs/${one.id}/${third.id}`)
  check('and so are its files', !leftFiles.error && leftFiles.data.length === 0, show(leftFiles.data?.map((item) => item.name)))
  check('the mix friends hear is untouched', (await currentMix()) === second.id && (await textsOf(`${MIX} > div:first-child`)).join(' | ') === 'Mix 2 Friends hear this one | Demo')
  check('the song page fits a phone screen', await fitsScreen())
  await page.js(`document.querySelector('[data-mixes]').scrollIntoView({ block: 'start' })`)
  await page.shot('versions-2-mixes-admin')

  // --- Older mixes for friends ----------------------------------------------------------------
  await openTracks()
  check('the Tracks step shows the song with its current mix’s length', (await rowTitles()) === 'One, Two, Bonus, Later, Soon' && (await page.text()).includes('5 tracks (3 deluxe)'), await rowTitles())
  await press('[data-older-mixes] input[value="on"]')
  check('“Older mixes too” is saved by itself', await page.waitFor(async () => (await releaseRow()).show_versions === true), show(await releaseRow()))
  check('and the row says Saved', await page.waitFor(async () => (await textOf('[data-older-mixes]')).includes('Saved')), await textOf('[data-older-mixes]'))
  check('a friend is now given both mixes', await page.waitFor(async () => (await dbMixes(keen.client)).length === 2), show((await dbMixes(keen.client)).length))
  check('no errors in the admin’s browser console', page.errors.length === 0, page.errors.join(' | '))

  // --- The friend ---------------------------------------------------------------------------------
  await logOut()
  await logInAs(keen)
  await page.goto(`/release/${id}`)
  await page.need('4 tracks')
  const STANDARD = `${LIST} ol:not([aria-label]) > li`
  const DELUXE = `${LIST} ol[aria-label="Deluxe tracks"] > li`
  const rowWords = async (selector) => (await page.js(`[...document.querySelectorAll(${show(`${selector} > button`)})].map((row) => row.innerText)`)).map(tidy)
  await page.waitFor(async () => (await count(`${LIST} [data-new]`)) > 0)
  check('the friend sees the release as it came out first', (await rowWords(STANDARD)).join(' | ') === '1 One 0:06 | 2 Two 0:03', (await rowWords(STANDARD)).join(' | '))
  check('then a Deluxe line', (await textOf(`${LIST} [data-deluxe-line]`)) === 'Deluxe')
  check('then the deluxe tracks that are out, numbered on, each with a NEW tag', (await rowWords(DELUXE)).join(' | ') === '3 Bonus NEW 0:03 | 4 Soon NEW 0:03', (await rowWords(DELUXE)).join(' | '))
  check('the track that is not out yet is nowhere', !(await page.text()).includes('Later'))
  check('the tracks of the release itself carry no NEW tag', (await count(`${STANDARD} [data-new]`)) === 0)
  check('shuffle stays open for the friend who had finished', (await exists('main [data-shuffle="open"]')) && !(await exists('main [data-shuffle="locked"]')))
  check('the song with two mixes says so, the others do not', (await textOf(`li[data-track="${one.id}"] [data-mixes-toggle]`)) === '2 mixes' && (await count(`${LIST} [data-mixes-toggle]`)) === 1 && (await attr(`${LIST} [data-mixes-toggle]`, 'aria-expanded')) === 'false')

  // A deluxe track is played: its tag goes.
  await page.clickSelector(`li[data-track="${soon.song_id}"] > button`)
  check('a deluxe track plays like any other', await page.waitFor(async () => (await textOf(MINI)).includes('Soon'), { timeout: 20000 }), await textOf(MINI))
  check('its NEW tag goes as it starts, the other stays', await page.waitFor(async () => (await rowWords(DELUXE)).join(' | ').replace(/^\S+ /, '') === 'Bonus NEW 0:03 | Soon 0:03'), (await rowWords(DELUXE)).join(' | '))
  const playedOnServer = async () => {
    const { data } = await keen.client.from('song_totals').select('plays').eq('song_id', soon.song_id)
    return (data?.[0]?.plays ?? 0) > 0
  }
  check('the server counts the play', await page.waitFor(playedOnServer, { timeout: 30000 }))
  check('still 2 of 2 for the server: deluxe tracks are extra', (await progressOf(keen)) === '2 of 2, open', await progressOf(keen))
  await page.reload()
  await page.need('4 tracks')
  check('after a reload the played track has no tag and the other still has one', await page.waitFor(async () => (await rowWords(DELUXE)).join(' | ') === '3 Bonus NEW 0:03 | 4 Soon 0:03'), (await rowWords(DELUXE)).join(' | '))

  // The mixes.
  const MIXES = `li[data-track="${one.id}"] [data-mix-list] button[data-mix]`
  await page.clickSelector(`li[data-track="${one.id}"] [data-mixes-toggle]`)
  check('a tap on “2 mixes” lists them, the newest first', (await page.waitFor(async () => (await count(MIXES)) === 2)) && (await textsOf(MIXES)).join(' | ') === 'Mix 2 Current 0:06 | Demo 0:03', (await textsOf(MIXES)).join(' | '))
  check('the button says it is open, and nothing plays yet', (await attr(`li[data-track="${one.id}"] [data-mixes-toggle]`, 'aria-expanded')) === 'true' && !(await exists(`${MIXES}[aria-current="true"]`)))
  await page.sleep(450)
  check('the list fits a phone screen', await fitsScreen())
  await page.js(`document.querySelector(${show(LIST)}).scrollIntoView({ block: 'start' })`)
  await page.sleep(200)
  await page.shot('versions-3-release-page')
  await page.clickSelector(`${MIXES}[data-mix="${first.id}"]`)
  check('a tap on the older mix plays it', await page.waitFor(async () => (await attr(`${MIXES}[data-mix="${first.id}"]`, 'aria-current')) === 'true' && (await textOf(MINI)).includes('One'), { timeout: 20000 }), await textOf(MINI))
  await page.clickSelector(`${MINI} button[aria-label="Open the player"]`)
  await page.waitFor(() => exists(NOW))
  check('Now Playing names the mix', await page.waitFor(async () => (await textOf(`${NOW} [data-mix-name]`)) === 'Demo'), await textOf(`${NOW} [data-mix-name]`))
  await page.sleep(500)
  await page.shot('versions-4-now-playing')
  check('and plays the older mix’s three seconds, not the new six', await page.waitFor(async () => Number(await attr(SEEK, 'aria-valuemax')) === 3, { timeout: 15000 }), await attr(SEEK, 'aria-valuemax'))
  const heardMixes = async () => {
    const { data } = await keen.client.from('listen_sessions').select('version_id').eq('song_id', one.id)
    return (data ?? []).map((row) => row.version_id)
  }
  check('the listen is reported for the song, with the mix that played', await page.waitFor(async () => (await heardMixes()).includes(first.id), { timeout: 30000 }), show(await heardMixes()))
  await page.clickSelector(`${NOW} button[aria-label="Close the player"]`)
  await page.waitFor(async () => !(await exists(NOW)))
  await page.clickSelector(`${MIXES}[data-mix="${second.id}"]`)
  check('a tap on the current mix plays that one', await page.waitFor(async () => (await attr(`${MIXES}[data-mix="${second.id}"]`, 'aria-current')) === 'true' && (await attr(`${MIXES}[data-mix="${first.id}"]`, 'aria-current')) === null, { timeout: 20000 }))
  await page.clickSelector(`${MINI} button[aria-label="Open the player"]`)
  await page.waitFor(() => exists(NOW))
  check('six seconds long, with no mix named', (await page.waitFor(async () => Number(await attr(SEEK, 'aria-valuemax')) === 6, { timeout: 15000 })) && !(await exists(`${NOW} [data-mix-name]`)), await attr(SEEK, 'aria-valuemax'))
  await page.clickSelector(`${NOW} button[aria-label="Pause"]`)
  await page.clickSelector(`${NOW} button[aria-label="Close the player"]`)
  await page.waitFor(async () => !(await exists(NOW)))
  await page.clickSelector(`li[data-track="${one.id}"] [data-mixes-toggle]`)
  check('a second tap folds the list away', await page.waitFor(async () => (await count(MIXES)) === 0))

  // The admin turns older mixes off again.
  const off = await api.from('releases').update({ show_versions: false }).eq('id', id)
  if (off.error) throw new Error(`Could not turn older mixes off: ${off.error.message}`)
  check('with older mixes off, the server gives the friend the current mix only', (await dbMixes(keen.client)).map((mix) => mix.id).join() === second.id)
  await page.reload()
  await page.need('4 tracks')
  await page.waitFor(async () => (await count(`${LIST} [data-new]`)) > 0)
  check('and the release page shows no sign of other mixes', (await count(`${LIST} [data-mixes-toggle]`)) === 0 && (await rowWords(STANDARD)).join(' | ') === '1 One 0:06 | 2 Two 0:03', (await rowWords(STANDARD)).join(' | '))

  check('no errors in the friend’s browser console', page.errors.length === 0, page.errors.join(' | '))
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
