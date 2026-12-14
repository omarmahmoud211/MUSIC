// Screen check for step 4.4: badges. A throwaway admin has a throwaway
// single out for two throwaway friends. Both complete it through the server:
// the first gets First Listener and Day One, the second Day One. The second
// then opens the app: the badge pops once, and is on the profile. The admin
// makes a badge of his own and gives it to that friend, who sees it pop too.
//
// Everything is deleted at the end.
//
// Run it with the other screen checks:   npm run screens:check
// or alone:   node --env-file=.env.local supabase/checks/badges_screens.mjs [address of the app]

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
const title = `${CHECK_LABEL}: badge single`
const BADGE = `${CHECK_LABEL}: front row`
const { check, finish } = reporter()
const show = (value) => JSON.stringify(value)

try {
  await fetch(baseUrl)
} catch {
  console.error(`Nothing answers at ${baseUrl}. Start the app first:  npm run dev`)
  process.exit(1)
}

const folder = mkdtempSync(join(tmpdir(), 'music-badges-'))
const coverFile = join(folder, 'cover.png')
writePng(coverFile, 600, 600, (x, y) => hexToRgb((x - 300) ** 2 + (y - 300) ** 2 < 200 ** 2 ? '#e63946' : '#1d3557'))
const PALETTE = ['#1d3557', '#e63946', '#a8dadc', '#457b9d', '#f1faee']

const SONG_MS = Math.round(TEST_SONG_SECONDS * 1000)
const SONG = { id: randomUUID(), versionId: randomUUID() }
const POP = '[data-badge-reveal]'
const mine = { usernames: [] }
let page
let api

