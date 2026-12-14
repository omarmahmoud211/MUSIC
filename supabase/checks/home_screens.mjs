// Screen check for step 1.6: drives a hidden browser through the Look and
// Publish steps of the release wizard, and through Home and the release page
// as a friend sees them. It makes a real release on screen (a cover, two
// songs), picks colors, publishes it, looks at what a friend gets (the newest
// release on top, the page in the colors of the cover, tracks and credits),
// goes from one release to another to see the colors fade, and takes the
// release back again.
//
// It uses throwaway accounts and throwaway releases on the real project. The
// releases go out to the throwaway friend only, so no real friend ever sees
// them. Everything is deleted at the end.
//
// Run it with the other screen checks:   npm run screens:check
// or alone:   node --env-file=.env.local supabase/checks/home_screens.mjs [address of the app]

import { randomUUID } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { hexToRgb, isHex } from '../../src/lib/color.ts'
import { buildTheme, contrast, DEFAULT_THEME, luminance, READABLE, themeVariables } from '../../src/lib/theme.ts'
import { logIn, makeAccount, removeCheckReleases, reporter } from './lib/api.mjs'
import { openBrowser } from './lib/browser.mjs'
import { writePng } from './lib/png.mjs'
import { testSong } from './lib/songs.mjs'
import { CHECK_LABEL, removeCheckData } from './lib/sql.mjs'

const baseUrl = process.argv[2] ?? 'http://localhost:5173'
const title = `${CHECK_LABEL}: home test`
const olderTitle = `${CHECK_LABEL}: older single`
const draftTitle = `${CHECK_LABEL}: home draft`
const { check, finish } = reporter()
const show = (value) => JSON.stringify(value)

try {
  await fetch(baseUrl)
} catch {
  console.error(`Nothing answers at ${baseUrl}. Start the app first:  npm run dev`)
  process.exit(1)
}

// --- Test files ----------------------------------------------------------------
const folder = mkdtempSync(join(tmpdir(), 'music-home-'))
// A cover that is mostly dark red, with teal, a pale corner and an orange square.
const coverFile = join(folder, 'cover.png')
writePng(coverFile, 800, 800, (x, y) => {
  if (y < 480) return hexToRgb('#8f1d21')
  if (x >= 560 && y >= 620) return hexToRgb('#f4a261')
  return hexToRgb(x < 400 ? '#0b7a75' : '#f1e9da')
})
// The cover of the older release: blues.
const blueFile = join(folder, 'blue.png')
writePng(blueFile, 400, 400, (x, y) => hexToRgb(y < 260 ? '#12309e' : x < 200 ? '#060d2e' : '#8aa0ee'))
const BLUES = ['#12309e', '#0a1a5c', '#060d2e', '#2f55d4', '#8aa0ee']
const song = testSong()
const songFiles = ['01 - Opening.mp3', '02 - Closing.mp3'].map((name) => {
  const path = join(folder, name)
  writeFileSync(path, song)
  return path
})

