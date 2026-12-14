// Screen check for step 4.2: what friends see of extras. A throwaway admin
// has a throwaway EP of three songs that is out for two throwaway friends,
// with extras of every rule. He hides the third song on its page and gives
// it a rule. Then he looks at the release as himself and in the preview, and
// a friend opens it: the crew's goal bar, the locked rows, the hidden track
// that is not there, the "behind the song" page. The friend plays two songs
// for real, and what that opens is revealed: a note, the hidden track, the
// photos of the goal, a demo. The check also asks the server what each
// friend is given.
//
// The release goes out to the throwaway friends only, so no real friend ever
// sees it. Everything is deleted at the end.
//
// Run it with the other screen checks:   npm run screens:check
// or alone:   node --env-file=.env.local supabase/checks/unlocks_screens.mjs [address of the app]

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
const title = `${CHECK_LABEL}: unlocks test`
const { check, finish } = reporter()
const show = (value) => JSON.stringify(value)

try {
  await fetch(baseUrl)
} catch {
  console.error(`Nothing answers at ${baseUrl}. Start the app first:  npm run dev`)
  process.exit(1)
}

const folder = mkdtempSync(join(tmpdir(), 'music-unlocks-'))
const coverFile = join(folder, 'cover.png')
writePng(coverFile, 600, 600, (x, y) => hexToRgb(x + y > 600 ? '#1d3557' : '#e63946'))
const PALETTE = ['#1d3557', '#e63946', '#f1faee', '#a8dadc', '#457b9d']
const photoFiles = ['#e63946', '#a8dadc'].map((color, index) => {
  const path = join(folder, `photo-${index}.png`)
  writePng(path, 400, 300, (x) => hexToRgb(x > 200 ? color : '#f1faee'))
  return path
})

