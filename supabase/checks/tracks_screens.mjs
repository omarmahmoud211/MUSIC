// Screen check for step 1.5: drives a hidden browser through the Tracks step
// of the release wizard. It adds real (tiny) MP3 files, and then looks at what
// was stored: the songs, their lengths and their analysis files. It renames
// and reorders tracks (with the arrows, a finger and the mouse), adds credits,
// removes tracks, uploads a song too big for one piece, and deletes the
// release with everything on it.
//
// It uses throwaway accounts and one throwaway release on the real project,
// and deletes them at the end.
//
// Run it with the other screen checks:   npm run screens:check
// or alone:   node --env-file=.env.local supabase/checks/tracks_screens.mjs [address of the app]

import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { BAND_COUNT, FRAMES_PER_SECOND, parseAnalysis } from '../../src/lib/analysis.ts'
import { logIn, makeAccount, removeCheckReleases, reporter } from './lib/api.mjs'
import { openBrowser } from './lib/browser.mjs'
import { fingerprint, longSong, PIECE_BYTES, TEST_SONG_SECONDS, testSong, wavFile } from './lib/songs.mjs'
import { CHECK_LABEL, removeCheckData, sql } from './lib/sql.mjs'

const baseUrl = process.argv[2] ?? 'http://localhost:5173'
const title = `${CHECK_LABEL}: tracks test`
const { check, finish } = reporter()
const show = (value) => JSON.stringify(value)

try {
  await fetch(baseUrl)
} catch {
  console.error(`Nothing answers at ${baseUrl}. Start the app first:  npm run dev`)
  process.exit(1)
}

// --- Test files ----------------------------------------------------------------
const folder = mkdtempSync(join(tmpdir(), 'music-songs-'))
const file = (name, bytes) => {
  const path = join(folder, name)
  writeFileSync(path, bytes)
  return path
}
const song = testSong()
const LONG_TIMES = 53
const long = longSong(LONG_TIMES)
const files = {
  first: file('01 - Opening_Night.mp3', song),
  second: file('02 - Second song.mp3', song),
  tenth: file('10 - Last One.mp3', song),
  // Named to come after the long one in the order of names.
  extra: file('more.mp3', song),
  // Too big for one piece, so it goes up in two.
  long: file('long take.mp3', long),
  // Things that are not songs the app takes.
  wav: file('not-a-song.wav', wavFile()),
  words: file('words.mp3', 'these are words, not a song. '.repeat(400)),
  empty: file('empty.mp3', ''),
  huge: file('huge.mp3', new Uint8Array(51 * 1024 * 1024)),
}