try {
  try {
    removeCheckData()
  } catch {
    // Leftovers are cleared again at the end.
  }
  const admin = await makeAccount({ admin: true })
  const people = [await makeAccount(), await makeAccount()]
  mine.usernames.push(admin.username, ...people.map((person) => person.username))
  api = (await logIn(admin.username, admin.password)).client
  const [first, second] = await Promise.all(people.map(async (person) => ({ ...person, ...(await logIn(person.username, person.password)) })))
  await removeCheckReleases(api)
  await api.from('badges').delete().like('name', `${CHECK_LABEL}%`)

  const made = await api.from('releases').insert({ title, type: 'single' }).select().single()
  if (made.error) throw new Error(`Could not start a release: ${made.error.message}`)
  const releaseId = made.data.id
  const bucket = api.storage.from('media')
  const place = `songs/${SONG.id}/${SONG.versionId}`
  const cover = new Blob([readFileSync(coverFile)], { type: 'image/png' })
  const setUp = [
    ...(await Promise.all(['cover.jpg', 'cover_blur.jpg'].map((name) => bucket.upload(`releases/${releaseId}/${name}`, cover, { contentType: 'image/png', cacheControl: '3600', upsert: true })))),
    await api.from('releases').update({ cover_path: `releases/${releaseId}/cover.jpg`, cover_blur_path: `releases/${releaseId}/cover_blur.jpg`, palette: PALETTE }).eq('id', releaseId),
    await api.from('releases').update({ audience_mode: 'selected' }).eq('id', releaseId),
    await api.from('release_audience').insert([first, second].map((person) => ({ release_id: releaseId, user_id: person.id }))),
    await bucket.upload(`${place}/audio.mp3`, new Blob([testSong()], { type: 'audio/mpeg' }), { contentType: 'audio/mpeg', cacheControl: '31536000' }),
    await bucket.upload(`${place}/analysis.json`, new Blob(['{}'], { type: 'application/json' }), { contentType: 'application/json', cacheControl: '31536000' }),
    await api.rpc('add_track', { p_release_id: releaseId, p_song_id: SONG.id, p_version_id: SONG.versionId, p_title: 'Only', p_duration_ms: SONG_MS }),
    await api.rpc('publish_release', { p_release_id: releaseId }),
  ]
  const problem = setUp.find((answer) => answer.error)?.error
  if (problem) throw new Error(`Could not make the release: ${problem.message}`)

  const hear = async (person) => {
    const session = randomUUID()
    for (const ending of [false, true]) {
      const { error } = await person.client.rpc('report_listen', {
        p_session_id: session,
        p_song_id: SONG.id,
        p_version_id: SONG.versionId,
        p_release_id: releaseId,
        p_heard_ms: ending ? SONG_MS : 0,
        p_buckets: new Array(100).fill(ending ? 1 : 0),
        p_exit_ms: ending ? SONG_MS : 0,
        p_end_reason: ending ? 'finished' : null,
      })
      if (error) throw new Error(`Could not report a listen: ${error.message}`)
    }
  }
  // The badges of a person as somebody is given them by the server.
  const badgesOf = async (asker, person) => {
    const [{ data: badges }, { data, error }] = await Promise.all([asker.client.from('badges').select('id, key, name'), asker.client.from('user_badges').select('badge_id').eq('user_id', person.id)])
    if (error) return `refused ${error.code}`
    return data.map((row) => badges.find((badge) => badge.id === row.badge_id)).map((badge) => badge?.key ?? badge?.name ?? '?').sort().join(', ') || 'none'
  }

  await first.client.rpc('see_tour', { p_release_id: releaseId })
  await second.client.rpc('see_tour', { p_release_id: releaseId })
  await hear(first)
  await hear(second)
  check('the first to finish gets Day One and First Listener', (await badgesOf(first, first)) === 'day_one, first_listener', await badgesOf(first, first))
  check('the second gets Day One only', (await badgesOf(second, second)) === 'day_one', await badgesOf(second, second))
  check('friends see each other’s badges', (await badgesOf(second, first)) === 'day_one, first_listener', await badgesOf(second, first))
  const cheat = await second.client.from('user_badges').insert({ user_id: second.id, badge_id: (await second.client.from('badges').select('id').eq('key', 'first_listener').single()).data.id, release_id: releaseId })
  check('a friend cannot hand himself a badge', Boolean(cheat.error), show(cheat.error?.code))

  page = await openBrowser(baseUrl, { badges: true })
  const tidy = (text) => text.replace(/\s+/g, ' ').trim()
  const exists = (selector) => page.js(`Boolean(document.querySelector(${show(selector)}))`)
  const textOf = async (selector) => tidy(await page.js(`document.querySelector(${show(selector)})?.innerText ?? ''`))
  const attrs = (selector, name) => page.js(`[...document.querySelectorAll(${show(selector)})].map((item) => item.getAttribute(${show(name)}))`)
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

  // --- The pop ----------------------------------------------------------------------------------
  await logInAs(second)
  check('the badge pops when the friend opens the app', await page.waitFor(() => exists(POP), { timeout: 15000 }), await page.text())
  const pop = await textOf(POP)
  check('it names the badge and the release', pop.includes('New badge') && pop.includes('Day One') && pop.includes(title), pop)
  check('only the badge that was earned', show(await attrs(`${POP} [data-popped]`, 'data-popped')) === show(['day_one']), show(await attrs(`${POP} [data-popped]`, 'data-popped')))
  await page.sleep(1500)
  await page.shot('badges-1-pop')
  await page.clickSelector('[data-badge-close]')
  check('"Nice" puts it away', await page.waitFor(async () => !(await exists(POP))), await page.text())
  await page.reload()
  await page.atHomeAs(second.username)
  await page.sleep(2500)
  check('it pops once only', !(await exists(POP)), await page.text())

  // --- The profile ------------------------------------------------------------------------------
  await page.goto('/profile')
  check('the profile shows the badge', await page.waitFor(async () => show(await attrs('[data-badges] [data-medal]', 'data-medal')) === show(['day_one'])), await textOf('main'))
  await page.clickSelector('[data-medal="day_one"]')
  check('a tap says what it is for', (await page.waitFor(() => exists('[data-medal-details]'))) && (await textOf('[data-medal-details]')).includes(title), await textOf('[data-medal-details]'))
  await page.shot('badges-2-profile')
  await page.goto(`/friend/${first.username}`)
  check('a friend’s profile shows theirs', await page.waitFor(async () => show((await attrs('[data-badges] [data-medal]', 'data-medal')).sort()) === show(['day_one', 'first_listener'])), await textOf('main'))
  await logOut()

  // --- The admin makes one and gives it -----------------------------------------------------------
  await logInAs(admin)
  await page.goto('/admin/badges')
  check('the admin sees how often each automatic badge was earned', (await page.waitFor(() => exists('[data-badge="day_one"]'))) && /Earned \d+ times?\./.test(await textOf('[data-badge="day_one"] [data-badge-times]')), await textOf('main'))
  await page.type('[data-new-badge] input[name="badge-icon"]', '🎸 extra')
  await page.type('[data-new-badge] input[name="badge-name"]', BADGE)
  await page.type('[data-new-badge] input[name="badge-text"]', 'Came to every show.')
  await page.click('Make the badge')
  check('a new badge joins the list', await page.waitFor(() => exists('li[data-badge] [data-badge-friends]'), { timeout: 15000 }), await textOf('main'))
  const saved = (await api.from('badges').select('id, icon, name').eq('name', BADGE)).data ?? []
  check('it is saved with one emoji', saved.length === 1 && saved[0].icon === '🎸', show(saved))
  await page.clickSelector(`li[data-badge="${saved[0]?.id}"] input[name="badge-friend"][value="${second.id}"]`)
  check('ticking a friend gives it', await page.waitFor(async () => (await textOf(`li[data-badge="${saved[0]?.id}"] [data-badge-given]`)).startsWith('1 friend has')), await textOf('main'))
  check('the server agrees', (await badgesOf(second, second)) === `${BADGE}, day_one`, await badgesOf(second, second))
  await page.shot('badges-3-admin')
  await logOut()

  await logInAs(second)
  check('the friend sees the new one pop', (await page.waitFor(() => exists(POP), { timeout: 15000 })) && show(await attrs(`${POP} [data-popped]`, 'data-popped')) === show([saved[0]?.id]), await page.text())
  await page.clickSelector('[data-badge-close]')
  await page.goto('/profile')
  check('and has two badges', await page.waitFor(async () => (await attrs('[data-badges] [data-medal]', 'data-medal')).length === 2), await textOf('main'))
  check('no error came up in the pages', page.errors.length === 0, show(page.errors))
} catch (error) {
  check('the check ran to its end', false, String(error?.stack ?? error))
} finally {
  try {
    if (api) {
      await api.from('badges').delete().like('name', `${CHECK_LABEL}%`)
      const left = await removeCheckReleases(api)
      const badges = (await api.from('badges').select('id').like('name', `${CHECK_LABEL}%`)).data?.length ?? 0
      check('the throwaway release and badge are deleted', left.releases + left.songs + left.files + badges === 0, show({ ...left, badges }))
    }
  } catch (error) {
    check('the throwaway release and badge are deleted', false, String(error))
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