const SONG_MS = Math.round(TEST_SONG_SECONDS * 1000)
const SONGS = ['One', 'Two', 'Three'].map((name) => ({ title: name, id: randomUUID(), versionId: randomUUID() }))
const TRACK = 'li[data-track]'
const REVEAL = '[data-unlock-reveal]'
const CARD = 'li[data-extra][data-kind="hidden_track"]'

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

  // --- An EP of three songs that is out, for the two throwaway friends only ----------------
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
  const [one, two, three] = SONGS

  // --- Its extras, one of each rule ----------------------------------------------------------
  const EXTRAS = {
    thanks: { release_id: id, kind: 'note', title: 'Thank you', body: 'For listening.\nAll of it.', position: 1, rule_type: 'always' },
    studio: { release_id: id, kind: 'images', title: 'In the studio', position: 2, rule_type: 'group_goal', rule_threshold: 2, rule_release_id: id, show_when_locked: true },
    secret: { release_id: id, kind: 'note', title: 'Secret words', body: 'Nobody should read this yet.', position: 3, rule_type: 'song_listens', rule_threshold: 5, rule_song_id: one.id, show_when_locked: false },
    story: { song_id: one.id, kind: 'note', title: 'The story', body: 'It started on a bus.', position: 1, rule_type: 'song_listens', rule_threshold: 1, rule_song_id: one.id, show_when_locked: true },
    demo: { song_id: one.id, kind: 'audio', title: 'First demo', position: 2, rule_type: 'release_complete', rule_release_id: id, show_when_locked: true },
    style: { song_id: one.id, kind: 'visualizer', title: 'Bars look', body: 'bars', position: 3, rule_type: 'manual', show_when_locked: true },
  }
  const extraIds = {}
  for (const [name, row] of Object.entries(EXTRAS)) {
    const added = await api.from('extras').insert(row).select('id').single()
    setUp.push(added)
    extraIds[name] = added.data?.id
  }
  const photoNames = ['photo-001-aaaaaaaa.jpg', 'photo-002-bbbbbbbb.jpg']
  for (const [index, name] of photoNames.entries()) {
    setUp.push(await bucket.upload(`extras/${extraIds.studio}/${name}`, new Blob([readFileSync(photoFiles[index])], { type: 'image/png' }), { contentType: 'image/png', cacheControl: '31536000' }))
  }
  setUp.push(
    await api.from('extras').update({ media_path: `extras/${extraIds.studio}` }).eq('id', extraIds.studio),
    await bucket.upload(`extras/${extraIds.demo}/audio-cccccccc.mp3`, new Blob([testSong()], { type: 'audio/mpeg' }), { contentType: 'audio/mpeg', cacheControl: '31536000' }),
    await api.from('extras').update({ media_path: `extras/${extraIds.demo}/audio-cccccccc.mp3` }).eq('id', extraIds.demo),
  )
  const problem = setUp.find((answer) => answer.error)?.error
  if (problem) throw new Error(`Could not make the release: ${problem.message}`)

  // --- Helpers --------------------------------------------------------------------------------
  // The tracks a person is given, by name.
  const tracksOf = async (person) => {
    const { data, error } = await person.client.from('release_tracks').select('position, song:songs!inner(title)').eq('release_id', id).order('position')
    if (error) return `refused ${error.code}`
    return data.map((row) => row.song.title).join(', ') || 'none'
  }
  // What a person is given of the release's extras, in a few words each.
  const given = async (person, asNewFriend = false) => {
    const { data, error } = await person.client.rpc('release_extras', { p_release_id: id, p_as_friend: asNewFriend })
    if (error) return `refused ${error.code}`
    return (
      data
        .map((extra) => `${extra.title || extra.kind} ${extra.unlocked ? 'open' : 'locked'}${extra.have === null ? '' : ` ${extra.have}/${extra.need}`}${!extra.unlocked && (extra.body !== null || extra.media_path !== null) ? ' LEAKED' : ''}`)
        .sort()
        .join(', ') || 'nothing'
    )
  }
  const fullListens = async (person, song) => {
    const { data } = await person.client.from('song_totals').select('full_listens').eq('song_id', song.id)
    return data?.[0]?.full_listens ?? 0
  }
  const hiddenRule = async () => {
    const { data, error } = await api.from('extras').select('*').eq('song_id', three.id).eq('kind', 'hidden_track').maybeSingle()
    if (error) throw new Error(`Could not read the rule of the hidden track: ${error.message}`)
    return data
  }
  const flagOf = async (song) => (await api.from('release_tracks').select('is_hidden').eq('release_id', id).eq('song_id', song.id).single()).data?.is_hidden

  page = await openBrowser(baseUrl)
  const tidy = (text) => text.replace(/\s+/g, ' ').trim()
  const exists = (selector) => page.js(`Boolean(document.querySelector(${show(selector)}))`)
  const count = (selector) => page.js(`document.querySelectorAll(${show(selector)}).length`)
  const textOf = async (selector) => tidy(await page.js(`document.querySelector(${show(selector)})?.innerText ?? ''`))
  const textsOf = async (selector) => (await page.js(`[...document.querySelectorAll(${show(selector)})].map((item) => item.innerText)`)).map(tidy)
  const attr = (selector, name) => page.js(`document.querySelector(${show(selector)})?.getAttribute(${show(name)}) ?? null`)
  const value = (selector) => page.js(`document.querySelector(${show(selector)})?.value ?? null`)
  const press = (selector) => page.js(`document.querySelector(${show(selector)}).click()`)
  const blur = (selector) => page.js(`document.querySelector(${show(selector)}).blur()`)
  const fitsScreen = () =>
    page.js(`document.documentElement.scrollWidth <= window.innerWidth + 1 &&
      [...document.querySelectorAll('#root *')].every((item) => item.closest('[aria-hidden="true"]') || item.closest('.sr-only') || item.closest('.snap-x') || item.getClientRects().length === 0 || item.getBoundingClientRect().right <= window.innerWidth + 1)`)
  const setField = (selector, text) =>
    page.js(`(() => { const box = document.querySelector(${show(selector)}); const proto = box instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype
      Object.getOwnPropertyDescriptor(proto, 'value').set.call(box, ${show(text)}); box.dispatchEvent(new Event('input', { bubbles: true })); box.dispatchEvent(new Event('change', { bubbles: true })) })()`)
  const optionsOf = async (selector) => (await page.js(`[...document.querySelectorAll(${show(`${selector} option`)})].map((option) => option.innerText)`)).join(' | ')
  // The track that is playing shows a moving mark in place of its number.
  const trackWords = async () => (await textsOf(`${TRACK} > button`)).map((words) => words.replace(/^\d+ /, '')).join(' | ')
  const lockedWords = async (scope) => (await textsOf(`${scope} [data-locked]`)).join(' | ')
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
  const openRelease = async (words, path = `/release/${id}`) => {
    await page.goto(path)
    if (!(await page.waitFor(async () => (await page.text()).includes(words), { timeout: 25000 }))) throw new Error(`The release page did not show "${words}". It shows: ${await page.text()}`)
  }
  const openSongPage = async () => {
    await page.goto(`/admin/releases/${id}/tracks/${three.id}`)
    if (!(await page.waitFor(() => exists('[data-song-hidden]'), { timeout: 25000 }))) throw new Error(`The song page did not open. The page shows: ${await page.text()}`)
  }

  // --- Before anything is hidden ----------------------------------------------------------------
  check('a friend starts with all three tracks', (await tracksOf(keen)) === 'One, Two, Three', await tracksOf(keen))
  check('and with the extras as set up: one open, three locked, one secret', (await given(keen)) === 'Bars look locked, First demo locked 0/3, In the studio locked 0/2, Thank you open, The story locked 0/1', await given(keen))

  // --- The admin hides the third song -----------------------------------------------------------
  await logInAs(admin)
  await openSongPage()
  check('a song\'s page says what a hidden track is', (await attr('[data-song-hidden]', 'data-song-hidden')) === 'no' && (await textOf('[data-song-hidden]')).includes('left off the tracklist until its rule passes'))
  await page.click('Make this a hidden track')
  check('"Make this a hidden track" hides it and shows its rule', await page.waitFor(async () => (await attr('[data-song-hidden]', 'data-song-hidden')) === 'yes' && (await exists(CARD)), { timeout: 20000 }), await textOf('[data-song-hidden]'))
  let rule = await hiddenRule()
  check('the track carries the flag, and its rule starts as "only by hand" and secret', (await flagOf(three)) === true && rule?.rule_type === 'manual' && rule.show_when_locked === false, show(rule))
  check('friends lose the track at once, and see nothing of it', (await tracksOf(keen)) === 'One, Two' && !(await given(keen)).includes('hidden_track'), `${await tracksOf(keen)} / ${await given(keen)}`)
  check('the release still completes with the two tracks that are left', (await given(keen)).includes('First demo locked 0/2'), await given(keen))
  check('the rule card cannot be moved or deleted from here', !(await textOf(CARD)).includes('Delete this extra') && (await count(`${CARD} button[aria-label^="Move"]`)) === 0)
  await setField(`${CARD} select[name="extra-rule"]`, 'song_listens')
  check('a rule that counts listens offers the other songs, not the hidden one', await page.waitFor(async () => (await optionsOf(`${CARD} select[name="rule-song"]`)) === 'Pick a song | One | Two'), await optionsOf(`${CARD} select[name="rule-song"]`))
  await setField(`${CARD} select[name="rule-song"]`, two.id)
  await page.click('1', { within: CARD })
  await press(`${CARD} input[value="shown"]`)
  await page.type(`${CARD} input[name="extra-title"]`, 'One more')
  await blur(`${CARD} input[name="extra-title"]`)
  check('the rule is saved: one full listen of "Two", shown locked, called "One more"', await page.waitFor(async () => { const now = await hiddenRule(); return now?.rule_type === 'song_listens' && now.rule_song_id === two.id && now.rule_threshold === 1 && now.show_when_locked && now.title === 'One more' }), show(await hiddenRule()))
  check('in a sentence', (await textOf(`${CARD} [data-rule-sentence]`)) === 'Opens for a friend after 1 full listen of “Two”.', await textOf(`${CARD} [data-rule-sentence]`))
  check('friends now get a locked row for it, and still not the track', (await given(keen)).includes('One more locked 0/1') && (await tracksOf(keen)) === 'One, Two', await given(keen))
  check('the song page with the hidden rule fits a phone screen', await fitsScreen())
  await page.shot('unlocks-1-admin-hidden-rule')
  await page.reload()
  await page.waitFor(() => exists(CARD), { timeout: 25000 })
  check('after a reload the page still shows the track hidden, with its rule', (await attr('[data-song-hidden]', 'data-song-hidden')) === 'yes' && (await value(`${CARD} select[name="rule-song"]`)) === two.id && (await value(`${CARD} input[name="extra-title"]`)) === 'One more')
  check('the rule of a hidden track is not listed among the song\'s extras', (await count('[data-extras="song"] li[data-extra]')) === 0)
  await page.goto(`/admin/releases/${id}/tracks`)
  await page.waitFor(async () => (await count('li[data-edition]')) === 3, { timeout: 25000 })
  check('the Tracks step marks the hidden track', (await count('li[data-edition][data-hidden="yes"]')) === 1 && (await textOf('li[data-edition]:nth-child(3) [data-hidden-line]')).startsWith('Hidden'), await textOf('li[data-edition]:nth-child(3)'))

  // --- The admin on the listener screens --------------------------------------------------------
  await openRelease('3 tracks')
  check('as himself the admin has every track, the hidden one marked', (await trackWords()) === 'One 0:03 | Two 0:03 | Three Hidden track 0:03', await trackWords())
  check('and every extra open, the secret one too', await page.waitFor(async () => (await textsOf('[data-release-extras] li[data-open="yes"]')).join(' | ') === 'Thank you Note | In the studio Photos | Secret words Note'), (await textsOf('[data-release-extras] li')).join(' | '))
  check('nothing is revealed to the admin: nothing was ever locked for him', !(await exists(REVEAL)) && !(await exists('[data-hidden-tracks]')))
  await openRelease('2 tracks', `/preview/${id}`)
  check('his preview shows what a new friend gets: two tracks', (await trackWords()) === 'One 0:03 | Two 0:03', await trackWords())
  check('the hidden track as a locked row, with what opens it', (await lockedWords('[data-hidden-tracks]')) === 'One more 0 of 1 listen of “Two”', await lockedWords('[data-hidden-tracks]'))
  check('the goal bar at nothing yet', (await textOf('[data-goal="going"]')).startsWith('Crew listens 0 / 2') && (await textOf('[data-goal]')).includes('Reaching it opens In the studio'), await textOf('[data-goal]'))
  check('one extra open, one locked, the secret one not there', (await textsOf('[data-release-extras] li')).join(' | ') === 'Thank you Note | In the studio Photos Crew listens 0 / 2', (await textsOf('[data-release-extras] li')).join(' | '))
  await page.clickSelector(`a[data-behind="${one.id}"]`)
  check('"Behind the song" in the preview opens the song\'s page, all locked', (await page.waitFor(async () => (await page.path()) === `/preview/${id}/song/${one.id}` && (await count('[data-behind-parts] [data-locked]')) === 3, { timeout: 20000 })) && (await count('[data-behind-parts] [data-open="yes"]')) === 0, await page.path())

  // --- A friend opens the release ---------------------------------------------------------------
  await logOut()
  await logInAs(keen)
  await openRelease('2 tracks')
  check('the friend has two tracks; the third is not named anywhere', (await trackWords()) === 'One 0:03 | Two 0:03' && !(await page.text()).includes('Three'), await trackWords())
  check('the hidden track shows as a locked row under them', (await lockedWords('[data-hidden-tracks]')) === 'One more 0 of 1 listen of “Two”', await lockedWords('[data-hidden-tracks]'))
  check('the crew\'s goal is a bar above the tracks', (await textOf('[data-goal="going"]')).startsWith('Crew listens 0 / 2') && (await attr('[data-goal] [role="progressbar"]', 'aria-valuenow')) === '0', await textOf('[data-goal]'))
  check('the release\'s extras: the open note, the locked photos with their progress, and no secret', (await textsOf('[data-release-extras] li')).join(' | ') === 'Thank you Note | In the studio Photos Crew listens 0 / 2' && !(await page.text()).includes('Secret'), (await textsOf('[data-release-extras] li')).join(' | '))
  check('the song with something behind it says so, and that it is locked', (await textOf(`a[data-behind="${one.id}"]`)) === 'Behind the song locked' && (await count('a[data-behind]')) === 1, await textOf(`a[data-behind="${one.id}"]`))
  check('nothing is revealed: nothing has opened yet', !(await exists(REVEAL)))
  check('the release page with extras fits a phone screen', await fitsScreen())
  await page.shot('unlocks-2-release-locked')
  await page.clickSelector('[data-release-extras] li[data-open="yes"] button')
  check('a tap on the open note shows its words in a panel', (await page.waitFor(() => exists('[role="dialog"] [data-extra-note]'))) && (await textOf('[role="dialog"] [data-extra-note]')) === 'For listening. All of it.' && (await textOf('[role="dialog"] h2')) === 'Thank you', await textOf('[role="dialog"]'))
  await page.clickSelector('[role="dialog"] button[aria-label="Close"]')
  await page.waitFor(async () => !(await exists('[role="dialog"]')))
  await page.clickSelector('[data-release-extras] [data-locked]')
  await page.sleep(400)
  check('a tap on a locked row opens nothing', !(await exists('[role="dialog"]')))
  check('the friend cannot load a locked photo', (await keen.client.storage.from('media').createSignedUrl(`extras/${extraIds.studio}/${photoNames[0]}`, 60)).error !== null)

  // Behind the song.
  await page.clickSelector(`a[data-behind="${one.id}"]`)
  check('"Behind the song" opens the song\'s own page', await page.waitFor(async () => (await page.path()) === `/release/${id}/song/${one.id}` && (await textOf('main h1')) === 'One', { timeout: 20000 }), await page.path())
  check('its three parts are locked rows, each with what opens it', (await lockedWords('[data-behind-parts]')) === 'The story Note 0 of 1 listen of “One” | First demo Audio 0 of 2 tracks heard | Bars look Visualizer style Locked', await lockedWords('[data-behind-parts]'))
  check('none of their content is on the page', !(await page.text()).includes('bus') && !(await exists('[data-extra-audio]')))
  check('the page of a song fits a phone screen', await fitsScreen())
  await page.shot('unlocks-3-behind-locked')

  // --- The friend plays the release from that song ----------------------------------------------
  await page.clickSelector('[data-play-song]')
  check('one full listen of the song reveals what it opened', await page.waitFor(() => exists(REVEAL), { timeout: 40000 }), `${await fullListens(keen, one)} full listens`)
  check('the reveal names it: a note, "The story"', (await attr(REVEAL, 'data-unlock-reveal')) === '1' && (await textOf(`${REVEAL} li`)) === 'A note The story' && (await textOf(`${REVEAL} h2`)) === 'Unlocked', await textOf(REVEAL))
  await page.sleep(1900)
  check('the reveal fits a phone screen', await page.js(`[...document.querySelectorAll(${show(`${REVEAL} li, ${REVEAL} button, ${REVEAL} h2`)})].every((item) => { const box = item.getBoundingClientRect(); return box.left >= -1 && box.right <= window.innerWidth + 1 })`))
  await page.shot('unlocks-4-reveal')
  check('the second song plays on and is heard in full', await page.waitFor(async () => (await fullListens(keen, two)) === 1, { timeout: 40000 }), `${await fullListens(keen, two)}`)
  check('for the server that opened the hidden track, the goal and the demo', await page.waitFor(async () => (await given(keen)) === 'Bars look locked, First demo open 2/2, In the studio open 2/2, One more open 1/1, Thank you open, The story open 1/1'), await given(keen))
  check('one reveal at a time: the first is still the one on screen', (await attr(REVEAL, 'data-unlock-reveal')) === '1')
  await page.click('Later', { within: REVEAL })
  check('closing it brings up what opened meanwhile, three things', await page.waitFor(async () => (await attr(REVEAL, 'data-unlock-reveal')) === '3', { timeout: 30000 }), await textOf(REVEAL))
  check('the hidden track, the photos and the demo, each by name', (await textsOf(`${REVEAL} li`)).sort().join(' | ') === 'A hidden track One more | Photos In the studio | Something to hear First demo' && (await textOf(`${REVEAL} h2`)) === '3 unlocked', (await textsOf(`${REVEAL} li`)).join(' | '))
  await page.click('See them', { within: REVEAL })
  check('"See them" goes to the release page and closes the reveal', await page.waitFor(async () => (await page.path()) === `/release/${id}` && !(await exists(REVEAL)), { timeout: 20000 }), await page.path())

  // --- The release page, with things open -------------------------------------------------------
  check('the hidden track has joined the tracklist, marked', await page.waitFor(async () => (await trackWords()) === 'One 0:03 | Two 0:03 | Three Hidden track 0:03', { timeout: 25000 }), await trackWords())
  check('its locked row is gone', !(await exists('[data-hidden-tracks]')))
  check('for the server too', (await tracksOf(keen)) === 'One, Two, Three', await tracksOf(keen))
  check('the goal bar is full and says what it opened', (await textOf('[data-goal="reached"]')).startsWith('Crew listens 2 / 2 Reached') && (await textOf('[data-goal]')).includes('It opened In the studio') && (await attr('[data-goal] [role="progressbar"]', 'aria-valuenow')) === '100', await textOf('[data-goal]'))
  check('the photos are an open row now', (await textsOf('[data-release-extras] li[data-open="yes"]')).join(' | ') === 'Thank you Note | In the studio Photos', (await textsOf('[data-release-extras] li')).join(' | '))
  await page.clickSelector('[data-release-extras] li[data-open="yes"]:nth-child(2) button')
  check('a tap shows both photos in a panel', await page.waitFor(async () => (await attr('[role="dialog"] [data-extra-photos]', 'data-extra-photos')) === '2' && (await page.js(`[...document.querySelectorAll('[role="dialog"] [data-extra-photos] img')].filter((image) => image.complete && image.naturalWidth > 0).length`)) >= 1, { timeout: 30000 }), await page.js(`(async () => { const image = document.querySelector('[role="dialog"] [data-extra-photos] img'); if (!image) return 'no image'; const answer = await fetch(image.src); return answer.status + ' ' + answer.headers.get('content-type') + ' ' + (await answer.text()).slice(0, 200) })()`))
  await page.shot('unlocks-5-photos')
  await page.clickSelector('[role="dialog"] button[aria-label="Close"]')
  await page.waitFor(async () => !(await exists('[role="dialog"]')))
  check('the song\'s page is two thirds open', (await textOf(`a[data-behind="${one.id}"]`)) === 'Behind the song 2 of 3 open', await textOf(`a[data-behind="${one.id}"]`))
  await page.shot('unlocks-6-release-open')
  await page.clickSelector(`a[data-behind="${one.id}"]`)
  await page.waitFor(async () => (await page.path()) === `/release/${id}/song/${one.id}` && (await count('[data-behind-parts] [data-open="yes"]')) === 2, { timeout: 20000 })
  check('behind the song: the story can be read', (await textOf('[data-behind-parts] [data-extra-note]')) === 'It started on a bus.', await textOf('[data-behind-parts]'))
  check('the demo can be played', await page.waitFor(async () => ((await attr('[data-behind-parts] [data-extra-audio]', 'src')) ?? '').includes(`/extras/${extraIds.demo}/audio-cccccccc.mp3`), { timeout: 20000 }), show(await attr('[data-behind-parts] [data-extra-audio]', 'src')))
  check('the style is still locked', (await lockedWords('[data-behind-parts]')) === 'Bars look Visualizer style Locked', await lockedWords('[data-behind-parts]'))
  await page.shot('unlocks-7-behind-open')
  await page.reload()
  await page.waitFor(async () => (await count('[data-behind-parts] [data-open="yes"]')) === 2, { timeout: 25000 })
  await page.sleep(1200)
  check('what was revealed once is not revealed again', !(await exists(REVEAL)))

  // --- Opened by hand ---------------------------------------------------------------------------
  const byHand = await api.from('manual_unlocks').insert({ extra_id: extraIds.style, user_id: keen.id })
  if (byHand.error) throw new Error(`Could not open an extra by hand: ${byHand.error.message}`)
  await page.goto(`/release/${id}`)
  check('what the admin opens by hand is revealed the next time the friend looks', await page.waitFor(async () => (await attr(REVEAL, 'data-unlock-reveal')) === '1' && (await textOf(`${REVEAL} li`)) === 'A new visualizer style Bars look', { timeout: 30000 }), await textOf(REVEAL))
  await page.click('See it', { within: REVEAL })
  check('"See it" goes to the song it belongs to', await page.waitFor(async () => (await page.path()) === `/release/${id}/song/${one.id}` && !(await exists(REVEAL)), { timeout: 20000 }), await page.path())
  check('where it says what it changes', await page.waitFor(async () => (await textOf('[data-behind-parts]')).includes('Now Playing shows this song with the Bars visualizer.')), await textOf('[data-behind-parts]'))

  // --- The other friend -------------------------------------------------------------------------
  check('the friend who has not listened still has two tracks', (await tracksOf(fresh)) === 'One, Two', await tracksOf(fresh))
  check('and gets only what the goal opened for everyone', (await given(fresh)) === 'Bars look locked, First demo locked 0/2, In the studio open 2/2, One more locked 0/1, Thank you open, The story locked 0/1', await given(fresh))

  // --- The admin stops hiding the track ---------------------------------------------------------
  await logOut()
  await logInAs(admin)
  await openSongPage()
  await page.click('Stop hiding it')
  check('stopping asks first', (await page.waitText('Show this track to everyone?')) && (await flagOf(three)) === true)
  await page.click('Yes, show it')
  check('then the track is an ordinary one again and its rule is gone', await page.waitFor(async () => (await attr('[data-song-hidden]', 'data-song-hidden')) === 'no' && (await flagOf(three)) === false && (await hiddenRule()) === null, { timeout: 20000 }), show(await hiddenRule()))
  check('every friend has it', (await tracksOf(fresh)) === 'One, Two, Three' && !(await given(fresh)).includes('One more'), `${await tracksOf(fresh)} / ${await given(fresh)}`)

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