const ROWS = 'ol[aria-label="Tracks"] > li'
const JOBS = 'ul[aria-label="Songs being added"] > li'
const row = (number) => `${ROWS}:nth-child(${number})`
const TRACKS = 'position, song:songs!inner(id, title, features, version:song_versions!songs_current_version_fkey(id, duration_ms, audio_path, analysis_path))'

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
  await removeCheckReleases(api)
  const bucket = api.storage.from('media')

  page = await openBrowser(baseUrl)
  const logInOnScreen = async (person) => {
    await page.goto('/login')
    await page.need('No account yet?')
    await page.type('input[name="username"]', person.username)
    await page.type('input[name="password"]', person.password)
    await page.click('Log in')
    const home = async () => (await page.path()) === '/' && (await page.text()).includes(`@${person.username}`)
    if (!(await page.waitFor(home, { timeout: 25000 }))) throw new Error(`Could not log in as ${person.username}. The page shows: ${await page.text()}`)
  }
  const fitsScreen = () => page.js('document.documentElement.scrollWidth <= window.innerWidth + 1')
  const typeShown = () => page.js(`document.querySelector('h1')?.nextElementSibling?.innerText ?? ''`)
  const value = (selector) => page.js(`document.querySelector(${show(selector)})?.value ?? null`)
  // What the rows of the tracklist show.
  const rows = () =>
    page.js(`[...document.querySelectorAll(${show(ROWS)})].map((item) => ({
      title: item.querySelector('input[name="title"]').value,
      features: item.querySelector('input[name="features"]').value,
      text: item.innerText,
    }))`)
  const titles = async () => (await rows()).map((item) => item.title).join(' | ')
  const jobsText = () => page.js(`document.querySelector('ul[aria-label="Songs being added"]')?.innerText ?? ''`)
  const waitTitles = (wanted, timeout = 15000) => page.waitFor(async () => (await titles()) === wanted, { timeout })

  // --- What the server has -------------------------------------------------------
  let id = ''
  const dbTracks = async () => {
    const { data, error } = await api.from('release_tracks').select(TRACKS).eq('release_id', id).order('position')
    if (error) throw new Error(`Could not read the tracks: ${error.message}`)
    return data.map((item) => ({
      position: item.position,
      songId: item.song.id,
      title: item.song.title,
      features: item.song.features,
      durationMs: item.song.version?.duration_ms,
      audio: item.song.version?.audio_path,
      analysis: item.song.version?.analysis_path,
    }))
  }
  const dbOrder = async () => (await dbTracks()).map((track) => `${track.position}:${track.title}`).join(' | ')
  const waitOrder = (wanted) => page.waitFor(async () => (await dbOrder()) === wanted)
  const dbType = async () => (await api.from('releases').select('type').eq('id', id).single()).data?.type
  const dbCredits = async (owner) => {
    const query = api.from('credits').select('role, name, position')
    const { data } = await ('songId' in owner ? query.eq('song_id', owner.songId) : query.eq('release_id', id)).order('position')
    return (data ?? []).map((credit) => `${credit.position} ${credit.role}: ${credit.name}`).join(' | ')
  }
  let linkCount = 0
  const stored = async (path) => {
    const link = await bucket.createSignedUrl(path, 300 + ++linkCount)
    if (link.error) return { missing: link.error.message }
    const answer = await fetch(link.data.signedUrl)
    return { type: answer.headers.get('content-type'), bytes: new Uint8Array(await answer.arrayBuffer()) }
  }
  // Every file this run's admin has in storage.
  const fileCount = () => Number(sql(`select count(*) as files from storage.objects where bucket_id = 'media' and owner_id = '${adminLogin.id}';`)[0].files)

  // --- A friend has no way in ------------------------------------------------------
  await logInOnScreen(friend)
  await page.goto(`/admin/releases/${randomUUID()}/tracks`)
  check('a friend who types the address of a Tracks step is refused', (await page.waitText('Admin only')) && !(await page.text()).includes('Add songs'), await page.text())
  await page.goto('/')
  await page.need('Log out')
  await page.click('Log out')
  await page.need('No account yet?')

  // --- From Basics to Tracks ---------------------------------------------------------
  await logInOnScreen(admin)
  await page.goto('/admin/releases')
  await page.need('New release')
  await page.click('New release')
  await page.waitFor(async () => /^\/admin\/releases\/[0-9a-f-]{36}$/.test(await page.path()))
  id = (await page.path()).split('/').pop()
  await page.need('No cover yet')
  await page.type('input[name="title"]', title)
  await page.waitFor(async () => (await page.js(`document.querySelector('h1')?.innerText ?? ''`)) === title)
  await page.click('Next: Tracks')
  check(
    'the first step ends with Next: Tracks, which opens the Tracks step',
    (await page.waitFor(async () => (await page.path()) === `/admin/releases/${id}/tracks`)) && (await page.waitText('No tracks yet')) && (await page.has('Add songs')),
    await page.text(),
  )
  const currentStep = () => page.js(`document.querySelector('nav[aria-label="Steps of this release"] a[aria-current="page"]')?.innerText ?? ''`)
  check('the step bar shows where you are', (await currentStep()) === 'Tracks', await currentStep())
  await page.shot('tracks-1-empty-phone')

  // --- Adding songs ------------------------------------------------------------------
  // Handed over out of order on purpose.
  await page.setFiles('input[name="songs"]', [files.tenth, files.second, files.first])
  const said = new Set()
  let firstList = ''
  let shotTaken = false
  const end = Date.now() + 90_000
  let allIn = false
  while (Date.now() < end && !allIn) {
    const text = await jobsText()
    if (text && !firstList) firstList = text
    for (const line of text.split('\n')) if (line.trim()) said.add(line.trim().replace(/\d+%/, 'N%'))
    if (!shotTaken && text.includes('Uploading')) {
      await page.shot('tracks-2-adding-phone')
      shotTaken = true
    }
    allIn = text === '' && (await rows()).length === 3
    if (!allIn) await page.sleep(30)
  }
  check('three picked songs all become tracks', allIn, await page.text())
  check(
    'they are taken in the order of their names, whatever order they were picked in',
    firstList.indexOf('01 - Opening_Night.mp3') < firstList.indexOf('02 - Second song.mp3') && firstList.indexOf('02 - Second song.mp3') < firstList.indexOf('10 - Last One.mp3') && firstList.indexOf('01') >= 0,
    firstList,
  )
  check(
    'while they are added, the screen says what is happening to each',
    ['Waiting for its turn…', 'Uploading… N%', 'Saving…'].every((words) => said.has(words)),
    show([...said]),
  )
  check('each track gets a tidy title from its file name', (await titles()) === 'Opening Night | Second song | Last One', await titles())
  const summary = () => page.js(`document.querySelector('#tracks-heading')?.parentElement?.nextElementSibling?.innerText ?? ''`)
  check('the step shows each length and the total', (await rows()).every((item) => item.text.includes('0:03')) && (await summary()).startsWith('3 tracks · 9 sec · EP'), await summary())
  check('with more than one track the release became an EP by itself', (await typeShown()).includes('EP') && (await dbType()) === 'ep', `${await typeShown()} / ${await dbType()}`)

  let tracks = await dbTracks()
  check(
    'the server has the three tracks in that order, each with its length',
    (await dbOrder()) === '1:Opening Night | 2:Second song | 3:Last One' && tracks.every((track) => Math.abs(track.durationMs - TEST_SONG_SECONDS * 1000) <= 60),
    show(tracks.map((track) => [track.position, track.title, track.durationMs])),
  )
  const [one] = tracks
  check(
    'each song has its own folder in storage',
    tracks.every((track) => new RegExp(`^songs/${track.songId}/[0-9a-f-]{36}/audio\\.mp3$`).test(track.audio) && track.analysis === track.audio.replace('audio.mp3', 'analysis.json')),
    show(tracks.map((track) => track.audio)),
  )
  const audio = await stored(one.audio)
  check('the stored song is the picked file, byte for byte, kept as an MP3', audio.type === 'audio/mpeg' && fingerprint(audio.bytes) === fingerprint(song), show([audio.type, audio.bytes?.length, audio.missing]))
  const listed = await bucket.list(one.audio.replace('/audio.mp3', ''))
  check(
    'browsers may keep both files of a song for a year',
    listed.data?.length === 2 && listed.data.every((entry) => entry.metadata?.cacheControl === 'max-age=31536000'),
    show(listed.data?.map((entry) => [entry.name, entry.metadata?.cacheControl])),
  )
  const analysisFile = await stored(one.analysis)
  const analysis = parseAnalysis(new TextDecoder().decode(analysisFile.bytes))
  const frame = (number) => (analysis ? [...analysis.levels.subarray(number * BAND_COUNT, (number + 1) * BAND_COUNT)] : [])
  const loudest = (levels) => levels.indexOf(Math.max(...levels))
  check(
    'its analysis file reads back: 800 peaks, and 16 bands for every 20th of a second',
    analysisFile.type === 'application/json' && analysis !== null && Math.abs(analysis.duration - one.durationMs / 1000) < 0.002 && analysis.peaks.length === 800 &&
      analysis.levels.length === Math.ceil(analysis.duration * FRAMES_PER_SECOND) * BAND_COUNT,
    show(analysis && [analysis.duration, analysis.peaks.length, analysis.levels.length]),
  )
  // The test song is a low note, then silence, then a high note.
  check('the analysis heard the low note at the start', loudest(frame(10)) === 2 && frame(10)[2] >= 240, frame(10).join(' '))
  check('the silence in the middle', Math.max(...frame(30)) <= 40, frame(30).join(' '))
  check('and the high note at the end', loudest(frame(50)) === 11 && frame(50)[11] >= 200 && Math.max(...frame(50).slice(0, 8)) <= 40, frame(50).join(' '))
  await page.shot('tracks-3-list-phone')
  check('the Tracks step fits a phone screen', await fitsScreen())

  // --- Files that are not songs ---------------------------------------------------------
  const filesBefore = fileCount()
  await page.setFiles('input[name="songs"]', [files.wav, files.words, files.empty, files.huge])
  const refused = await page.waitFor(async () => (await page.js(`document.querySelectorAll(${show(`${JOBS} [role="alert"]`)}).length`)) === 4, { timeout: 30000 })
  const jobs = await page.js(`[...document.querySelectorAll(${show(JOBS)})].map((item) => item.innerText.replace(/\\s+/g, ' '))`)
  const reason = (name) => jobs.find((text) => text.startsWith(name)) ?? ''
  check('four files that are not songs are each refused', refused, show(jobs))
  check('a WAV is refused, with advice to export an MP3', reason('not-a-song.wav').includes('is not an MP3') && reason('not-a-song.wav').includes('Export the song as an MP3'), reason('not-a-song.wav'))
  check('so is a file that is only called .mp3', reason('words.mp3').includes('is not an MP3'), reason('words.mp3'))
  check('an empty file is called empty', reason('empty.mp3').includes('That file is empty'), reason('empty.mp3'))
  check('a file over 50 MB is refused before anything is uploaded', reason('huge.mp3').includes('That file is 51 MB') && reason('huge.mp3').includes('at most 50 MB'), reason('huge.mp3'))
  await page.shot('tracks-4-refused-phone')
  check('none of them became a track or reached the storage', (await rows()).length === 3 && (await dbTracks()).length === 3 && fileCount() === filesBefore, `${fileCount()} files, before ${filesBefore}`)
  await page.click('Try again', { within: JOBS, containing: 'words.mp3' })
  await page.sleep(1500)
  check('trying a refused file again gives the same answer', (await jobsText()).includes('words.mp3') && (await page.js(`document.querySelectorAll(${show(`${JOBS} [role="alert"]`)}).length`)) === 4, await jobsText())
  for (const name of ['not-a-song.wav', 'words.mp3', 'empty.mp3', 'huge.mp3']) await page.click('Dismiss', { within: JOBS, containing: name })
  check('Dismiss clears them away', await page.waitFor(async () => (await jobsText()) === ''), await jobsText())

  // --- Titles and featured artists -----------------------------------------------------------
  await page.type(`${row(2)} input[name="title"]`, 'Second (renamed)')
  check('a typed title saves by itself', await waitOrder('1:Opening Night | 2:Second (renamed) | 3:Last One'), await dbOrder())
  check('and the row says so', await page.waitFor(async () => (await rows())[1].text.includes('Saved')), (await rows())[1].text)
  await page.type(`${row(1)} input[name="features"]`, 'Guest One,  guest one ; ضيف')
  await page.pressEnter()
  check('featured artists are tidied when the box is left', await page.waitFor(async () => (await rows())[0].features === 'Guest One, ضيف'), (await rows())[0].features)
  check('and saved as a list of names', await page.waitFor(async () => show((await dbTracks())[0].features) === show(['Guest One', 'ضيف'])), show((await dbTracks())[0].features))

  // --- The order: arrows -----------------------------------------------------------------------
  const disabled = () => page.js(`[...document.querySelectorAll(${show(`${ROWS} button`)})].filter((button) => button.disabled).map((button) => button.innerText.trim()).join(', ')`)
  check('the first track cannot move up and the last cannot move down', (await disabled()) === 'Move up, Move down', await disabled())
  await page.click('Move down', { within: row(1) })
  check('Move down swaps a track with the next one at once', await waitTitles('Second (renamed) | Opening Night | Last One', 3000), await titles())
  check('and the new order is saved', await waitOrder('1:Second (renamed) | 2:Opening Night | 3:Last One'), await dbOrder())
  await page.click('Move up', { within: row(3) })
  check('Move up does the same the other way', (await waitTitles('Second (renamed) | Last One | Opening Night', 3000)) && (await waitOrder('1:Second (renamed) | 2:Last One | 3:Opening Night')), await dbOrder())
  check('the featured artists moved with their track', (await rows())[2].features === 'Guest One, ضيف')

  // --- The order: a finger -------------------------------------------------------------------------
  const middleOf = (selector) => page.js(`(() => { const box = document.querySelector(${show(selector)}).getBoundingClientRect(); return box.y + box.height / 2 })()`)
  // How far the held track is from the finger, looked at three times on the way.
  const gaps = []
  let aside = ''
  await page.drag(`${row(1)} [data-handle]`, `${row(2)} [data-handle]`, {
    touch: true,
    watch: async (step, finger) => {
      if (step % 4 !== 0) return
      // A finger's move reaches the page with the next picture it draws.
      await page.sleep(50)
      gaps.push(Math.round(Math.abs((await middleOf(`${row(1)} [data-handle]`)) - finger.y)))
      if (step === 12) aside = await page.js(`document.querySelector(${show(row(2))}).style.transform`)
    },
  })
  check('a track held by its dots stays under the finger all the way', gaps.length === 3 && gaps.every((gap) => gap <= 2), show(gaps))
  check('the track it is carried past steps aside', /^translateY\(-\d/.test(aside), aside)
  check('letting go leaves it in its new place', await waitTitles('Last One | Second (renamed) | Opening Night', 3000), await titles())
  check('and the new order is saved', await waitOrder('1:Last One | 2:Second (renamed) | 3:Opening Night'), await dbOrder())
  await page.drag(`${row(3)} [data-handle]`, `${row(2)} [data-handle]`, { touch: true })
  check('upwards too', (await waitTitles('Last One | Opening Night | Second (renamed)', 3000)) && (await waitOrder('1:Last One | 2:Opening Night | 3:Second (renamed)')), await dbOrder())
  check('a drag leaves no row out of place', await page.js(`[...document.querySelectorAll(${show(ROWS)})].every((item) => !item.style.cssText)`))

  // --- The order: the mouse ------------------------------------------------------------------------
  // The pictures are taken here: a picture in the middle of a finger drag
  // disturbs the drag (see drag in lib/browser.mjs).
  const picture = (name) => async (step) => {
    if (step !== 9) return
    await page.sleep(250)
    await page.shot(name)
  }
  await page.drag(`${row(2)} [data-handle]`, `${row(1)} [data-handle]`, { watch: picture('tracks-5-dragging-phone') })
  check('the mouse drags a track too', (await waitTitles('Opening Night | Last One | Second (renamed)', 3000)) && (await waitOrder('1:Opening Night | 2:Last One | 3:Second (renamed)')), await dbOrder())
  await page.setSize(1280, 800, false)
  await page.sleep(300)
  await page.drag(`${row(3)} [data-handle]`, `${row(2)} [data-handle]`, { watch: picture('tracks-6-dragging-laptop') })
  check('on a laptop-sized screen as well', (await waitTitles('Opening Night | Second (renamed) | Last One', 3000)) && (await waitOrder('1:Opening Night | 2:Second (renamed) | 3:Last One')), await dbOrder())
  check('the Tracks step fits a laptop screen', await fitsScreen())
  await page.shot('tracks-7-list-laptop')
  await page.setSize(390, 844, true)
  await page.sleep(300)

  // --- The page of one song ---------------------------------------------------------------------------
  tracks = await dbTracks()
  const opening = tracks[0]
  await page.click('Song details', { within: row(1) })
  check(
    'Song details opens the page of that song',
    (await page.waitFor(async () => (await page.path()) === `/admin/releases/${id}/tracks/${opening.songId}`)) && (await page.waitText('Track 1 of 3')) && (await value('input[name="title"]')) === 'Opening Night' &&
      (await value('input[name="features"]')) === 'Guest One, ضيف' && (await page.text()).includes('Length: 0:03'),
    await page.text(),
  )
  check('the step bar still shows Tracks', (await currentStep()) === 'Tracks')
  const CREDITS = 'ul[aria-label="Song credits"] > li'
  const addDisabled = () => page.js(`[...document.querySelectorAll('button')].find((button) => button.innerText.trim() === 'Add credit')?.disabled ?? null`)
  await page.need('Add credit')
  check('a credit cannot be added while a box is empty', (await addDisabled()) === true)
  await page.type('input[name="new-role"]', 'Producer')
  await page.type('input[name="new-name"]', 'Someone')
  await page.click('Add credit')
  check('a credit (a role and a name) can be added to the song', await page.waitFor(async () => (await dbCredits(opening)) === '1 Producer: Someone'), await dbCredits(opening))
  check('the two boxes are emptied for the next one', await page.waitFor(async () => (await value('input[name="new-role"]')) === '' && (await value('input[name="new-name"]')) === ''))
  await page.type('input[name="new-role"]', 'Mixing')
  await page.type('input[name="new-name"]', 'Someone Else')
  await page.pressEnter()
  check('Enter adds one too, after the first', await page.waitFor(async () => (await dbCredits(opening)) === '1 Producer: Someone | 2 Mixing: Someone Else'), await dbCredits(opening))
  await page.type(`${CREDITS}:nth-child(1) input[name="name"]`, 'Someone New')
  check('a credit can be corrected in place and saves by itself', await page.waitFor(async () => (await dbCredits(opening)) === '1 Producer: Someone New | 2 Mixing: Someone Else'), await dbCredits(opening))
  await page.type(`${CREDITS}:nth-child(2) input[name="role"]`, '')
  await page.sleep(1200)
  check('an emptied box is not saved: the screen says a credit needs both', (await page.text()).includes('A credit needs both a role and a name') && (await dbCredits(opening)).includes('2 Mixing: Someone Else'), await dbCredits(opening))
  await page.shot('tracks-8-song-phone')
  check('the song page fits a phone screen', await fitsScreen())
  await page.click('Remove credit', { within: `${CREDITS}:nth-child(2)` })
  check('a credit can be removed', await page.waitFor(async () => (await dbCredits(opening)) === '1 Producer: Someone New' && (await page.js(`document.querySelectorAll(${show(CREDITS)}).length`)) === 1), await dbCredits(opening))

  // Rename on the song page and go back at once.
  await page.type('input[name="title"]', 'Opening Night (final)')
  await page.click('← Tracks')
  check('a title typed just before going back shows on the tracklist at once', await waitTitles('Opening Night (final) | Second (renamed) | Last One', 3000), await titles())
  check('and is saved', await waitOrder('1:Opening Night (final) | 2:Second (renamed) | 3:Last One'), await dbOrder())
  await page.goto(`/admin/releases/${id}/tracks/${randomUUID()}`)
  check('the address of a song that is not on this release says so', await page.waitText('No such track'), await page.text())
  await page.click('← Tracks')
  await waitTitles('Opening Night (final) | Second (renamed) | Last One')

  // --- Credits for the whole release -------------------------------------------------------------------
  await page.need('Add credit')
  await page.type('input[name="new-role"]', 'Cover art')
  await page.type('input[name="new-name"]', 'A Painter')
  await page.click('Add credit')
  check('the Tracks step takes credits for the whole release', await page.waitFor(async () => (await dbCredits({})) === '1 Cover art: A Painter'), await dbCredits({}))

  // --- The type follows the number of tracks, unless it was picked by hand --------------------------------
  await page.click('Basics')
  await page.need('No cover yet')
  await page.click('Album')
  await page.waitFor(async () => (await dbType()) === 'album')
  await page.click('Tracks')
  check(
    'when the type was picked by hand, the Tracks step only points out the usual one',
    (await page.waitText('A release with 3 tracks is usually an EP. This one is set to Album.')) && (await dbType()) === 'album',
    await page.text(),
  )
  await page.shot('tracks-9-type-hint-phone')
  await page.click('Make it an EP')
  check('one tap follows the advice', (await page.waitFor(async () => (await dbType()) === 'ep' && (await typeShown()).includes('EP'))) && !(await page.text()).includes('is usually'), await typeShown())

  // --- Removing tracks ----------------------------------------------------------------------------------------
  tracks = await dbTracks()
  const doomed = tracks[2]
  await page.click('Remove', { within: row(3) })
  check('removing a track asks first, and says the song is deleted', await page.waitText('from this release? The song and its file are deleted'), await page.text())
  await page.click('Cancel', { within: row(3) })
  await page.sleep(400)
  check('Cancel keeps it', (await rows()).length === 3 && (await dbTracks()).length === 3)
  await page.click('Remove', { within: row(3) })
  await page.click('Yes, remove', { within: row(3) })
  check('Yes takes it off the tracklist', await waitTitles('Opening Night (final) | Second (renamed)'), await titles())
  const goneSong = await api.from('songs').select('id').eq('id', doomed.songId)
  const goneFiles = await bucket.list(doomed.audio.replace('/audio.mp3', ''))
  check('the song and both of its files are really gone', goneSong.data?.length === 0 && goneFiles.data?.length === 0 && (await dbOrder()) === '1:Opening Night (final) | 2:Second (renamed)', show([goneSong.data, goneFiles.data, await dbOrder()]))
  check('two tracks are still an EP', (await dbType()) === 'ep')
  await page.click('Remove', { within: row(2) })
  await page.click('Yes, remove', { within: row(2) })
  await waitTitles('Opening Night (final)')
  check('down to one track, the release becomes a single again by itself', await page.waitFor(async () => (await dbType()) === 'single' && (await typeShown()).includes('Single')), `${await typeShown()} / ${await dbType()}`)
  check('a lone track has nowhere to move', (await disabled()) === 'Move up, Move down', await disabled())

  // --- A song too big for one piece -------------------------------------------------------------------------------
  await page.js('performance.clearResourceTimings()')
  await page.setFiles('input[name="songs"]', [files.long])
  const percents = new Set()
  const sample = async () => {
    const found = /Uploading… (\d+)%/.exec(await jobsText())
    if (found) percents.add(Number(found[1]))
    return found ? Number(found[1]) : -1
  }
  const started = Date.now()
  const underWay = await page.waitFor(async () => (await sample()) >= 3, { timeout: 60000 })
  // Look at another step while it uploads.
  await page.click('Basics')
  const banner = await page.waitText('Adding 1 song… Keep this release open until it is done.', { timeout: 5000 })
  await page.shot('tracks-10-banner-phone')
  await page.click('See how far it is')
  const stillGoing = (await page.waitFor(async () => (await page.path()) === `/admin/releases/${id}/tracks`)) && (await page.waitFor(async () => (await sample()) >= 0 || (await rows()).length === 2, { timeout: 5000 }))
  check('an upload carries on while another step is open, and that step says so', underWay && banner && stillGoing, await page.text())
  const bigIn = await page.waitFor(async () => {
    await sample()
    return (await jobsText()) === '' && (await rows()).length === 2
  }, { timeout: 240000 })
  const took = ((Date.now() - started) / 1000).toFixed(1)
  check(`a ${(long.length / 1024 / 1024).toFixed(1)} MB song is added (${took} s here)`, bigIn && (await titles()) === 'Opening Night (final) | long take', await page.text())
  check('its progress was shown along the way', percents.size >= 4, show([...percents]))
  const requests = await page.js(`performance.getEntriesByType('resource').map((entry) => entry.name).filter((name) => name.includes('/upload/resumable'))`)
  check(
    'it went to the storage address in two pieces',
    long.length > PIECE_BYTES && requests.length === 2 && requests.every((name) => new URL(name).hostname.endsWith('.storage.supabase.co')) && requests[1].startsWith(`${requests[0]}/`),
    show(requests.map((name) => name.replace(/resumable\/.+$/, 'resumable/<id>'))),
  )
  tracks = await dbTracks()
  const big = tracks[1]
  const wanted = LONG_TIMES * TEST_SONG_SECONDS * 1000
  check('its length was measured right', Math.abs(big.durationMs - wanted) <= 400 && (await rows())[1].text.includes('2:41'), `${big.durationMs} ms, expected about ${Math.round(wanted)}`)
  const bigAudio = await stored(big.audio)
  check('and it arrived whole', fingerprint(bigAudio.bytes) === fingerprint(long), `${bigAudio.bytes?.length} of ${long.length} bytes`)
  const bigAnalysis = parseAnalysis(new TextDecoder().decode((await stored(big.analysis)).bytes))
  check(
    'its analysis file covers the whole song and stays small',
    bigAnalysis !== null && bigAnalysis.levels.length === Math.ceil(bigAnalysis.duration * FRAMES_PER_SECOND) * BAND_COUNT && bigAnalysis.levels.length > 3000 * BAND_COUNT,
    show(bigAnalysis && [bigAnalysis.duration, bigAnalysis.levels.length]),
  )
  check('with a second track the release is an EP again', await page.waitFor(async () => (await dbType()) === 'ep'), await dbType())

  // --- Stopping an upload ----------------------------------------------------------------------------------------------
  const settled = fileCount()
  await page.setFiles('input[name="songs"]', [files.long, files.extra])
  await page.waitFor(async () => /long take\.mp3\s+Uploading… \d+%/.test(await jobsText()), { timeout: 60000 })
  await page.click('Cancel', { within: JOBS, containing: 'long take.mp3' })
  check('Cancel takes a song that is uploading off the list at once', await page.waitFor(async () => !(await jobsText()).includes('long take.mp3'), { timeout: 3000 }), await jobsText())
  check('and the next song carries on', await waitTitles('Opening Night (final) | long take | more', 60000), await titles())
  await page.sleep(3000)
  check('nothing of the cancelled song was stored', (await dbTracks()).length === 3 && fileCount() === settled + 2, `${fileCount()} files, expected ${settled + 2}`)

  // --- Leaving in the middle of an upload ---------------------------------------------------------------------------------
  const asked = page.dialogs.length
  await page.setFiles('input[name="songs"]', [files.long])
  await page.waitFor(async () => /Uploading… \d+%/.test(await jobsText()), { timeout: 60000 })
  await page.reload()
  await page.need('Add songs')
  check('the browser asks before the page is closed in the middle of an upload', page.dialogs.slice(asked).includes('beforeunload'), show(page.dialogs))
  await waitTitles('Opening Night (final) | long take | more')
  await page.sleep(3000)
  check('leaving anyway stops the upload and stores nothing', (await jobsText()) === '' && (await dbTracks()).length === 3 && fileCount() === settled + 2, `${fileCount()} files, expected ${settled + 2}`)

  // --- Coming back later ------------------------------------------------------------------------------------------------------
  const before = await rows()
  await page.reload()
  await page.need('Add songs')
  await waitTitles('Opening Night (final) | long take | more')
  const after = await rows()
  check(
    'after a reload the tracks, titles, featured artists and lengths are all still there',
    show(after.map((item) => [item.title, item.features])) === show(before.map((item) => [item.title, item.features])) && after[0].features === 'Guest One, ضيف' && after[1].text.includes('2:41'),
    show(after),
  )
  const releaseCredit = 'ul[aria-label="Release credits"] input[name="name"]'
  check('so is the credit of the release', await page.waitFor(async () => (await value(releaseCredit)) === 'A Painter'), String(await value(releaseCredit)))
  check('nothing asked to confirm leaving when no upload was running', page.dialogs.length === asked + 1, show(page.dialogs))

  // --- Deleting the release with its songs --------------------------------------------------------------------------------------
  await page.click('Done')
  await page.waitFor(async () => (await page.path()) === '/admin/releases')
  const CARDS = 'main li'
  const card = () => page.js(`[...document.querySelectorAll('${CARDS}')].find((item) => item.innerText.includes(${show(title)}))?.innerText ?? ''`)
  check('Done goes back to the list, which shows the number of tracks', await page.waitFor(async () => (await card()).includes('EP · 3 tracks · started')), await card())
  const songIds = (await dbTracks()).map((track) => track.songId)
  await page.click('Delete', { within: CARDS, containing: title })
  check('deleting a release with tracks says its songs go too', await page.waitText('Its cover and its 3 songs are deleted too'), await page.text())
  await page.click('Yes, delete', { within: CARDS, containing: title })
  check('Yes removes it from the list', await page.waitFor(async () => (await card()) === '', { timeout: 30000 }), await page.text())
  const left = {
    release: (await api.from('releases').select('id').eq('id', id)).data?.length,
    songs: (await api.from('songs').select('id').in('id', songIds)).data?.length,
    versions: (await api.from('song_versions').select('id').in('song_id', songIds)).data?.length,
    credits: (await api.from('credits').select('id').or(`release_id.eq.${id},song_id.in.(${songIds.join(',')})`)).data?.length,
    files: fileCount(),
  }
  check('the release, its songs, their credits and every file are really gone', show(left) === show({ release: 0, songs: 0, versions: 0, credits: 0, files: 0 }), show(left))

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
