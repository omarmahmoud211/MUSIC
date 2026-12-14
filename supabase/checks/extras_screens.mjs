// Screen check for step 4.1: extras and the rules that open them. A throwaway
// admin has a throwaway EP of two songs that is out for two throwaway
// friends. On the new Extras step and on a song's page he adds a note, audio,
// photos, a loop video and a visualizer style, gives them rules (always,
// listens of a song, a date, a group goal, by hand), reorders and deletes
// them. After each change the check asks the server, as each friend, what
// that friend is given: the list of extras with its progress, the rows, and
// the files.
//
// The release goes out to the throwaway friends only, so no real friend ever
// sees it. Everything is deleted at the end.
//
// Run it with the other screen checks:   npm run screens:check
// or alone:   node --env-file=.env.local supabase/checks/extras_screens.mjs [address of the app]

import { randomUUID } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { hexToRgb } from '../../src/lib/color.ts'
import { cairoFields, cairoInstant } from '../../src/lib/schedule.ts'
import { logIn, makeAccount, removeCheckReleases, reporter } from './lib/api.mjs'
import { openBrowser } from './lib/browser.mjs'
import { jpegSize, writePng } from './lib/png.mjs'
import { TEST_SONG, TEST_SONG_SECONDS, testSong } from './lib/songs.mjs'
import { CHECK_LABEL, removeCheckData } from './lib/sql.mjs'

const baseUrl = process.argv[2] ?? 'http://localhost:5173'
const title = `${CHECK_LABEL}: extras test`
const { check, finish } = reporter()
const show = (value) => JSON.stringify(value)

try {
  await fetch(baseUrl)
} catch {
  console.error(`Nothing answers at ${baseUrl}. Start the app first:  npm run dev`)
  process.exit(1)
}

const fixture = (name) => fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url))
const folder = mkdtempSync(join(tmpdir(), 'music-extras-'))
const coverFile = join(folder, 'cover.png')
writePng(coverFile, 600, 600, (x, y) => hexToRgb(x > y ? '#3d405b' : '#f2cc8f'))
const PALETTE = ['#3d405b', '#f2cc8f', '#f4f1de', '#81b29a', '#e07a5f']
const files = {
  song: TEST_SONG,
  clip: fixture('loop.mp4'),
  // Wider than a saved photo may be, to see it made smaller.
  wide: join(folder, 'wide.png'),
  tall: join(folder, 'tall.png'),
  notSound: join(folder, 'notes.wav'),
}
writePng(files.wide, 2400, 1200, (x) => hexToRgb(x > 1200 ? '#81b29a' : '#e07a5f'))
writePng(files.tall, 500, 800, (_x, y) => hexToRgb(y > 400 ? '#3d405b' : '#f2cc8f'))
writeFileSync(files.notSound, 'RIFF not really sound')

