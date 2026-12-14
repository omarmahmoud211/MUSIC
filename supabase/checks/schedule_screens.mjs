// Screen check for step 1.9: drives a hidden browser through scheduling.
//
// The admin picks who gets a release, gives it a set time (on Cairo's clock)
// and a teaser, looks at both previews, and schedules it. The check then asks
// the server, as a friend in the audience and as one outside it, what each of
// them can reach before the drop: the friend inside gets a teaser without the
// title and the blurred cover, and no song, no cover and no sound; the friend
// outside gets nothing at all. In the browser the friend sees the countdown on
// Home and on the release's page, and when the time comes the page turns into
// the release by itself.
//
// It uses throwaway accounts and a throwaway release on the real project. The
// release is only ever for the throwaway friends, so no real friend sees it.
// Everything is deleted at the end.
//
// Run it with the other screen checks:   npm run screens:check
// or alone:   node --env-file=.env.local supabase/checks/schedule_screens.mjs [address of the app]

import { randomUUID } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { hexToRgb } from '../../src/lib/color.ts'
import { cairoFields, cairoInstant } from '../../src/lib/schedule.ts'
import { logIn, makeAccount, removeCheckReleases, reporter } from './lib/api.mjs'
import { openBrowser } from './lib/browser.mjs'
import { writePng } from './lib/png.mjs'
import { testSong, TEST_SONG_SECONDS } from './lib/songs.mjs'
import { CHECK_LABEL, removeCheckData } from './lib/sql.mjs'

const baseUrl = process.argv[2] ?? 'http://localhost:5173'
const title = `${CHECK_LABEL}: schedule test`
const { check, finish } = reporter()
const show = (value) => JSON.stringify(value)

try {
  await fetch(baseUrl)
} catch {
  console.error(`Nothing answers at ${baseUrl}. Start the app first:  npm run dev`)
  process.exit(1)
}

