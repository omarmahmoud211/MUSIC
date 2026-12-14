// Screen check for step 4.3: ticket stubs and the profile shelf. A throwaway
// admin has a throwaway single (out for three throwaway friends, with an
// extra that opens when it is completed) and a throwaway EP with credits
// (out for two of them). One friend completes the single through the server.
// Another plays it for real: the stub prints and turns over, then what the
// listen unlocked is revealed. The check then looks at the friend's own
// profile, the shelves of the others, the order after an EP (end credits
// first, then the stub), and what each person is shown of a shelf.
//
// The releases go out to the throwaway friends only, so no real friend ever
// sees them. Everything is deleted at the end.
//
// Run it with the other screen checks:   npm run screens:check
// or alone:   node --env-file=.env.local supabase/checks/stubs_screens.mjs [address of the app]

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
const singleTitle = `${CHECK_LABEL}: stub single`
const epTitle = `${CHECK_LABEL}: stub EP`
const { check, finish } = reporter()
const show = (value) => JSON.stringify(value)

try {
  await fetch(baseUrl)
} catch {
  console.error(`Nothing answers at ${baseUrl}. Start the app first:  npm run dev`)
  process.exit(1)
}

const folder = mkdtempSync(join(tmpdir(), 'music-stubs-'))
const coverFile = join(folder, 'cover.png')
writePng(coverFile, 600, 600, (x, y) => hexToRgb((x - 300) ** 2 + (y - 300) ** 2 < 200 ** 2 ? '#ffb703' : '#023047'))
const PALETTE = ['#023047', '#ffb703', '#8ecae6', '#219ebc', '#fb8500']