const SONG_MS = Math.round(TEST_SONG_SECONDS * 1000)
const SONGS = ['One', 'Two'].map((name) => ({ title: name, id: randomUUID(), versionId: randomUUID() }))
const WHOLE = new Array(100).fill(1)
const NONE = new Array(100).fill(0)
const DAY = 86_400_000
const CARD = 'li[data-extra]'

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
  const made = await api.from('releases').insert({ title, type: 'ep' }).select().single()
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
  setUp.push(await api.rpc('publish_release', { p_release_id: id }))
  const problem = setUp.find((answer) => answer.error)?.error
  if (problem) throw new Error(`Could not make the release: ${problem.message}`)
  const [one, two] = SONGS

  // --- Helpers --------------------------------------------------------------------------------
  // One whole listen of a song, reported the way the app does.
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
  // Every extra of the release and its songs, as the database has them, in the order of their making.
  const dbExtras = async () => {
    const { data, error } = await api.from('extras').select('*').or(`release_id.eq.${id},song_id.in.(${SONGS.map((song) => song.id).join(',')})`).order('created_at')
    if (error) throw new Error(`Could not read the extras: ${error.message}`)
    return data
  }
  const dbExtra = async (extraId) => (await dbExtras()).find((extra) => extra.id === extraId)
  // What a friend is given of the release's extras, in a few words each.
  const given = async (person) => {
    const { data, error } = await person.client.rpc('release_extras', { p_release_id: id })
    if (error) return `refused ${error.code}`
    if (data.length === 0) return 'nothing'
    return data
      .map((extra) => `${extra.title || extra.kind} ${extra.unlocked ? 'open' : 'locked'}${extra.have === null ? '' : ` ${extra.have}/${extra.need}`}${extra.unlocked && extra.body ? ` “${extra.body}”` : ''}${!extra.unlocked && (extra.body !== null || extra.media_path !== null) ? ' LEAKED' : ''}`)
      .sort()
      .join(', ')
  }
  // Whether a person can get a link to a file, and what the file is.
  const fetched = async (person, path) => {
    const link = await person.client.storage.from('media').createSignedUrl(path, 60)
    if (link.error || !link.data?.signedUrl) return 'refused'
    const answer = await fetch(link.data.signedUrl)
    return `${answer.status} ${answer.headers.get('content-type') ?? ''}`
  }
  const filesOf = async (extraId, client = api) => {
    const { data, error } = await client.storage.from('media').list(`extras/${extraId}`)
    if (error) return [`refused: ${error.message}`]
    return data.map((item) => item.name).sort()
  }
  const unlocksOf = async (extraId) => {
    const { data, error } = await api.from('manual_unlocks').select('user_id').eq('extra_id', extraId)
    if (error) throw new Error(`Could not read what was opened by hand: ${error.message}`)
    return data.map((row) => (row.user_id === null ? 'everyone' : row.user_id === keen.id ? 'keen' : row.user_id === fresh.id ? 'fresh' : 'someone')).sort().join(', ') || 'nobody'
  }

  page = await openBrowser(baseUrl)
  const tidy = (text) => text.replace(/\s+/g, ' ').trim()
  const exists = (selector) => page.js(`Boolean(document.querySelector(${show(selector)}))`)
  const count = (selector) => page.js(`document.querySelectorAll(${show(selector)}).length`)
  const textOf = async (selector) => tidy(await page.js(`document.querySelector(${show(selector)})?.innerText ?? ''`))
  const attr = (selector, name) => page.js(`document.querySelector(${show(selector)})?.getAttribute(${show(name)}) ?? null`)
  const value = (selector) => page.js(`document.querySelector(${show(selector)})?.value ?? null`)
  const isChecked = (selector) => page.js(`document.querySelector(${show(selector)})?.checked ?? null`)
  const press = (selector) => page.js(`document.querySelector(${show(selector)}).click()`)
  const blur = (selector) => page.js(`document.querySelector(${show(selector)}).blur()`)
  const fitsScreen = () =>
    page.js(`document.documentElement.scrollWidth <= window.innerWidth + 1 &&
      [...document.querySelectorAll('#root *')].every((item) => item.closest('[aria-hidden="true"]') || item.closest('.sr-only') || item.getClientRects().length === 0 || item.getBoundingClientRect().right <= window.innerWidth + 1)`)
  // Picks an entry of a drop-down list, or sets a date or time box, the way a person's pick does.
  const setField = (selector, text) =>
    page.js(`(() => { const box = document.querySelector(${show(selector)}); const proto = box instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype
      Object.getOwnPropertyDescriptor(proto, 'value').set.call(box, ${show(text)}); box.dispatchEvent(new Event('input', { bubbles: true })); box.dispatchEvent(new Event('change', { bubbles: true })) })()`)
  const optionsOf = async (selector) => (await page.js(`[...document.querySelectorAll(${show(`${selector} option`)})].map((option) => option.innerText)`)).join(' | ')
  const card = (extraId) => `${CARD}[data-extra="${extraId}"]`
  const sentence = (extraId) => textOf(`${card(extraId)} [data-rule-sentence]`)
  const cardOrder = async () => (await page.js(`[...document.querySelectorAll(${show(CARD)})].map((item) => item.dataset.extra)`)).join(',')
  // Adds an extra with one of the Add buttons and answers with its id.
  const addExtra = async (words) => {
    const before = (await dbExtras()).map((extra) => extra.id)
    await page.click(words)
    let made
    const there = await page.waitFor(async () => {
      made = (await dbExtras()).find((extra) => !before.includes(extra.id))
      return Boolean(made) && (await exists(card(made.id)))
    })
    if (!there) throw new Error(`"${words}" added nothing. The page shows: ${await page.text()}`)
    return made.id
  }
  const logInAs = async (person) => {
    await page.goto('/login')
    await page.need('No account yet?')
    await page.type('input[name="username"]', person.username)
    await page.type('input[name="password"]', person.password)
    await page.click('Log in')
    if (!(await page.atHomeAs(person.username))) throw new Error(`Could not log in as ${person.username}. The page shows: ${await page.text()}`)
  }
  const openExtras = async () => {
    await page.goto(`/admin/releases/${id}/extras`)
    if (!(await page.waitFor(async () => (await exists('[data-extras="release"]')) && (await page.has('Add a note')), { timeout: 25000 }))) throw new Error(`The Extras step did not open. The page shows: ${await page.text()}`)
  }

  // --- The Extras step ------------------------------------------------------------------------
  await logInAs(admin)
  await openExtras()
  check('the wizard has an Extras step between Look and Audience', (await textOf('nav[aria-label="Steps of this release"] a[aria-current="page"]')) === 'Extras' && (await page.has('Next: Audience')))
  check('it starts empty and says so', (await count(CARD)) === 0 && (await page.text()).includes('No extras yet.'))
  check('a release can get a note, audio or photos', (await page.has('Add a note')) && (await page.has('Add audio')) && (await page.has('Add photos')) && !(await page.has('Add a loop video')) && !(await page.has('Add a visualizer style')))
  check('the songs are listed, each with no extras yet', await page.waitFor(async () => (await textOf('[data-song-extras] ul')) === '1 One No extras 2 Two No extras'), await textOf('[data-song-extras] ul'))
  check('the empty step fits a phone screen', await fitsScreen())

  // A note.
  const note = await addExtra('Add a note')
  let row = await dbExtra(note)
  check('a new extra starts locked and secret', row.kind === 'note' && row.rule_type === 'manual' && row.show_when_locked === false && row.release_id === id && row.song_id === null, show(row))
  check('so friends are given nothing of it', (await given(keen)) === 'nothing', await given(keen))
  await page.type(`${card(note)} input[name="extra-title"]`, '  The   story ')
  await blur(`${card(note)} input[name="extra-title"]`)
  await page.type(`${card(note)} textarea[name="extra-body"]`, 'It started on a bus.')
  await blur(`${card(note)} textarea[name="extra-body"]`)
  check('its title and words save by themselves, tidied', await page.waitFor(async () => { const now = await dbExtra(note); return now.title === 'The story' && now.body === 'It started on a bus.' }), show(await dbExtra(note)))
  check('the card says Saved', await page.waitFor(async () => (await textOf(card(note))).includes('Saved')))
  check('the rules to pick from', (await optionsOf(`${card(note)} select[name="extra-rule"]`)) === 'Always open | After a number of listens | When the release is completed | On a date | Group goal | Only by hand', await optionsOf(`${card(note)} select[name="extra-rule"]`))
  check('still nothing for friends', (await given(keen)) === 'nothing' && (await keen.client.from('extras').select('id')).data?.length === 0)

  await setField(`${card(note)} select[name="extra-rule"]`, 'always')
  check('“Always open” is saved', await page.waitFor(async () => (await dbExtra(note)).rule_type === 'always'), (await dbExtra(note)).rule_type)
  check('and said in a sentence', (await sentence(note)) === 'Open for every friend from the start.', await sentence(note))
  check('an always-open extra has no “while it is locked” and no “by hand”', !(await textOf(card(note))).includes('While it is locked') && !(await exists(`${card(note)} [data-by-hand]`)))
  check('both friends are given the note, whole', (await given(keen)) === 'The story open “It started on a bus.”' && (await given(fresh)) === 'The story open “It started on a bus.”', await given(keen))

  // Listens of a song.
  await setField(`${card(note)} select[name="extra-rule"]`, 'song_listens')
  check('“After a number of listens” on a release’s extra first asks for the song', await page.waitFor(async () => (await sentence(note)) === 'Pick the song whose listens count.'), await sentence(note))
  check('the songs of the release are offered', (await optionsOf(`${card(note)} select[name="rule-song"]`)) === 'Pick a song | One | Two', await optionsOf(`${card(note)} select[name="rule-song"]`))
  check('until then the note is shut again', await page.waitFor(async () => (await given(keen)) === 'nothing'), await given(keen))
  await setField(`${card(note)} select[name="rule-song"]`, one.id)
  check('with the song picked the rule is whole: three listens to start with', await page.waitFor(async () => (await sentence(note)) === 'Opens for a friend after 3 full listens of “One”.'), await sentence(note))
  await page.click('1', { within: card(note) })
  check('a tap on 1 makes it one listen', await page.waitFor(async () => { const now = await dbExtra(note); return now.rule_threshold === 1 && now.rule_song_id === one.id && now.rule_type === 'song_listens' }), show(await dbExtra(note)))
  check('the box and the sentence follow', (await value(`${card(note)} input[name="rule-threshold"]`)) === '1' && (await sentence(note)) === 'Opens for a friend after 1 full listen of “One”.', await sentence(note))
  await page.type(`${card(note)} input[name="rule-threshold"]`, 'lots')
  check('what is not a number is not saved, and the card says what is wanted', (await page.waitText('A whole number from 1 up.')) && (await dbExtra(note)).rule_threshold === 1)
  await page.type(`${card(note)} input[name="rule-threshold"]`, '1')
  check('it is secret while locked until the admin says otherwise', (await isChecked(`${card(note)} input[value="secret"]`)) === true && (await given(keen)) === 'nothing')
  await press(`${card(note)} input[value="shown"]`)
  check('“Show it locked” is saved', await page.waitFor(async () => (await dbExtra(note)).show_when_locked === true))
  check('friends now see it locked, with their progress and without its words', await page.waitFor(async () => (await given(keen)) === 'The story locked 0/1'), await given(keen))
  check('the row itself is still not theirs to read', (await keen.client.from('extras').select('id')).data?.length === 0)
  await hear(keen, one)
  check('one full listen opens it for the friend who listened', (await given(keen)) === 'The story open 1/1 “It started on a bus.”', await given(keen))
  check('and not for the other', (await given(fresh)) === 'The story locked 0/1', await given(fresh))

  // Audio, on a date.
  const audio = await addExtra('Add audio')
  const AUDIO = `${card(audio)} [data-tour-file="extra-audio"]`
  await page.type(`${card(audio)} input[name="extra-title"]`, 'First demo')
  await blur(`${card(audio)} input[name="extra-title"]`)
  await page.setFiles(`${AUDIO} input[type="file"]`, [files.notSound])
  check('a file that is not MP3 or M4A is refused, in words', await page.waitFor(async () => (await textOf(`${AUDIO} [data-file-problem]`)).includes('MP3 or M4A')), await textOf(AUDIO))
  await page.setFiles(`${AUDIO} input[type="file"]`, [files.song])
  check('an MP3 is uploaded and can be played back on the card', await page.waitFor(async () => (await attr(AUDIO, 'data-set')) === 'yes' && (await exists(`${AUDIO} audio`)), { timeout: 60000 }), await textOf(AUDIO))
  row = await dbExtra(audio)
  const firstAudio = row.media_path
  check('it is kept in the extra’s own folder', new RegExp(`^extras/${audio}/audio-[0-9a-f]{8}\\.mp3$`).test(firstAudio ?? '') && show(await filesOf(audio)) === show([firstAudio?.split('/').pop()]), `${firstAudio} / ${show(await filesOf(audio))}`)
  check('the card says how long and how big it is', (await textOf(`${AUDIO} [data-file-facts]`)).startsWith('0:03, '), await textOf(`${AUDIO} [data-file-facts]`))
  check('a friend cannot get the file of a locked extra', (await fetched(keen, firstAudio)) === 'refused', await fetched(keen, firstAudio))
  await setField(`${card(audio)} select[name="extra-rule"]`, 'date')
  const tomorrow = cairoInstant(cairoFields(Date.now() + DAY).date, '21:00')
  check('“On a date” starts at nine tomorrow evening, Cairo time', await page.waitFor(async () => Date.parse((await dbExtra(audio)).rule_unlock_at ?? '') === tomorrow), show((await dbExtra(audio)).rule_unlock_at))
  check('with a day box and a time box', (await value(`${card(audio)} input[name="extra-date"]`)) === cairoFields(tomorrow).date && (await value(`${card(audio)} input[name="extra-time"]`)) === '21:00')
  check('the sentence says when it opens', (await sentence(audio)).startsWith('Opens for everyone ') && (await sentence(audio)).endsWith('21:00 (Cairo time).'), await sentence(audio))
  check('before the date: still nothing of it for friends', (await given(fresh)) === 'The story locked 0/1' && (await fetched(fresh, firstAudio)) === 'refused', await given(fresh))
  await press(`${card(audio)} input[value="shown"]`)
  check('shown locked, a dated extra comes with no progress', await page.waitFor(async () => (await given(fresh)) === 'First demo locked, The story locked 0/1'), await given(fresh))
  const yesterday = cairoFields(Date.now() - DAY)
  await setField(`${card(audio)} input[name="extra-date"]`, yesterday.date)
  check('a date that has passed is saved as it is', await page.waitFor(async () => Date.parse((await dbExtra(audio)).rule_unlock_at ?? '') === cairoInstant(yesterday.date, '21:00')), show((await dbExtra(audio)).rule_unlock_at))
  check('and the extra is open for everyone', await page.waitFor(async () => (await given(fresh)) === 'First demo open, The story locked 0/1'), await given(fresh))
  check('a friend can now load the audio', (await fetched(fresh, firstAudio)).startsWith('200 audio/mpeg'), await fetched(fresh, firstAudio))
  await page.setFiles(`${AUDIO} input[type="file"]`, [files.song])
  check('a new file replaces the old one, which is deleted', await page.waitFor(async () => { const now = (await dbExtra(audio)).media_path; return now !== firstAudio && show(await filesOf(audio)) === show([now?.split('/').pop()]) }, { timeout: 60000 }), show(await filesOf(audio)))

  // Photos, on a group goal.
  const photos = await addExtra('Add photos')
  const PHOTOS = `${card(photos)} [data-photos]`
  await page.type(`${card(photos)} input[name="extra-title"]`, 'In the studio')
  await blur(`${card(photos)} input[name="extra-title"]`)
  await page.waitFor(async () => (await attr(PHOTOS, 'data-photos')) === '0')
  await page.setFiles(`${PHOTOS} input[type="file"]`, [files.wide, files.tall])
  check('two pictures are added to the set', await page.waitFor(async () => (await attr(PHOTOS, 'data-photos')) === '2' && (await count(`${PHOTOS} img`)) === 2, { timeout: 90000 }), await textOf(PHOTOS))
  const photoFiles = await filesOf(photos)
  check('they are numbered in the extra’s own folder', photoFiles.length === 2 && /^photo-001-[0-9a-f]{8}\.jpg$/.test(photoFiles[0]) && /^photo-002-[0-9a-f]{8}\.jpg$/.test(photoFiles[1]), show(photoFiles))
  check('and the extra points at that folder', (await dbExtra(photos)).media_path === `extras/${photos}`, (await dbExtra(photos)).media_path)
  const sizes = []
  for (const name of photoFiles) {
    const got = await bucket.download(`extras/${photos}/${name}`)
    const size = got.data ? jpegSize(new Uint8Array(await got.data.arrayBuffer())) : null
    sizes.push(size ? `${size.width}x${size.height}` : 'unreadable')
  }
  check('a picture too wide is made 1600 wide in its own shape; a small one is left as it is', sizes.join(' ') === '1600x800 500x800', sizes.join(' '))
  await setField(`${card(photos)} select[name="extra-rule"]`, 'group_goal')
  check('a group goal starts at 25 listens of the whole release', await page.waitFor(async () => { const now = await dbExtra(photos); return now.rule_type === 'group_goal' && now.rule_threshold === 25 && now.rule_release_id === id && now.rule_song_id === null }), show(await dbExtra(photos)))
  check('what it counts can be the release or one of its songs', (await optionsOf(`${card(photos)} select[name="rule-target"]`)) === 'Every song of this release together | One | Two', await optionsOf(`${card(photos)} select[name="rule-target"]`))
  check('in a sentence', (await sentence(photos)) === 'Opens for everyone once all friends together have 25 full listens of this release.', await sentence(photos))
  await page.type(`${card(photos)} input[name="rule-threshold"]`, '2')
  await press(`${card(photos)} input[value="shown"]`)
  check('the number can be typed', await page.waitFor(async () => { const now = await dbExtra(photos); return now.rule_threshold === 2 && now.show_when_locked }), show(await dbExtra(photos)))
  check('friends see how far the group is: one listen of two so far', await page.waitFor(async () => (await given(fresh)) === 'First demo open, In the studio locked 1/2, The story locked 0/1'), await given(fresh))
  check('a friend cannot list or load the photos yet', show(await filesOf(photos, fresh.client)) === '[]' && (await fetched(fresh, `extras/${photos}/${photoFiles[0]}`)) === 'refused', show(await filesOf(photos, fresh.client)))
  await hear(fresh, two)
  check('the second listen, by the other friend, opens it for both', (await given(fresh)) === 'First demo open, In the studio open 2/2, The story locked 0/1' && (await given(keen)) === 'First demo open, In the studio open 2/2, The story open 1/1 “It started on a bus.”', `${await given(fresh)} // ${await given(keen)}`)
  check('now a friend can list the photos and load one', show(await filesOf(photos, fresh.client)) === show(photoFiles) && (await fetched(fresh, `extras/${photos}/${photoFiles[0]}`)).startsWith('200 image/jpeg'), await fetched(fresh, `extras/${photos}/${photoFiles[0]}`))
  await page.click('Remove', { within: `${PHOTOS} li` })
  check('a photo can be taken out of the set', await page.waitFor(async () => (await attr(PHOTOS, 'data-photos')) === '1' && show(await filesOf(photos)) === show([photoFiles[1]])), show(await filesOf(photos)))
  await page.setFiles(`${PHOTOS} input[type="file"]`, [files.tall])
  check('a picture added later gets the next number', await page.waitFor(async () => { const now = await filesOf(photos); return now.length === 2 && /^photo-003-/.test(now[1]) }, { timeout: 60000 }), show(await filesOf(photos)))
  await page.shot('extras-1-release-cards')

  // By hand.
  const secret = await addExtra('Add a note')
  await page.type(`${card(secret)} input[name="extra-title"]`, 'For you')
  await blur(`${card(secret)} input[name="extra-title"]`)
  await page.waitFor(async () => (await dbExtra(secret)).title === 'For you')
  const HAND = `${card(secret)} [data-by-hand]`
  check('a card that is not always open says who it was opened for by hand', await page.waitFor(async () => (await textOf(`${HAND} [data-by-hand-summary]`)) === 'Not opened by hand for anyone'), await textOf(HAND))
  check('its rule reads “by hand”', (await sentence(secret)) === 'Stays locked until you open it by hand.' && (await value(`${card(secret)} select[name="extra-rule"]`)) === 'manual')
  await page.click('Open it by hand', { within: card(secret) })
  check('“Open it by hand” lists Everyone and each friend, the admin left out', await page.waitFor(async () => (await count(`${HAND} input[name="by-hand-friend"]`)) >= 2) && (await exists(`${HAND} input[name="by-hand-everyone"]`)) && (await exists(`${HAND} input[value="${keen.id}"]`)) && !(await exists(`${HAND} input[value="${adminLogin.id}"]`)))
  await press(`${HAND} input[value="${fresh.id}"]`)
  check('ticking a friend opens it for that friend at once', await page.waitFor(async () => (await unlocksOf(secret)) === 'fresh' && (await given(fresh)).includes('For you open')), `${await unlocksOf(secret)} / ${await given(fresh)}`)
  check('and for nobody else', !(await given(keen)).includes('For you'), await given(keen))
  check('the card counts them', (await textOf(`${HAND} [data-by-hand-summary]`)) === 'Opened by hand for 1 friend', await textOf(`${HAND} [data-by-hand-summary]`))
  await press(`${HAND} input[name="by-hand-everyone"]`)
  check('ticking Everyone opens it for all', await page.waitFor(async () => (await unlocksOf(secret)) === 'everyone, fresh' && (await given(keen)).includes('For you open')), `${await unlocksOf(secret)} / ${await given(keen)}`)
  check('and the card says so', (await textOf(`${HAND} [data-by-hand-summary]`)) === 'Opened by hand for everyone' && (await isChecked(`${HAND} input[value="${keen.id}"]`)) === true)
  await press(`${HAND} input[name="by-hand-everyone"]`)
  check('unticking it locks it again for those not ticked themselves', await page.waitFor(async () => (await unlocksOf(secret)) === 'fresh' && !(await given(keen)).includes('For you') && (await given(fresh)).includes('For you open')), `${await unlocksOf(secret)} / ${await given(keen)}`)
  await press(`${HAND} input[value="${fresh.id}"]`)
  check('and unticking the friend locks it for them too', await page.waitFor(async () => (await unlocksOf(secret)) === 'nobody' && !(await given(fresh)).includes('For you')), await unlocksOf(secret))
  check('the step with four extras fits a phone screen', await fitsScreen())

  // Order.
  check('the cards stand in the order they were added', (await cardOrder()) === [note, audio, photos, secret].join(), await cardOrder())
  check('the first cannot move up, nor the last down', (await page.js(`document.querySelector(${show(`${card(note)} button[aria-label="Move The story up"]`)}).disabled`)) === true && (await page.js(`document.querySelector(${show(`${card(secret)} button[aria-label="Move For you down"]`)}).disabled`)) === true)
  await press(`${card(note)} button[aria-label="Move The story down"]`)
  check('a card can be moved down', await page.waitFor(async () => (await cardOrder()) === [audio, note, photos, secret].join()), await cardOrder())
  const positions = async () => (await dbExtras()).filter((extra) => extra.release_id === id).sort((a, b) => a.position - b.position).map((extra) => extra.title).join(' | ')
  check('the new order is saved', await page.waitFor(async () => (await positions()) === 'First demo | The story | In the studio | For you'), await positions())
  await page.reload()
  await page.waitFor(async () => (await count(CARD)) === 4)
  check('and is still there after a reload, with everything that was set', (await cardOrder()) === [audio, note, photos, secret].join() && (await value(`${card(note)} input[name="rule-threshold"]`)) === '1' && (await value(`${card(note)} select[name="rule-song"]`)) === one.id && (await value(`${card(audio)} input[name="extra-date"]`)) === yesterday.date && (await attr(PHOTOS, 'data-photos')) !== null, await cardOrder())
  check('a date that has passed reads “open since”', (await sentence(audio)).startsWith('Open for everyone since '), await sentence(audio))

  // Delete.
  const audioFilesBefore = await filesOf(audio)
  await page.click('Delete this extra', { within: card(audio) })
  check('deleting asks first, by name', (await page.waitText('Delete First demo for good?')) && Boolean(await dbExtra(audio)))
  await page.click('Yes, delete', { within: card(audio) })
  check('then the card, the row and the file are gone', (await page.waitFor(async () => !(await exists(card(audio))) && !(await dbExtra(audio)) && (await filesOf(audio)).length === 0, { timeout: 30000 })) && audioFilesBefore.length === 1, show(await filesOf(audio)))
  check('and friends no longer get it', !(await given(fresh)).includes('First demo'), await given(fresh))

  // --- A song's own extras ----------------------------------------------------------------------
  await page.goto(`/admin/releases/${id}/tracks/${one.id}`)
  if (!(await page.waitFor(async () => (await exists('[data-extras="song"]')) && (await page.has('Add a loop video')), { timeout: 25000 }))) throw new Error(`The song page did not show its extras. The page shows: ${await page.text()}`)
  check('a song’s page has its own extras, with two more kinds', (await textOf('[data-extras="song"] h2')) === 'Behind the song and extras' && (await page.has('Add a visualizer style')) && (await count(CARD)) === 0)
  const style = await addExtra('Add a visualizer style')
  check('a song’s extra belongs to the song', (await dbExtra(style)).song_id === one.id && (await dbExtra(style)).release_id === null)
  await press(`${card(style)} input[value="bars"]`)
  check('the style it gives is saved', await page.waitFor(async () => (await dbExtra(style)).body === 'bars'), (await dbExtra(style)).body)
  await setField(`${card(style)} select[name="extra-rule"]`, 'song_listens')
  check('listens on a song’s extra start with that song, three times', await page.waitFor(async () => { const now = await dbExtra(style); return now.rule_song_id === one.id && now.rule_threshold === 3 }), show(await dbExtra(style)))
  check('in a sentence', (await sentence(style)) === 'Opens for a friend after 3 full listens of “One”.', await sentence(style))
  await setField(`${card(style)} select[name="extra-rule"]`, 'group_goal')
  check('a group goal on a song’s extra counts that song', await page.waitFor(async () => { const now = await dbExtra(style); return now.rule_type === 'group_goal' && now.rule_song_id === one.id && now.rule_release_id === null && now.rule_threshold === 25 }), show(await dbExtra(style)))
  await setField(`${card(style)} select[name="extra-rule"]`, 'release_complete')
  check('“When the release is completed” means this release', await page.waitFor(async () => { const now = await dbExtra(style); return now.rule_type === 'release_complete' && now.rule_release_id === id && now.rule_song_id === null && now.rule_threshold === null }), show(await dbExtra(style)))
  await press(`${card(style)} input[value="shown"]`)
  check('shown locked, it tells each friend how many tracks they have heard', await page.waitFor(async () => (await given(keen)).includes('visualizer locked 1/2') && (await given(fresh)).includes('visualizer locked 1/2')), await given(keen))
  await hear(keen, two)
  check('hearing the last track opens it for that friend, with the style', (await given(keen)).includes('visualizer open 2/2 “bars”') && (await given(fresh)).includes('visualizer locked 1/2'), await given(keen))

  const clip = await addExtra('Add a loop video')
  const VIDEO = `${card(clip)} [data-tour-file="extra-video"]`
  await page.setFiles(`${VIDEO} input[type="file"]`, [files.song])
  check('a file that is not a video is refused', await page.waitFor(async () => (await textOf(`${VIDEO} [data-file-problem]`)).includes('MP4')), await textOf(VIDEO))
  await page.setFiles(`${VIDEO} input[type="file"]`, [files.clip])
  check('an MP4 clip is uploaded into the extra’s folder', await page.waitFor(async () => new RegExp(`^extras/${clip}/loop-[0-9a-f]{8}\\.mp4$`).test((await dbExtra(clip)).media_path ?? '') && (await exists(`${VIDEO} video`)), { timeout: 60000 }), show((await dbExtra(clip)).media_path))
  const clipPath = (await dbExtra(clip)).media_path
  check('locked and secret as it is, no friend can load it', (await fetched(keen, clipPath)) === 'refused' && !(await given(keen)).includes('video'))
  check('the song page with its extras fits a phone screen', await fitsScreen())
  await page.shot('extras-2-song-page')

  await openExtras()
  check('the Extras step counts the extras of each song', await page.waitFor(async () => (await textOf('[data-song-extras] ul')) === '1 One 2 extras 2 Two No extras'), await textOf('[data-song-extras] ul'))
  await page.clickSelector('[data-song-extras] a')
  check('and a tap on a song opens its page', await page.waitFor(async () => (await page.path()) === `/admin/releases/${id}/tracks/${one.id}`), await page.path())

  // --- Taking the song off the release deletes its extras' files too ---------------------------
  await page.goto(`/admin/releases/${id}/tracks`)
  await page.waitFor(async () => (await count('li[data-edition]')) === 2, { timeout: 25000 })
  await page.click('Remove', { within: 'li[data-edition]:nth-child(1)' })
  await page.click('Yes, remove', { within: 'li[data-edition]:nth-child(1)' })
  check('removing a song removes its extras and their files', await page.waitFor(async () => !(await dbExtra(clip)) && !(await dbExtra(style)) && (await filesOf(clip)).length === 0, { timeout: 30000 }), `${show(await filesOf(clip))}`)
  check('the release’s own extras are untouched', Boolean(await dbExtra(note)) && (await filesOf(photos)).length === 2)
  check('a rule that looked at the removed song is left without one, and shut', (await dbExtra(note)).rule_song_id === null && (await given(keen)).includes('The story locked'), `${show((await dbExtra(note)).rule_song_id)} / ${await given(keen)}`)
  await openExtras()
  check('its card asks for a song again', await page.waitFor(async () => (await sentence(note)) === 'Pick the song whose listens count.'), await sentence(note))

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