const ROWS = 'ol[aria-label="Tracks"] > li'
const PICKED = '#ffd166'
const TOO_DARK = '#1a0505'
const LIGHT = '#f5efe6'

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

  page = await openBrowser(baseUrl)
  const logInOnScreen = async (person) => {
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
  // Nothing sticks out to the right: not the page, and nothing inside a part
  // of the page that scrolls by itself.
  const fitsScreen = () =>
    page.js(`document.documentElement.scrollWidth <= window.innerWidth + 1 &&
      [...document.querySelectorAll('#root *')].every((item) => item.getClientRects().length === 0 || item.getBoundingClientRect().right <= window.innerWidth + 1)`)
  const heading = () => page.js(`document.querySelector('h1')?.innerText ?? ''`)
  const textOf = (selector) => page.js(`document.querySelector(${show(selector)})?.innerText ?? ''`)

  // The seven page colors as an element has them right now, as "#rrggbb".
  const colorsOf = (finder) =>
    page.js(`(() => {
      const el = ${finder}
      if (!el) return null
      const style = getComputedStyle(el)
      const hex = (value) => {
        const parts = value.match(/rgba?\\(\\s*(\\d+)[,\\s]+(\\d+)[,\\s]+(\\d+)/)
        return parts ? '#' + [1, 2, 3].map((k) => Number(parts[k]).toString(16).padStart(2, '0')).join('') : value.trim().toLowerCase()
      }
      const colors = {}
      for (const name of ['--page', '--page-deep', '--surface', '--ink', '--muted', '--accent', '--on-accent']) colors[name] = hex(style.getPropertyValue(name))
      return colors
    })()`)
  const pageColors = () => colorsOf('document.documentElement')
  const previewColors = () => colorsOf(`document.querySelector('[data-preview]')`)
  const barColor = () => page.js(`document.querySelector('meta[name="theme-color"]')?.getAttribute('content') ?? ''`)
  // Waits until the page has (faded to) these colors.
  const pageBecomes = (theme) => page.waitFor(async () => show(await pageColors()) === show(themeVariables(theme)), { timeout: 8000 })
  const readable = (colors) =>
    ['--ink', '--muted', '--accent'].every((name) => ['--page', '--page-deep', '--surface'].every((under) => contrast(colors[name], colors[under]) >= READABLE)) &&
    contrast(colors['--on-accent'], colors['--accent']) >= READABLE

  // --- What the server has -------------------------------------------------------
  let id = ''
  const saved = async (releaseId = id) => {
    const { data, error } = await api.from('releases').select('title, type, status, release_at, palette, theme, cover_path').eq('id', releaseId).single()
    if (error) throw new Error(`Could not read the release: ${error.message}`)
    return data
  }
  const friendSees = async () => {
    const { data, error } = await friendLogin.client.from('releases').select('id, title')
    if (error) throw new Error(`Could not read the friend's releases: ${error.message}`)
    return data
  }
  // A release made without the screen. Only the throwaway friend is in its audience.
  const onlyForTheFriend = async (releaseId) => {
    const mode = await api.from('releases').update({ audience_mode: 'selected' }).eq('id', releaseId).select().single()
    const chosen = await api.from('release_audience').insert({ release_id: releaseId, user_id: friendLogin.id })
    if (mode.error || chosen.error) throw new Error(`Could not set the audience: ${(mode.error ?? chosen.error).message}`)
  }
  const makeRelease = async (name, type) => {
    const made = await api.from('releases').insert({ title: name, type }).select().single()
    if (made.error) throw new Error(`Could not start a release: ${made.error.message}`)
    await onlyForTheFriend(made.data.id)
    return made.data.id
  }
  const addTrack = async (releaseId, songTitle) => {
    const songId = randomUUID()
    const versionId = randomUUID()
    const place = `songs/${songId}/${versionId}`
    const up = await Promise.all([
      bucket.upload(`${place}/audio.mp3`, new Blob([song], { type: 'audio/mpeg' }), { contentType: 'audio/mpeg', cacheControl: '31536000' }),
      bucket.upload(`${place}/analysis.json`, new Blob(['{}'], { type: 'application/json' }), { contentType: 'application/json', cacheControl: '31536000' }),
    ])
    const added = await api.rpc('add_track', { p_release_id: releaseId, p_song_id: songId, p_version_id: versionId, p_title: songTitle, p_duration_ms: 187000 })
    const failed = up.find((answer) => answer.error)?.error ?? added.error
    if (failed) throw new Error(`Could not add a track: ${failed.message}`)
    return songId
  }

  // --- A friend's first page, before anything is out ---------------------------------
  const alreadyOut = (await friendSees()).length
  await logInOnScreen(friend)
  if (alreadyOut === 0) {
    check('with nothing out yet, Home says so', (await page.waitText('Nothing out yet')) && (await heading()) === 'Nothing out yet', await page.text())
    check('and keeps the colors of the app', show(await pageColors()) === show(themeVariables(DEFAULT_THEME)) && (await barColor()) === DEFAULT_THEME.background, show([await pageColors(), await barColor()]))
  } else {
    console.log(`note the throwaway friend already sees ${alreadyOut} real release(s), so the empty Home was not looked at`)
  }
  check('the top of the page has the name of the app and the account button', (await textOf('header a')) === 'MUSIC' && (await page.account()) === friend.username, await textOf('header'))
  check('the account menu is closed until it is tapped', !(await page.has('Log out')))
  await page.openAccount()
  const menu = await textOf('[role="menu"]')
  check('tapped, it shows who is logged in and Log out, and no admin panel for a friend', menu.includes(`@${friend.username}`) && menu.includes('Log out') && !menu.includes('admin'), menu)
  await page.shot('home-1-empty-menu-phone')
  await page.clickSelector('header a')
  check('a tap somewhere else closes the menu', await page.waitFor(async () => !(await page.has('Log out'))))
  check('the empty Home fits a phone screen', await fitsScreen())
  await logOut()

  // --- The admin starts a release; Publish says what is missing ---------------------------
  await logInOnScreen(admin)
  await page.openAccount()
  check('the admin has the admin panel in the account menu', (await textOf('[role="menu"]')).includes('· admin') && (await page.has('Open the admin panel')), await textOf('[role="menu"]'))
  await page.goto('/admin/releases')
  await page.need('New release')
  await page.click('New release')
  await page.waitFor(async () => /^\/admin\/releases\/[0-9a-f-]{36}$/.test(await page.path()))
  id = (await page.path()).split('/').pop()
  await page.need('No cover yet')
  const steps = await page.js(`[...document.querySelectorAll('nav[aria-label="Steps of this release"] a')].map((link) => link.innerText).join(' | ')`)
  check('the wizard has its seven steps', steps === 'Basics | Tracks | Look | Extras | Audience | Preview | Publish', steps)
  check('the steps fit a phone screen, in two rows', await fitsScreen())

  await page.click('Publish')
  await page.need('Publish now')
  const needs = () => page.js(`[...document.querySelectorAll('[data-need]')].map((item) => item.dataset.need + ':' + item.dataset.ok).join(' ')`)
  const canPublish = () => page.js(`[...document.querySelectorAll('button')].some((button) => button.innerText.trim() === 'Publish now' && !button.disabled)`)
  check('a fresh release cannot be published: it has no title, no cover and no track', (await page.waitFor(async () => (await needs()) === 'title:false cover:false tracks:false')) && !(await canPublish()), await needs())
  await page.shot('home-2-publish-missing-phone')
  await page.click('Add one in Basics')
  await page.need('No cover yet')
  await page.type('input[name="title"]', title)
  await page.waitFor(async () => (await heading()) === title)
  await page.setFiles('input[name="cover"]', [coverFile])
  const swatches = () => page.js(`[...document.querySelectorAll('ul[aria-label="Colors from the cover"] li')].map((item) => item.title)`)
  if (!(await page.waitFor(async () => (await swatches()).length === 5, { timeout: 40000 }))) throw new Error(`The cover was not saved. The page shows: ${await page.text()}`)
  await page.click('Publish')
  check('with a title and a cover, only the track is missing', (await page.waitFor(async () => (await needs()) === 'title:true cover:true tracks:false')) && !(await canPublish()), await needs())

  await page.click('Add songs in Tracks')
  await page.need('No tracks yet')
  await page.setFiles('input[name="songs"]', songFiles)
  const rowCount = () => page.js(`document.querySelectorAll(${show(ROWS)}).length`)
  const jobsLeft = () => page.js(`document.querySelectorAll('ul[aria-label="Songs being added"] > li').length`)
  if (!(await page.waitFor(async () => (await rowCount()) === 2 && (await jobsLeft()) === 0, { timeout: 90000 }))) throw new Error(`The songs were not added. The page shows: ${await page.text()}`)
  // The rest of what a finished release has, set without the screen (the
  // Tracks screen check looks at those screens): a featured artist, credits,
  // and an audience of one, the throwaway friend.
  const tracks = (await api.from('release_tracks').select('position, song_id').eq('release_id', id).order('position')).data ?? []
  const [opening, closing] = tracks.map((track) => track.song_id)
  const extras = await Promise.all([
    api.from('songs').update({ features: ['A Guest', 'Another'] }).eq('id', closing),
    api.from('credits').insert([
      { release_id: id, role: 'Producer', name: 'Check Producer', position: 1 },
      { release_id: id, role: 'Producer', name: 'Second Producer', position: 2 },
      { release_id: id, role: 'Cover art', name: 'A Painter', position: 3 },
      { song_id: opening, role: 'Writer', name: 'Check Writer', position: 1 },
    ]),
  ])
  if (extras.some((answer) => answer.error)) throw new Error(`Could not add features and credits: ${show(extras.map((answer) => answer.error?.message))}`)
  await onlyForTheFriend(id)

  // --- The Look step ------------------------------------------------------------------
  await page.click('Next: Look')
  check('Tracks leads on to the Look step', (await page.waitFor(async () => (await page.path()) === `/admin/releases/${id}/look`)) && (await page.waitText('Preview')), await page.path())
  const palette = (await saved()).palette
  const auto = buildTheme(palette)
  check('the step shows the five colors of the cover', show(await swatches()) === show(palette) && palette.every(isHex), show(await swatches()))
  check('the preview is in the colors made from the cover', show(await previewColors()) === show(themeVariables(auto)), show([await previewColors(), themeVariables(auto)]))
  check('those colors are a dark page with words that can be read', luminance(auto.background) < 0.12 && readable(await previewColors()), show(await previewColors()))
  const pickText = (key) => textOf(`[data-pick="${key}"]`)
  check('nothing is picked yet: all three follow the cover', (await Promise.all(['background', 'accent', 'text'].map(pickText))).every((text) => text.includes('From the cover') && !text.includes('Follow the cover')))
  await page.shot('home-3-look-auto-phone')

  const setColor = (key, hex) =>
    page.js(`(() => {
      const box = document.querySelector('input[name="pick-${key}"]')
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(box, ${show(hex)})
      box.dispatchEvent(new Event('input', { bubbles: true }))
      box.dispatchEvent(new Event('change', { bubbles: true }))
    })()`)
  const savedPicks = async (wanted) => page.waitFor(async () => show((await saved()).theme) === show(wanted))

  await setColor('accent', PICKED)
  check('a picked accent shows in the preview at once', await page.waitFor(async () => (await previewColors())['--accent'] === PICKED), show(await previewColors()))
  check('and saves by itself', await savedPicks({ accent: PICKED }), show((await saved()).theme))
  check('the step names the pick and offers to follow the cover again', (await pickText('accent')).includes(`Your pick: ${PICKED}`) && (await pickText('accent')).includes('Follow the cover'), await pickText('accent'))

  await setColor('accent', TOO_DARK)
  const nudged = buildTheme(palette, { accent: TOO_DARK })
  check(
    'an accent too dark to read is shown lighter, and the step says so',
    (await page.waitFor(async () => (await previewColors())['--accent'] === nudged.accent)) && nudged.accent !== TOO_DARK && (await pickText('accent')).includes('could not be read') && readable(await previewColors()),
    show([await previewColors(), nudged.accent, await pickText('accent')]),
  )
  check('what is saved is the color as it was picked', await savedPicks({ accent: TOO_DARK }), show((await saved()).theme))

  await setColor('background', LIGHT)
  const onLight = buildTheme(palette, { background: LIGHT, accent: TOO_DARK })
  check(
    'on a picked light background the words turn dark, and the dark accent is used as picked',
    (await page.waitFor(async () => show(await previewColors()) === show(themeVariables(onLight)))) && onLight.background === LIGHT && onLight.accent === TOO_DARK && luminance(onLight.text) < 0.1 && readable(await previewColors()),
    show([await previewColors(), themeVariables(onLight)]),
  )
  await page.shot('home-4-look-light-phone')
  check('with two picks there is one button to undo both', await page.has('Follow the cover for all three'))
  await page.click('Follow the cover', { within: '[data-pick]', containing: 'Background' })
  check('Follow the cover drops one pick', (await savedPicks({ accent: TOO_DARK })) && (await previewColors())['--page'] === auto.background, show((await saved()).theme))
  await page.click('Follow the cover', { within: '[data-pick]', containing: 'Accent' })
  check('with no pick left, nothing is saved and the preview follows the cover again', (await savedPicks(null)) && show(await previewColors()) === show(themeVariables(auto)), show([(await saved()).theme, await textOf('section[aria-labelledby="look-heading"] > div'), await pickText('accent')]))

  await setColor('accent', PICKED)
  await savedPicks({ accent: PICKED })
  const theme = buildTheme(palette, { accent: PICKED })
  await page.reload()
  await page.need('Preview')
  check('after a reload the pick is still there', (await page.waitFor(async () => (await previewColors())?.['--accent'] === PICKED)) && (await pickText('accent')).includes(`Your pick: ${PICKED}`), await pickText('accent'))
  check('the Look step fits a phone screen', await fitsScreen())
  await page.setSize(1280, 800)
  await page.sleep(300)
  check('and a laptop screen', await fitsScreen())
  await page.shot('home-5-look-laptop')
  await page.setSize(390, 844, true)
  await page.sleep(300)

  // --- An older release, already out, and a draft ----------------------------------------
  const older = await makeRelease(olderTitle, 'single')
  const blue = new Blob([readFileSync(blueFile)], { type: 'image/png' })
  const olderCover = await Promise.all(
    ['cover.jpg', 'cover_blur.jpg'].map((name) => bucket.upload(`releases/${older}/${name}`, blue, { contentType: 'image/png', cacheControl: '3600', upsert: true })),
  )
  const olderSaved = await api
    .from('releases')
    .update({ cover_path: `releases/${older}/cover.jpg`, cover_blur_path: `releases/${older}/cover_blur.jpg`, palette: BLUES })
    .eq('id', older)
  await addTrack(older, 'Only one')
  const olderCredit = await api.from('credits').insert({ release_id: older, role: 'Producer', name: 'Nobody sees this here', position: 1 })
  const olderOut = await api.rpc('publish_release', { p_release_id: older })
  const olderProblem = olderCover.find((answer) => answer.error)?.error ?? olderSaved.error ?? olderCredit.error ?? olderOut.error
  if (olderProblem) throw new Error(`Could not make the older release: ${olderProblem.message}`)
  const olderTheme = buildTheme(BLUES)
  const draft = await makeRelease(draftTitle, 'single')

  // --- The Publish step -------------------------------------------------------------------
  await page.click('Next: Extras')
  check('Look leads on to the Extras step', await page.waitFor(async () => (await page.path()) === `/admin/releases/${id}/extras`), await page.path())
  await page.need('Next: Audience')
  await page.click('Next: Audience')
  check('and that to the Audience step', await page.waitFor(async () => (await page.path()) === `/admin/releases/${id}/audience`), await page.path())
  await page.need('Next: Preview')
  await page.click('Next: Preview')
  await page.waitFor(async () => (await page.path()) === `/admin/releases/${id}/preview`)
  await page.need('Next: Publish')
  await page.click('Next: Publish')
  check('and on, past Preview, to the Publish step', await page.waitFor(async () => (await page.path()) === `/admin/releases/${id}/publish`), await page.path())
  check('now nothing is missing and the button is awake', (await page.waitFor(async () => (await needs()) === 'title:true cover:true tracks:true')) && (await canPublish()) && (await page.text()).includes('It has 2 tracks'), await page.text())
  await page.click('Publish now')
  check('Publish now asks first', (await page.waitText('Each friend you ticked can open it from this moment')) && (await saved()).status === 'draft', await page.text())
  await page.shot('home-6-publish-ask-phone')
  await page.click('Cancel')
  check('Cancel leaves it a draft', (await page.waitFor(() => page.has('Publish now'))) && (await saved()).status === 'draft')
  await page.click('Publish now')
  await page.need('Yes, publish')
  const before = Date.now()
  await page.click('Yes, publish')
  check('Yes, publish puts it out', await page.waitText('This release is out. It came out on', { timeout: 20000 }), await page.text())
  let row = await saved()
  check('in the database it is live, from this moment', row.status === 'live' && Math.abs(new Date(row.release_at).getTime() - before) < 120_000, show(row))
  const chips = () => textOf('h1 + p')
  check('the top of the wizard says Live and that friends can see it', (await chips()).includes('Live') && (await chips()).includes('Friends can see it') && !(await page.has('Publish now')), await chips())
  await page.shot('home-7-published-phone')
  check('the Publish step fits a phone screen', await fitsScreen())

  await page.click('All releases')
  await page.need('New release')
  const card = (name) => page.js(`[...document.querySelectorAll('main li')].find((item) => item.innerText.includes(${show(name)}))?.innerText ?? ''`)
  check('the list shows it as live, out since today, and offers no Delete', (await page.waitFor(async () => (await card(title)).includes('out since'))) && (await card(title)).includes('Live') && (await card(title)).includes('EP · 2 tracks') && !(await card(title)).includes('Delete'), await card(title))
  check('a draft still says when it was started and can be deleted', (await card(draftTitle)).includes('started') && (await card(draftTitle)).includes('Delete'), await card(draftTitle))
  await logOut()

  // --- Home, as the friend sees it ---------------------------------------------------------
  await logInOnScreen(friend)
  check('the newest release is on top of Home, big', (await page.waitText('LATEST RELEASE')) && (await heading()) === title, await page.text())
  const hero = await textOf('section[aria-labelledby="newest-title"]')
  check('with what it is and when it came out', /2-track EP · \d{1,2} \w{3} \d{4}/.test(hero) && hero.includes('Open'), hero)
  check('Home takes the colors of that release, with the picked accent', (await pageBecomes(theme)) && theme.accent === PICKED, show([await pageColors(), themeVariables(theme)]))
  check('so does the bar above the page', (await barColor()) === theme.background, await barColor())
  check('the words can be read on those colors', readable(await pageColors()), show(await pageColors()))
  const pictureShown = (selector) => page.waitFor(() => page.js(`(() => { const img = document.querySelector(${show(selector)}); return Boolean(img && img.complete && img.naturalWidth > 0 && getComputedStyle(img).opacity === '1') })()`), { timeout: 20000 })
  check('the cover is shown', await pictureShown('section[aria-labelledby="newest-title"] img'))
  const grid = () => page.js(`[...document.querySelectorAll('section[aria-labelledby="all-heading"] li')].map((item) => item.innerText.replace(/\\s+/g, ' ').trim())`)
  const list = await grid()
  const at = (name) => list.findIndex((text) => text.includes(name))
  check('under it, all releases: the newest first, each with its type and year', at(title) === 0 && at(olderTitle) > 0 && /EP · \d{4}$/.test(list[at(title)]) && /Single · \d{4}$/.test(list[at(olderTitle)]), show(list))
  check('a draft is not among them', at(draftTitle) === -1, show(list))
  check('Home fits a phone screen', await fitsScreen())
  await page.shot('home-8-home-phone')
  await page.setSize(1280, 800)
  await page.sleep(300)
  const sideBySide = (section) => page.js(`(() => { const box = document.querySelector(${show(section)}); const cover = box.querySelector('.aspect-square').getBoundingClientRect(); const name = box.querySelector('h1').getBoundingClientRect(); return cover.right <= name.left })()`)
  check('on a laptop the cover stands beside the title, and the page still fits', (await sideBySide('section[aria-labelledby="newest-title"]')) && (await fitsScreen()))
  await page.shot('home-9-home-laptop')
  await page.setSize(390, 844, true)
  await page.sleep(300)

  // --- The release page ---------------------------------------------------------------------
  await page.click('Open')
  check('Open leads to the page of the release', (await page.waitFor(async () => (await page.path()) === `/release/${id}`)) && (await page.waitText('Credits')), await page.path())
  const top = await textOf('section[aria-labelledby="release-title"]')
  check('it has the title, the type, the number of tracks, their length and the date', (await heading()) === title && /^EP\b/.test(top.trim()) && /2 tracks · 6 sec · \d{1,2} \w{3} \d{4}/.test(top), top)
  const trackRows = await page.js(`[...document.querySelectorAll('main ol > li')].map((item) => item.innerText.replace(/\\s+/g, ' ').trim())`)
  check('the tracks in order, with featured artists in the title line and each length', show(trackRows) === show(['1 Opening 0:03', '2 Closing feat. A Guest, Another 0:03']), show(trackRows))
  const credits = (await textOf('section[aria-labelledby="credits-heading"]')).replace(/\s+/g, ' ').trim()
  check(
    'an EP lists its credits at the bottom: one line per role, then song by song',
    credits === 'Credits Producer Check Producer, Second Producer Cover art A Painter Opening Writer Check Writer',
    credits,
  )
  check('it is in the colors of the release', show(await pageColors()) === show(themeVariables(theme)), show(await pageColors()))
  check('a friend gets no link for editing it', !(await page.has('Edit this release')))
  check('the cover is shown here too', await pictureShown('section[aria-labelledby="release-title"] img'))
  check('the release page fits a phone screen', await fitsScreen())
  await page.shot('home-10-release-phone')
  await page.setSize(1280, 800)
  await page.sleep(300)
  check('and a laptop screen, cover beside the title', (await sideBySide('section[aria-labelledby="release-title"]')) && (await fitsScreen()))
  await page.shot('home-11-release-laptop')
  await page.setSize(390, 844, true)
  await page.sleep(300)

  // --- From one release to another: the colors fade -----------------------------------------
  await page.clickSelector('header a')
  // (The small label over the title is drawn in capitals, and that is how the page's text reads.)
  await page.need('LATEST RELEASE')
  // Notes the color of the page on every picture the browser draws.
  await page.js(`(() => {
    window.__seen = []
    const until = performance.now() + 3000
    const look = () => {
      const now = getComputedStyle(document.documentElement).getPropertyValue('--page').trim()
      if (window.__seen.at(-1) !== now) window.__seen.push(now)
      if (performance.now() < until) requestAnimationFrame(look)
    }
    look()
  })()`)
  await page.clickSelector(`section[aria-labelledby="all-heading"] li:nth-child(${at(olderTitle) + 1}) a`)
  check('a release in the list opens its page', (await page.waitFor(async () => (await page.path()) === `/release/${older}`)) && (await page.waitFor(async () => (await heading()) === olderTitle)), await page.path())
  check('the page ends up in the colors of that release', await pageBecomes(olderTheme), show([await pageColors(), themeVariables(olderTheme)]))
  await page.sleep(600)
  const seen = await page.js('window.__seen')
  check('and got there by fading, not by a jump', seen.length >= 4, show(seen))
  check('the bar above the page follows', (await barColor()) === olderTheme.background, await barColor())
  const olderTop = await textOf('section[aria-labelledby="release-title"]')
  check('a single says so, with its one track', /^SINGLE\b/.test(olderTop.trim()) && olderTop.includes('1 track · 3 min'), olderTop)
  check('and keeps its credits for the player: none on the page', !(await page.text()).includes('Credits') && !(await page.text()).includes('Nobody sees this here'), await page.text())
  await page.shot('home-12-older-release-phone')

  // --- What a friend cannot open ----------------------------------------------------------------
  await page.goto(`/release/${draft}`)
  check('the page of a draft does not exist for a friend', (await page.waitText('No such release')) && !(await page.text()).includes(draftTitle), await page.text())
  check('and it is in the colors of the app', await pageBecomes(DEFAULT_THEME), show(await pageColors()))
  await page.goto(`/release/${randomUUID()}`)
  check('nor does the page of a release that was never made', await page.waitText('No such release'), await page.text())
  await page.goto('/release/not-a-release')
  check('nor an address that is no release at all', await page.waitText('No such release'), await page.text())
  await page.click('Go to the first page')
  check('from there a button leads back to Home', (await page.waitText('LATEST RELEASE')) && (await page.path()) === '/', await page.path())
  await logOut()
  check('after logging out the login page is back in the colors of the app', (await pageBecomes(DEFAULT_THEME)) && (await barColor()) === '#0a0a0a', show([await pageColors(), await barColor()]))

  // --- The admin looks as a friend, then takes the release back -------------------------------
  await logInOnScreen(admin)
  check("the admin's Home shows the same newest release", (await page.waitText('LATEST RELEASE')) && (await heading()) === title, await page.text())
  const adminList = await grid()
  check('and leaves the draft out, though the admin may read it', adminList.some((text) => text.includes(olderTitle)) && !adminList.some((text) => text.includes(draftTitle)), show(adminList))
  await page.goto(`/release/${draft}`)
  check("the admin's release page does not show a draft either", await page.waitText('No such release'), await page.text())
  await page.goto(`/release/${id}`)
  await page.need('Credits')
  check('on a release page the admin has a link for editing it', await page.has('Edit this release'))
  await page.click('Edit this release')
  // The admin panel is downloaded on the way, and the old page stays up until it is there.
  check('which opens the wizard on that release', (await page.waitFor(async () => (await page.path()) === `/admin/releases/${id}`)) && (await page.waitText('Friends can see it')) && (await heading()) === title, await page.path())
  await page.click('Publish')
  await page.need('This release is out. It came out on')
  check('the Publish step offers to see it as friends do', await page.has('See it as friends do'))
  await page.click('Take it back to a draft')
  check('taking it back asks first, and says what friends keep for a while', (await page.waitText('friends cannot open it any more')) && (await page.text()).includes('up to an hour') && (await saved()).status === 'live', await page.text())
  await page.shot('home-13-take-back-ask-phone')
  await page.click('Yes, take it back')
  check('Yes, take it back makes it a draft again', (await page.waitFor(() => page.has('Publish now'), { timeout: 20000 })) && (await page.waitFor(async () => (await chips()).includes('Draft'))), await page.text())
  const back = await saved()
  check('in the database it is a draft that remembers when it first came out', back.status === 'draft' && back.release_at === row.release_at, show(back))
  check('the step says it keeps that date', (await page.text()).includes('It was out before'), await page.text())
  check('the friend no longer gets it from the server', !(await friendSees()).some((release) => release.id === id), show(await friendSees()))
  await logOut()

  await logInOnScreen(friend)
  check('on the friend\'s Home the older release is now the newest', (await page.waitText('LATEST RELEASE')) && (await heading()) === olderTitle, await page.text())
  check('and Home is in its colors', await pageBecomes(olderTheme), show(await pageColors()))
  check('the release that was taken back is gone from Home', !(await page.text()).includes(title), await page.text())
  await page.goto(`/release/${id}`)
  check('and its page does not exist any more', (await page.waitText('No such release')) && !(await page.text()).includes('Opening'), await page.text())
  await logOut()

  check('no errors in the browser console', page.errors.length === 0, page.errors.join(' | '))
} catch (error) {
  check('the check ran to the end', false, error instanceof Error ? error.message : String(error))
} finally {
  try {
    const left = api ? await removeCheckReleases(api) : { releases: 0, songs: 0, files: 0 }
    check('the throwaway releases, songs and files are deleted', left.releases + left.songs + left.files === 0, show(left))
  } catch (error) {
    check('the throwaway releases, songs and files are deleted', false, String(error))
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