const folder = mkdtempSync(join(tmpdir(), 'music-schedule-'))
const coverFile = join(folder, 'cover.png')
writePng(coverFile, 600, 600, (x, y) => (x + y < 600 ? hexToRgb('#7a1f3d') : hexToRgb(y > 420 ? '#f2c14e' : '#fbeee0')))
const PALETTE = ['#7a1f3d', '#f2c14e', '#fbeee0', '#3d0f1f', '#c9667f']
const TEASER = 'Something is on its way.\nيا ليل يا عين'
const SONG_TITLES = ['Secret One', 'Secret Two']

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
  const inside = await makeAccount()
  const outside = await makeAccount()
  mine.usernames.push(admin.username, inside.username, outside.username)
  api = (await logIn(admin.username, admin.password)).client
  const insideLogin = await logIn(inside.username, inside.password)
  const outsideLogin = await logIn(outside.username, outside.password)
  await removeCheckReleases(api)
  const bucket = api.storage.from('media')

  // --- A finished draft, for selected friends, with nobody selected yet ----------------
  const made = await api.from('releases').insert({ title, type: 'ep' }).select().single()
  if (made.error) throw new Error(`Could not start a release: ${made.error.message}`)
  const id = made.data.id
  const cover = new Blob([readFileSync(coverFile)], { type: 'image/png' })
  const setUp = [
    await api.from('releases').update({ audience_mode: 'selected' }).eq('id', id),
    ...(await Promise.all(['cover.jpg', 'cover_blur.jpg'].map((name) => bucket.upload(`releases/${id}/${name}`, cover, { contentType: 'image/png', cacheControl: '3600', upsert: true })))),
    await api.from('releases').update({ cover_path: `releases/${id}/cover.jpg`, cover_blur_path: `releases/${id}/cover_blur.jpg`, palette: PALETTE }).eq('id', id),
  ]
  const audioPaths = []
  for (const songTitle of SONG_TITLES) {
    const songId = randomUUID()
    const versionId = randomUUID()
    const place = `songs/${songId}/${versionId}`
    setUp.push(
      await bucket.upload(`${place}/audio.mp3`, new Blob([testSong()], { type: 'audio/mpeg' }), { contentType: 'audio/mpeg', cacheControl: '31536000' }),
      await bucket.upload(`${place}/analysis.json`, new Blob(['{}'], { type: 'application/json' }), { contentType: 'application/json', cacheControl: '31536000' }),
      await api.rpc('add_track', { p_release_id: id, p_song_id: songId, p_version_id: versionId, p_title: songTitle, p_duration_ms: Math.round(TEST_SONG_SECONDS * 1000) }),
    )
    audioPaths.push(`${place}/audio.mp3`)
  }
  const problem = setUp.find((answer) => answer.error)?.error
  if (problem) throw new Error(`Could not make the release: ${problem.message}`)

  const saved = async () => {
    const { data, error } = await api.from('releases').select('*').eq('id', id).single()
    if (error) throw new Error(`Could not read the release: ${error.message}`)
    return data
  }
  const audience = async () => {
    const { data, error } = await api.from('release_audience').select('user_id').eq('release_id', id)
    if (error) throw new Error(`Could not read the audience: ${error.message}`)
    return data.map((row) => row.user_id).sort()
  }
  // What one person can reach of the release, asked the way the app asks.
  const reach = async (client) => {
    const [teasers, releases, tracks, blurred, sharp, sound] = await Promise.all([
      client.rpc('upcoming_releases'),
      client.from('releases').select('id').eq('id', id),
      client.from('release_tracks').select('song_id').eq('release_id', id),
      client.storage.from('media').createSignedUrl(`releases/${id}/cover_blur.jpg`, 60),
      client.storage.from('media').createSignedUrl(`releases/${id}/cover.jpg`, 60),
      client.storage.from('media').createSignedUrl(audioPaths[0], 60),
    ])
    const teaser = (teasers.data ?? []).find((row) => row.id === id) ?? null
    return {
      teaser,
      release: releases.data?.length ?? -1,
      tracks: tracks.data?.length ?? -1,
      blurred: Boolean(blurred.data?.signedUrl),
      sharp: Boolean(sharp.data?.signedUrl),
      sound: Boolean(sound.data?.signedUrl),
    }
  }

  // --- Helpers ---------------------------------------------------------------------------
  page = await openBrowser(baseUrl)
  const logInOnScreen = async (person) => {
    await page.goto('/login')
    await page.need('No account yet?')
    await page.type('input[name="username"]', person.username)
    await page.type('input[name="password"]', person.password)
    await page.click('Log in')
    if (!(await page.atHomeAs(person.username))) throw new Error(`Could not log in as ${person.username}. The page shows: ${await page.text()}`)
  }
  const exists = (selector) => page.js(`Boolean(document.querySelector(${show(selector)}))`)
  const textOf = (selector) => page.js(`document.querySelector(${show(selector)})?.innerText ?? ''`)
  const fitsScreen = () =>
    page.js(`document.documentElement.scrollWidth <= window.innerWidth + 1 &&
      [...document.querySelectorAll('#root *')].every((item) => item.closest('[aria-hidden="true"]') || item.getClientRects().length === 0 || item.getBoundingClientRect().right <= window.innerWidth + 1)`)
  // Puts a value into a date or time box the way a person's pick does.
  const setBox = (name, value) =>
    page.js(`(() => { const box = document.querySelector(${show(`input[name="${name}"]`)}); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(box, ${show(value)}); box.dispatchEvent(new Event('input', { bubbles: true })); box.dispatchEvent(new Event('change', { bubbles: true })) })()`)
  const setTime = async (instant) => {
    const fields = cairoFields(instant)
    await setBox('drop-date', fields.date)
    await setBox('drop-time', fields.time)
    return cairoInstant(fields.date, fields.time)
  }
  const radio = (label) => page.js(`[...document.querySelectorAll('label')].find((item) => item.innerText.trim().startsWith(${show(label)}))?.querySelector('input')?.checked ?? null`)
  const pickLabel = (start) => page.js(`[...document.querySelectorAll('label')].find((item) => item.innerText.includes(${show(start)})).click()`)
  const disabled = (label) => page.js(`[...document.querySelectorAll('button')].find((button) => button.innerText.trim() === ${show(label)})?.disabled ?? null`)
  const chip = () => textOf('h1 + p')
  // The whole seconds a countdown on the page has left.
  const countdownSeconds = () =>
    page.js(`(() => { const box = document.querySelector('[role="timer"]'); if (!box) return null; const part = (name) => Number(box.querySelector('[data-part="' + name + '"]').innerText); return ((part('days') * 24 + part('hours')) * 60 + part('min')) * 60 + part('sec') })()`)

  // --- Who gets it ---------------------------------------------------------------------------
  await logInOnScreen(admin)
  await page.goto(`/admin/releases/${id}/audience`)
  await page.need('Who gets it')
  check('the Audience step opens with what the release has: selected friends', (await page.waitFor(async () => (await radio('Selected friends')) === true)) && (await radio('Everyone')) === false, await page.text())
  check('it lists the friends, and warns that nobody is ticked', (await page.waitText(`@${inside.username}`)) && (await page.text()).includes(`@${outside.username}`) && !(await page.text()).includes(`@${admin.username}`) && (await textOf('[data-picked]')).startsWith('Nobody is ticked'), await textOf('[data-picked]'))
  await pickLabel(`@${inside.username}`)
  check('ticking a friend says so and saves by itself', (await page.waitFor(async () => (await textOf('[data-picked]')) === '1 friend ticked.')) && (await page.waitFor(async () => show(await audience()) === show([insideLogin.id]))), `${await textOf('[data-picked]')} / ${show(await audience())}`)
  await pickLabel('Everyone')
  check('the release can be made for everyone', await page.waitFor(async () => (await saved()).audience_mode === 'everyone'), (await saved()).audience_mode)
  await pickLabel('Selected friends')
  check('and back to selected friends, with the tick kept', (await page.waitFor(async () => (await saved()).audience_mode === 'selected')) && show(await audience()) === show([insideLogin.id]) && (await page.waitFor(async () => (await textOf('[data-picked]')) === '1 friend ticked.')), show(await audience()))
  await page.shot('schedule-1-audience-phone')

  // --- When it comes out ----------------------------------------------------------------------
  check('a draft goes out when it is published, unless a time is set', (await radio('When I publish it')) === true && !(await exists('input[name="drop-date"]')))
  await pickLabel('At a set time')
  check('At a set time shows a day and a time on Cairo’s clock', (await page.waitFor(() => exists('input[name="drop-date"]'))) && (await exists('input[name="drop-time"]')) && (await page.text()).includes('Time (Cairo)'))
  await setTime(Date.now() - 86_400_000)
  check('a time that has passed is not taken', (await page.waitFor(async () => (await textOf('[data-time-note]')).startsWith('That time has passed'))) && (await disabled('Keep this time')) === true, await textOf('[data-time-note]'))
  const planned = await setTime(Date.now() + 3 * 86_400_000 + 3_600_000)
  check('a time ahead says how far away it is', await page.waitFor(async () => /Cairo time\. That is in 3 days\.$/.test(await textOf('[data-time-note]'))), await textOf('[data-time-note]'))
  await page.click('Keep this time')
  check('Keep this time saves it on the draft, and nothing goes out yet', (await page.waitFor(async () => new Date((await saved()).release_at ?? 0).getTime() === planned)) && (await saved()).status === 'draft' && (await reach(insideLogin.client)).teaser === null, show(await saved()))

  // --- The teaser ---------------------------------------------------------------------------------
  await page.type('textarea[name="teaser"]', TEASER)
  check('the teaser saves by itself', await page.waitFor(async () => (await saved()).teaser_text === TEASER), (await saved()).teaser_text)
  check('the Audience step fits a phone screen', await fitsScreen())
  await page.shot('schedule-2-when-phone')

  // --- Preview ---------------------------------------------------------------------------------------
  await page.click('Next: Preview')
  check('Audience leads on to the Preview step', (await page.waitFor(async () => (await page.path()) === `/admin/releases/${id}/preview`)) && (await page.waitText('The countdown page')), await page.path())
  await page.js(`[...document.querySelectorAll('a')].find((link) => link.innerText.includes('The countdown page')).click()`)
  check('the countdown preview opens in the listener part of the app', (await page.waitFor(async () => (await page.path()) === `/preview/${id}`)) && (await page.waitFor(() => exists('[role="timer"]'))) && (await page.waitText('Preview.')), await page.path())
  const previewLeft = await countdownSeconds()
  check('it counts down to the planned time', Math.abs(previewLeft - (planned - Date.now()) / 1000) < 90, `${previewLeft} / ${(planned - Date.now()) / 1000}`)
  check('it shows the teaser and the number of tracks, and neither the title nor a track name', (await textOf('[data-teaser]')) === TEASER && (await page.text()).includes('2 tracks') && !(await page.text()).includes('schedule test') && !(await page.text()).includes('Secret'), await page.text())
  check('the countdown page fits a phone screen', await fitsScreen())
  await page.sleep(600)
  await page.shot('schedule-3-preview-countdown-phone')
  await page.click('After the drop')
  check('After the drop shows the release page: the title and the tracks', (await page.waitText('Secret One')) && (await page.text()).includes(title) && (await page.text()).includes('Secret Two') && !(await exists('[role="timer"]')), await page.text())
  await page.shot('schedule-4-preview-release-phone')
  await page.click('Back to editing')
  check('Back to editing returns to the Preview step', await page.waitFor(async () => (await page.path()) === `/admin/releases/${id}/preview`), await page.path())

  // --- Scheduling ----------------------------------------------------------------------------------------
  await page.need('Next: Publish')
  await page.click('Next: Publish')
  await page.waitFor(async () => (await page.path()) === `/admin/releases/${id}/publish`)
  check('the Publish step knows the planned time and who gets the release', (await page.waitFor(async () => (await textOf('[data-plan]')).startsWith('It is planned for'))) && (await textOf('[data-plan]')).includes('Each friend you ticked gets it.') && (await page.has('Schedule it')) && (await page.has('Publish now instead')), await textOf('[data-plan]'))
  await page.waitFor(async () => (await disabled('Schedule it')) === false)
  await page.click('Schedule it')
  check('Schedule it asks first', (await page.waitText('sees the countdown from this moment')) && (await saved()).status === 'draft', await page.text())
  await page.click('Yes, schedule it')
  check('Yes, schedule it starts the countdown', (await page.waitText('Scheduled for', { timeout: 20000 })) && (await page.waitFor(async () => (await chip()).includes('Scheduled') && (await chip()).includes('Friends see a countdown'))), await chip())
  let row = await saved()
  check('in the database it is scheduled for the planned time', row.status === 'scheduled' && new Date(row.release_at).getTime() === planned, show({ status: row.status, release_at: row.release_at }))
  check('the Publish step fits a phone screen', await fitsScreen())
  await page.shot('schedule-5-scheduled-phone')

  // --- What friends can reach before the drop ----------------------------------------------------------------
  const forInside = await reach(insideLogin.client)
  check('the friend in the audience gets a teaser: the time, the number of tracks, the teaser text', forInside.teaser !== null && new Date(forInside.teaser.release_at).getTime() === planned && forInside.teaser.track_count === 2 && forInside.teaser.teaser_text === TEASER, show(forInside.teaser))
  check('the teaser carries no title and no file path', forInside.teaser !== null && !show(forInside.teaser).includes('schedule test') && !show(forInside.teaser).includes('Secret') && !show(forInside.teaser).includes('releases/') && !show(forInside.teaser).includes('songs/'), show(forInside.teaser))
  check('that friend may open the blurred cover', forInside.blurred, show(forInside))
  check('but gets no row of the release, no track, no cover and no sound file', forInside.release === 0 && forInside.tracks === 0 && !forInside.sharp && !forInside.sound, show({ ...forInside, teaser: undefined }))
  const forOutside = await reach(outsideLogin.client)
  check('the friend outside the audience gets nothing at all, not even the blurred cover', forOutside.teaser === null && forOutside.release === 0 && forOutside.tracks === 0 && !forOutside.blurred && !forOutside.sharp && !forOutside.sound, show(forOutside))

  // --- The admin's lists; moving the time -----------------------------------------------------------------------
  await page.goto('/admin')
  check('the Dashboard shows the next drop', (await page.waitFor(() => exists('[data-next-drop]'))) && (await textOf('[data-next-drop]')).includes(title) && (await textOf('[data-next-drop]')).includes('in 3 days'), await textOf('[data-next-drop]'))
  await page.goto('/admin/releases')
  await page.need(title)
  const listed = await page.js(`[...document.querySelectorAll('li')].find((item) => item.innerText.includes(${show(title)}))?.innerText ?? ''`)
  check('the list of releases marks it Scheduled, with its time', listed.includes('Scheduled') && listed.includes('drops '), listed)
  await page.goto(`/admin/releases/${id}/audience`)
  await page.need('Friends see the countdown now.')
  const moved = await setTime(Date.now() + 2 * 86_400_000 + 3_600_000)
  await page.waitFor(async () => (await disabled('Move the drop to this time')) === false)
  await page.click('Move the drop to this time')
  check('the drop of a scheduled release can be moved', (await page.waitFor(async () => new Date((await saved()).release_at).getTime() === moved)) && (await saved()).status === 'scheduled', show((await saved()).release_at))

  // --- The friend, in the browser ------------------------------------------------------------------------------
  await page.goto('/')
  await page.openAccount()
  await page.click('Log out')
  await page.need('No account yet?')
  await logInOnScreen(inside)
  check('Home shows what is coming, with a countdown', (await page.waitText('Coming up')) && (await page.waitFor(() => exists('[data-countdown]'))) && /2 days \d\d:\d\d:\d\d/.test(await textOf('[data-countdown]')), await page.text())
  const tick = await textOf('[data-countdown]')
  check('the countdown runs', await page.waitFor(async () => (await textOf('[data-countdown]')) !== tick, { timeout: 4000 }), tick)
  check('Home tells the number of tracks, and neither the title nor a track name', (await page.text()).includes('2 tracks') && !(await page.text()).includes('schedule test') && !(await page.text()).includes('Secret'), await page.text())
  check('Home with a coming release fits a phone screen', await fitsScreen())
  await page.sleep(500)
  await page.shot('schedule-6-home-coming-phone')

  await page.clickSelector('section[aria-labelledby="coming-heading"] a')
  check('a tap opens the waiting page of the release', (await page.waitFor(async () => (await page.path()) === `/release/${id}`)) && (await page.waitFor(() => exists('[role="timer"]'))) && (await page.waitText('Drops in')), await page.path())
  const left = await countdownSeconds()
  check('its big countdown goes to the moved time, by the server’s clock', Math.abs(left - (moved - Date.now()) / 1000) < 90, `${left} / ${(moved - Date.now()) / 1000}`)
  check('the blurred cover is there', await page.waitFor(() => page.js(`(() => { const picture = document.querySelector('[data-blurred-cover]'); return Boolean(picture && picture.complete && picture.naturalWidth > 0) })()`)))
  check('it shows the teaser (the Arabic line too) and the number of tracks', (await textOf('[data-teaser]')) === TEASER && (await page.js(`document.querySelector('[data-teaser]').getAttribute('dir')`)) === 'auto' && (await page.text()).includes('2 tracks'), await textOf('[data-teaser]'))
  check('and neither the title, a track name, nor anything to play', !(await page.text()).includes('schedule test') && !(await page.text()).includes('Secret') && !(await page.has('Play')) && !(await exists('section[aria-labelledby="tracks-heading"]')), await page.text())
  check('the waiting page fits a phone screen', await fitsScreen())
  await page.sleep(500)
  await page.shot('schedule-7-waiting-phone')
  await page.setSize(1280, 800)
  await page.sleep(600)
  check('the waiting page fits a laptop screen', await fitsScreen())
  await page.shot('schedule-8-waiting-laptop')
  await page.setSize(390, 844, true)

  // --- The drop ----------------------------------------------------------------------------------------------------
  // The drop is brought forward to a few seconds from now; the page is opened
  // again so it knows the new time, and then left alone.
  const drop = Date.now() + 14_000
  const forward = await api.from('releases').update({ release_at: new Date(drop).toISOString() }).eq('id', id)
  if (forward.error) throw new Error(`Could not bring the drop forward: ${forward.error.message}`)
  await page.reload()
  check('seconds before the drop the page still shows only the countdown', (await page.waitFor(() => exists('[role="timer"]'))) && (await countdownSeconds()) <= 16 && !(await page.text()).includes('Secret'), String(await countdownSeconds()))
  const stillLocked = await reach(insideLogin.client)
  check('and the sound file still cannot be reached', !stillLocked.sound && stillLocked.release === 0, show({ ...stillLocked, teaser: undefined }))
  check('at the drop time the page turns into the release by itself', await page.waitFor(async () => (await page.text()).includes('Secret One') && (await page.text()).includes(title) && !(await exists('[role="timer"]')), { timeout: 40000 }), await page.text())
  check('not before its time', Date.now() >= drop - 1000, `${Date.now() - drop} ms after the drop time`)
  check('it can be played', await page.waitFor(() => page.js(`[...document.querySelectorAll('button')].some((button) => button.innerText.trim() === 'Play' && !button.disabled)`)))
  await page.shot('schedule-9-dropped-phone')
  const open = await reach(insideLogin.client)
  check('now the friend in the audience reaches the release, its cover and its sound', open.release === 1 && open.tracks === 2 && open.sharp && open.sound && open.teaser === null, show(open))
  const stillOutside = await reach(outsideLogin.client)
  check('and the friend outside still reaches nothing', stillOutside.release === 0 && stillOutside.tracks === 0 && !stillOutside.blurred && !stillOutside.sound, show(stillOutside))
  await page.click('MUSIC')
  check('on Home it is now the latest release, and nothing is coming any more', (await page.waitFor(async () => (await page.path()) === '/' && (await page.text()).includes(title))) && !(await page.text()).includes('Coming up'), await page.text())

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