const SONG_MS = Math.round(TEST_SONG_SECONDS * 1000)
const WHOLE = new Array(100).fill(1)
const NONE = new Array(100).fill(0)
const song = (title) => ({ title, id: randomUUID(), versionId: randomUUID() })
const SINGLE = song('Only')
const EP = [song('First'), song('Last')]
const REVEAL = '[data-stub-reveal]'
const CREDITS = '[data-end-credits]'
const UNLOCK = '[data-unlock-reveal]'
const STUB = 'main [data-stub]'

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
  const [first, second, third] = await Promise.all(people.map(async (person) => ({ ...person, ...(await logIn(person.username, person.password)) })))
  await removeCheckReleases(api)
  const bucket = api.storage.from('media')
  const cover = new Blob([readFileSync(coverFile)], { type: 'image/png' })

  // --- A single for three friends and an EP for two of them -----------------------------------
  const setUp = []
  const makeRelease = async (title, type, songs, audience) => {
    const made = await api.from('releases').insert({ title, type }).select().single()
    if (made.error) throw new Error(`Could not start a release: ${made.error.message}`)
    const id = made.data.id
    setUp.push(
      await api.from('releases').update({ audience_mode: 'selected' }).eq('id', id),
      await api.from('release_audience').insert(audience.map((person) => ({ release_id: id, user_id: person.id }))),
      ...(await Promise.all(['cover.jpg', 'cover_blur.jpg'].map((name) => bucket.upload(`releases/${id}/${name}`, cover, { contentType: 'image/png', cacheControl: '3600', upsert: true })))),
      await api.from('releases').update({ cover_path: `releases/${id}/cover.jpg`, cover_blur_path: `releases/${id}/cover_blur.jpg`, palette: PALETTE }).eq('id', id),
    )
    for (const one of songs) {
      const place = `songs/${one.id}/${one.versionId}`
      setUp.push(
        await bucket.upload(`${place}/audio.mp3`, new Blob([testSong()], { type: 'audio/mpeg' }), { contentType: 'audio/mpeg', cacheControl: '31536000' }),
        await bucket.upload(`${place}/analysis.json`, new Blob(['{}'], { type: 'application/json' }), { contentType: 'application/json', cacheControl: '31536000' }),
        await api.rpc('add_track', { p_release_id: id, p_song_id: one.id, p_version_id: one.versionId, p_title: one.title, p_duration_ms: SONG_MS }),
      )
    }
    return id
  }
  const singleId = await makeRelease(singleTitle, 'single', [SINGLE], [first, second, third])
  const epId = await makeRelease(epTitle, 'ep', EP, [first, second])
  setUp.push(
    await api.from('credits').insert([{ release_id: epId, role: 'Producer', name: 'Check Producer', position: 1 }]),
    // Opens for whoever completes the single: it must wait for the stub.
    await api.from('extras').insert({ release_id: singleId, kind: 'note', title: 'For finishers', body: 'You made it.', position: 1, rule_type: 'release_complete', rule_release_id: singleId, show_when_locked: true }),
    await api.rpc('publish_release', { p_release_id: singleId }),
    await api.rpc('publish_release', { p_release_id: epId }),
  )
  const problem = setUp.find((answer) => answer.error)?.error
  if (problem) throw new Error(`Could not make the releases: ${problem.message}`)
  // The friends have seen the tours: this check is about what comes after a listen.
  for (const person of [first, second, third]) {
    await person.client.rpc('see_tour', { p_release_id: singleId })
    if (person !== third) await person.client.rpc('see_tour', { p_release_id: epId })
  }

  // --- Helpers --------------------------------------------------------------------------------
  // One whole listen of a song, reported the way the app does.
  const hear = async (person, releaseId, one) => {
    const session = randomUUID()
    for (const ending of [false, true]) {
      const { error } = await person.client.rpc('report_listen', {
        p_session_id: session,
        p_song_id: one.id,
        p_version_id: one.versionId,
        p_release_id: releaseId,
        p_heard_ms: ending ? SONG_MS : 0,
        p_buckets: ending ? WHOLE : NONE,
        p_exit_ms: ending ? SONG_MS : 0,
        p_end_reason: ending ? 'finished' : null,
      })
      if (error) throw new Error(`Could not report a listen: ${error.message}`)
    }
  }
  // The shelf of a person as somebody is given it by the server.
  const shelfOf = async (asker, person) => {
    const { data, error } = await asker.client.rpc('stub_shelf', { p_user_id: person.id })
    if (error) return `refused ${error.code}`
    const name = (releaseId) => (releaseId === singleId ? 'single' : releaseId === epId ? 'EP' : 'another')
    return (
      data
        .map((row) => `${name(row.release_id)} #${row.listener_number} of ${row.listeners}`)
        .sort()
        .join(', ') || 'none'
    )
  }

  page = await openBrowser(baseUrl, { overlays: true, stubs: true })
  const tidy = (text) => text.replace(/\s+/g, ' ').trim()
  const exists = (selector) => page.js(`Boolean(document.querySelector(${show(selector)}))`)
  const textOf = async (selector) => tidy(await page.js(`document.querySelector(${show(selector)})?.innerText ?? ''`))
  const textsOf = async (selector) => (await page.js(`[...document.querySelectorAll(${show(selector)})].map((item) => item.innerText)`)).map(tidy)
  const attr = (selector, name) => page.js(`document.querySelector(${show(selector)})?.getAttribute(${show(name)}) ?? null`)
  const fitsScreen = () =>
    page.js(`document.documentElement.scrollWidth <= window.innerWidth + 1 &&
      [...document.querySelectorAll('#root *')].every((item) => item.closest('[aria-hidden="true"]') || item.closest('.sr-only') || item.closest('[data-stub]') || item.getClientRects().length === 0 || item.getBoundingClientRect().right <= window.innerWidth + 1)`)
  // Whether a stub shows its front (the cover side) or its back (the number side), as the eye sees it.
  const faceUp = (selector) =>
    page.js(`(() => { const card = document.querySelector(${show(selector)}); if (!card) return 'none'
      const [front, back] = card.querySelectorAll('.stub-face'); const turn = new DOMMatrix(getComputedStyle(card.querySelector('.stub-flip')).transform)
      return turn.m11 < 0 ? (back ? 'back' : 'none') : (front ? 'front' : 'none') })()`)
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
  const openProfile = async (path, username) => {
    await page.goto(path)
    if (!(await page.waitFor(async () => (await attr('main [data-profile]', 'data-profile')) === username && (await attr('main [data-shelf]', 'data-shelf')) !== 'loading', { timeout: 25000 }))) {
      throw new Error(`The profile of ${username} did not open. The page shows: ${await page.text()}`)
    }
  }
  const openRelease = async (releaseId) => {
    await page.goto(`/release/${releaseId}`)
    if (!(await page.waitFor(() => exists('li[data-track] > button'), { timeout: 25000 }))) throw new Error(`The release page did not open. It shows: ${await page.text()}`)
  }

  // --- Before anybody has finished anything ----------------------------------------------------
  check('nobody starts with a stub', (await shelfOf(first, first)) === 'none' && (await shelfOf(second, first)) === 'none', await shelfOf(first, first))
  await hear(second, singleId, SINGLE)
  check('the friend who completes the single first is listener #1 of the three it is out for', (await shelfOf(second, second)) === 'single #1 of 3', await shelfOf(second, second))

  // --- A friend's own profile, with an empty shelf ----------------------------------------------
  await logInAs(first)
  await page.openAccount()
  check('the account menu leads to the profile', await page.has('Your profile'))
  await page.click('Your profile')
  check('the profile opens', await page.waitFor(async () => (await page.path()) === '/profile' && (await attr('main [data-profile]', 'data-profile')) === first.username && (await attr('main [data-shelf]', 'data-shelf')) === '0', { timeout: 25000 }), await page.path())
  check('it shows who they are', (await textOf('main [data-profile]')).includes(`@${first.username}`) && (await page.has('Change name and face')))
  check('an empty shelf says how a stub is earned', (await textOf('main [data-shelf-empty]')) === 'Hear every track of a release in full and its ticket stub prints here.', await textOf('main [data-shelf]'))
  check('the others are listed, and not the person themselves', (await exists(`main a[data-person="${second.username}"]`)) && (await exists(`main a[data-person="${third.username}"]`)) && !(await exists(`main a[data-person="${first.username}"]`)))
  check('an empty profile fits a phone screen', await fitsScreen())

  // --- The friend plays the single: the stub prints -------------------------------------------
  await openRelease(singleId)
  check('no stub is mentioned on a release that is not completed', !(await exists('main [data-stub-chip]')))
  await page.clickSelector(`li[data-track="${SINGLE.id}"] > button`)
  check('hearing the single in full prints its stub', await page.waitFor(() => exists(REVEAL), { timeout: 40000 }), await shelfOf(first, first))
  check('the stub comes out cover side up', (await faceUp(`${REVEAL} [data-stub]`)) === 'front' && (await attr(`${REVEAL} [data-stub]`, 'data-turned')) === 'no', await faceUp(`${REVEAL} [data-stub]`))
  check('what the listen unlocked waits behind the stub', !(await exists(UNLOCK)))
  check('then it turns over by itself to show the number', await page.waitFor(async () => (await attr(`${REVEAL} [data-stub]`, 'data-turned')) === 'yes', { timeout: 8000 }))
  await page.sleep(1100)
  check('number side up: listener #2 of 3', (await faceUp(`${REVEAL} [data-stub]`)) === 'back' && (await textOf(`${REVEAL} .stub-back .stub-top`)) === 'Listener #2 of 3', await textOf(`${REVEAL} .stub-back .stub-top`))
  check('the reveal says it in words', (await textOf(`${REVEAL} h2`)) === 'Listener #2 of 3' && (await textOf(REVEAL)).includes('You heard all of it. Your ticket stub is on your shelf.'), await textOf(REVEAL))
  check('the stub carries the title and the name', (await textOf(`${REVEAL} .stub-back .stub-foot`)).startsWith(singleTitle) && (await textOf(`${REVEAL} .stub-back .stub-foot`)).includes(first.username), await textOf(`${REVEAL} .stub-back .stub-foot`))
  check('the stub reveal fits a phone screen', await page.js(`[...document.querySelectorAll(${show(`${REVEAL} [data-stub], ${REVEAL} button, ${REVEAL} h2`)})].every((item) => { const box = item.getBoundingClientRect(); return box.left >= -1 && box.right <= window.innerWidth + 1 && box.top >= -1 })`))
  await page.shot('stubs-1-reveal')
  await page.clickSelector(`${REVEAL} [data-stub]`)
  check('a tap turns the stub back over', await page.waitFor(async () => (await attr(`${REVEAL} [data-stub]`, 'data-turned')) === 'no'))
  await page.sleep(900)
  await page.shot('stubs-2-reveal-front')
  check('the server says the same', (await shelfOf(first, first)) === 'single #2 of 3', await shelfOf(first, first))
  await page.clickSelector(`${REVEAL} [data-stub-close]`)
  check('once the stub is put away, what the listen unlocked is revealed', await page.waitFor(async () => !(await exists(REVEAL)) && (await textOf(`${UNLOCK} li`)) === 'A note For finishers', { timeout: 20000 }), await textOf(UNLOCK))
  await page.click('Later', { within: UNLOCK })
  await page.waitFor(async () => !(await exists(UNLOCK)))
  check('the release page now points to the stub', await page.waitFor(async () => (await textOf('main [data-stub-chip]')) === 'Your ticket stub #2'), await textOf('main [data-stub-chip]'))
  await page.clickSelector('main [data-stub-chip]')

  // --- The shelf ----------------------------------------------------------------------------------
  check('it leads to the shelf, which holds one stub', await page.waitFor(async () => (await page.path()) === '/profile' && (await attr('main [data-shelf]', 'data-shelf')) === '1', { timeout: 25000 }), await page.path())
  check('the stub on the shelf: the title, whose it is, the day and the number', (await textOf(`${STUB} .stub-face`)).startsWith(singleTitle) && (await textOf(`${STUB} .stub-face`)).includes(first.username) && (await textOf(`${STUB} [data-stub-number]`)) === '#2' && /\b20\d\d\b/.test(await textOf(`${STUB} .stub-face`)), await textOf(`${STUB} .stub-face`))
  check('it shows the cover', await page.waitFor(() => page.js(`(() => { const image = document.querySelector(${show(`${STUB} .stub-face img`)}); return Boolean(image && image.complete && image.naturalWidth > 0) })()`), { timeout: 30000 }))
  check('it lies cover side up', (await faceUp(STUB)) === 'front')
  await page.shot('stubs-3-shelf')
  await page.clickSelector(STUB)
  await page.sleep(1100)
  check('a tap turns it over to the number', (await attr(STUB, 'data-turned')) === 'yes' && (await faceUp(STUB)) === 'back' && (await textOf(`${STUB} .stub-back .stub-top`)) === 'Listener #2 of 3', await textOf(`${STUB} .stub-back .stub-top`))
  check('the shelf fits a phone screen', await fitsScreen())
  await page.shot('stubs-4-shelf-turned')
  await page.click('Open the release')
  check('"Open the release" under a turned stub goes to its release', await page.waitFor(async () => (await page.path()) === `/release/${singleId}`, { timeout: 20000 }), await page.path())

  // --- The EP: end credits first, then the stub ---------------------------------------------------
  await hear(first, epId, EP[0])
  await openRelease(epId)
  await page.clickSelector(`li[data-track="${EP[1].id}"] > button`)
  check('completing the EP rolls its end credits', await page.waitFor(() => exists(CREDITS), { timeout: 40000 }))
  await page.sleep(1500)
  check('the stub waits for the credits', !(await exists(REVEAL)) && (await exists(CREDITS)))
  await page.clickSelector('[data-credits-close]')
  check('and prints once they are closed', await page.waitFor(async () => !(await exists(CREDITS)) && (await exists(REVEAL)), { timeout: 20000 }))
  check('the first to finish is told so', await page.waitFor(async () => (await textOf(`${REVEAL} h2`)) === 'Listener #1 of 2') && (await textOf(REVEAL)).includes('You were the first to hear all of it.'), await textOf(REVEAL))
  await page.click('See your shelf', { within: REVEAL })
  check('"See your shelf" goes to the profile, with two stubs, the newest first', await page.waitFor(async () => (await page.path()) === '/profile' && !(await exists(REVEAL)) && (await attr('main [data-shelf]', 'data-shelf')) === '2', { timeout: 25000 }) && (await textsOf(`${STUB} [data-stub-number]`)).join(' ') === '#1 #2', (await textsOf(`${STUB} [data-stub-number]`)).join(' '))
  check('the count says so', (await textOf('main [data-shelf]')).includes('2 stubs'))
  await page.reload()
  await page.waitFor(async () => (await attr('main [data-shelf]', 'data-shelf')) === '2', { timeout: 25000 })
  await page.sleep(1500)
  check('nothing prints twice', !(await exists(REVEAL)) && !(await exists(CREDITS)) && !(await exists(UNLOCK)))

  // --- The shelves of the others ----------------------------------------------------------------
  await page.clickSelector(`main a[data-person="${second.username}"]`)
  check('a friend in the list opens their profile', await page.waitFor(async () => (await page.path()) === `/friend/${second.username}` && (await attr('main [data-profile]', 'data-profile')) === second.username && (await attr('main [data-shelf]', 'data-shelf')) === '1', { timeout: 25000 }), await page.path())
  check('with their stub and their number', (await textOf(`${STUB} [data-stub-number]`)) === '#1' && (await textOf(`${STUB} .stub-face`)).includes(second.username), await textOf(`${STUB} .stub-face`))
  check('there is nothing to change on a friend\'s profile', !(await page.has('Change name and face')) && (await page.has('Back to your profile')))
  await openProfile(`/friend/${third.username}`, third.username)
  check('a friend who has finished nothing has an empty shelf that says so', (await textOf('main [data-shelf-empty]')).endsWith('has not finished a release yet.'), await textOf('main [data-shelf]'))
  await page.goto('/friend/nobody_by_this_name')
  check('a name nobody has says so', await page.waitText('Nobody here by that name'))

  // --- What each person is shown of a shelf ---------------------------------------------------
  check('the server: both stubs for the friend themselves', (await shelfOf(first, first)) === 'EP #1 of 2, single #2 of 3', await shelfOf(first, first))
  check('the friend the EP is out for sees both', (await shelfOf(second, first)) === 'EP #1 of 2, single #2 of 3', await shelfOf(second, first))
  check('the friend it is not out for sees only the single', (await shelfOf(third, first)) === 'single #2 of 3', await shelfOf(third, first))
  await logOut()
  await logInAs(third)
  await openProfile(`/friend/${first.username}`, first.username)
  check('and on the screen too: one stub, and no word of the EP', (await attr('main [data-shelf]', 'data-shelf')) === '1' && !(await page.text()).includes(epTitle), await textOf('main [data-shelf]'))

  // --- The admin ------------------------------------------------------------------------------
  await logOut()
  await logInAs(admin)
  await openProfile(`/friend/${first.username}`, first.username)
  check('the admin sees a friend\'s whole shelf', (await attr('main [data-shelf]', 'data-shelf')) === '2')
  await openProfile('/profile', admin.username)
  check('his own profile says that stubs are for friends', (await textOf('main [data-shelf-empty]')).startsWith('Ticket stubs are for your friends'), await textOf('main [data-shelf]'))

  check('no errors in the browser console', page.errors.length === 0, page.errors.join(' | '))
} catch (error) {
  check('the check ran to the end', false, error instanceof Error ? error.message : String(error))
} finally {
  try {
    if (api) {
      const left = await removeCheckReleases(api)
      check('the throwaway releases, their songs and their files are deleted', left.releases + left.songs + left.files === 0, show(left))
    }
  } catch (error) {
    check('the throwaway releases, their songs and their files are deleted', false, String(error))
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
