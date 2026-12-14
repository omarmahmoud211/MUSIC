// Screen check for step 2.2: the Rules screen of the admin panel. The admin
// changes each listen rule (typing, the plus and minus buttons, the switch,
// "Back to ..."), and the check looks at what reaches the database, at what
// a value outside the limits does, and at the screen on a phone and a laptop.
// A friend is refused.
//
// The rules are one row that the whole app goes by, so this check changes
// the real ones for a moment. It notes them first and puts them back at the
// end, whatever happens in between. It uses throwaway accounts, deleted at
// the end.
//
// Run it with the other screen checks:   npm run screens:check
// or alone:   node --env-file=.env.local supabase/checks/rules_screens.mjs [address of the app]

import { logIn, makeAccount, reporter } from './lib/api.mjs'
import { openBrowser } from './lib/browser.mjs'
import { removeCheckData } from './lib/sql.mjs'

const baseUrl = process.argv[2] ?? 'http://localhost:5173'
const { check, finish } = reporter()
const show = (value) => JSON.stringify(value)

try {
  await fetch(baseUrl)
} catch {
  console.error(`Nothing answers at ${baseUrl}. Start the app first:  npm run dev`)
  process.exit(1)
}

const START = { play_seconds: 30, full_listen_percent: 80, daily_full_listen_cap: 10, default_shuffle_lock: true, day_one_hours: 24, reactions_per_song: 20 }
const mine = { usernames: [] }
let page
let api
// The rules as they were before this check.
let before = null

try {
  try {
    removeCheckData()
  } catch {
    // Leftovers are cleared again at the end.
  }
  const admin = await makeAccount({ admin: true })
  const friend = await makeAccount()
  mine.usernames.push(admin.username, friend.username)
  api = (await logIn(admin.username, admin.password)).client
  const friendLogin = await logIn(friend.username, friend.password)

  const saved = async () => {
    const { data, error } = await api.from('settings').select('*').eq('id', 1).single()
    if (error) throw new Error(`Could not read the rules: ${error.message}`)
    return data
  }
  const rules = async () => {
    const row = await saved()
    return Object.fromEntries(Object.keys(START).map((name) => [name, row[name]]))
  }
  before = await rules()
  const reset = await api.from('settings').update(START).eq('id', 1)
  if (reset.error) throw new Error(`Could not set the rules for the check: ${reset.error.message}`)

  page = await openBrowser(baseUrl)
  const logInOnScreen = async (person) => {
    await page.goto('/login')
    await page.need('No account yet?')
    await page.type('input[name="username"]', person.username)
    await page.type('input[name="password"]', person.password)
    await page.click('Log in')
    if (!(await page.atHomeAs(person.username))) throw new Error(`Could not log in as ${person.username}. The page shows: ${await page.text()}`)
  }
  const box = (name) => `input[name="${name}"]`
  const typed = (name) => page.js(`document.querySelector(${show(box(name))})?.value ?? null`)
  const cardText = (name) => page.js(`document.querySelector(${show(`[data-rule="${name}"]`)})?.innerText ?? ''`)
  // Taps a button inside the card of one rule.
  const tapIn = (name, label) => page.clickSelector(`[data-rule="${name}"] button[aria-label^=${show(label)}]`)
  const settled = () => page.waitFor(async () => (await page.js(`document.querySelector('main [role="status"]')?.innerText ?? ''`)) === 'Saved')
  const fitsScreen = () =>
    page.js(`document.documentElement.scrollWidth <= window.innerWidth + 1 &&
      [...document.querySelectorAll('main *')].every((item) => item.getClientRects().length === 0 || item.getBoundingClientRect().right <= window.innerWidth + 1)`)

  // --- A friend has no way in -------------------------------------------------------------
  await logInOnScreen(friend)
  await page.goto('/admin/rules')
  check('a friend who types the address of the Rules screen is refused', (await page.waitText('Admin only')) && !(await page.text()).includes('A full listen'), await page.text())
  const forged = await friendLogin.client.from('settings').update({ play_seconds: 1 }).eq('id', 1).select()
  check('and cannot change a rule behind the screen either', (Boolean(forged.error) || forged.data.length === 0) && (await rules()).play_seconds === 30, show(forged.error ?? forged.data))
  const read = await friendLogin.client.from('settings').select('play_seconds').eq('id', 1).single()
  check('a friend’s app can read the rules', read.data?.play_seconds === 30, show(read.error ?? read.data))
  await page.goto('/')
  await page.openAccount()
  await page.click('Log out')
  await page.need('No account yet?')

  // --- The admin opens the screen ------------------------------------------------------------
  await logInOnScreen(admin)
  await page.openAccount()
  await page.click('Open the admin panel')
  await page.need('Hi,')
  await page.click('Rules')
  check('the menu opens the Rules screen', (await page.waitText('A change counts for listens from now on')) && (await page.path()) === '/admin/rules', await page.path())
  check(
    'it shows every rule with its number',
    show(await Promise.all(['play_seconds', 'full_listen_percent', 'daily_full_listen_cap', 'day_one_hours', 'reactions_per_song'].map(typed))) === show(['30', '80', '10', '24', '20']) &&
      (await page.js(`document.querySelector('[role="switch"]')?.getAttribute('aria-checked')`)) === 'true',
    await page.text(),
  )
  check('each number says in words what it means for a song', (await cardText('play_seconds')).includes('counts as a play 0:30 in') && (await cardText('full_listen_percent')).includes('full listen after 2:24'), await cardText('full_listen_percent'))
  const shown = await page.js(`document.querySelector('main').innerText`)
  check('at their starting values there is nothing to go back to', !shown.includes('Back to'), shown)
  check('the Rules screen fits a phone screen', await fitsScreen())
  await page.sleep(300)
  await page.shot('rules-1-phone')

  // --- Typing a number ---------------------------------------------------------------------------
  await page.type(box('play_seconds'), '45')
  check('a typed number saves by itself', (await settled()) && (await rules()).play_seconds === 45, show(await rules()))
  check('and its sentence follows', (await cardText('play_seconds')).includes('counts as a play 0:45 in'), await cardText('play_seconds'))

  // --- A number outside the limits -------------------------------------------------------------
  await page.type(box('play_seconds'), '601')
  check('a number outside the limits is refused in words', (await page.waitFor(async () => (await cardText('play_seconds')).includes('Type a whole number from 1 to 600. Not saved.'))) && (await page.js(`document.querySelector(${show(box('play_seconds'))}).getAttribute('aria-invalid')`)) === 'true', await cardText('play_seconds'))
  await page.type(box('play_seconds'), 'abc')
  await page.type(box('play_seconds'), '')
  await page.sleep(1200)
  check('and never reaches the database: the last good number stays', (await rules()).play_seconds === 45 && (await cardText('play_seconds')).includes('Not saved'), show(await rules()))
  await page.shot('rules-2-refused-phone')
  await page.clickSelector('[data-rule="play_seconds"] button:not([aria-label])')
  check('"Back to 30" puts the starting number back', (await page.waitFor(async () => (await typed('play_seconds')) === '30')) && (await page.waitFor(async () => (await rules()).play_seconds === 30)) && !(await cardText('play_seconds')).includes('Back to'), show(await rules()))

  // --- Plus and minus ----------------------------------------------------------------------------
  await tapIn('full_listen_percent', 'More')
  check('plus goes one step up', (await page.waitFor(async () => (await typed('full_listen_percent')) === '85')) && (await page.waitFor(async () => (await rules()).full_listen_percent === 85)), show(await rules()))
  for (let tap = 0; tap < 3; tap++) await tapIn('full_listen_percent', 'More')
  check(
    'at the top it stops, and says how 100% is counted',
    (await page.waitFor(async () => (await typed('full_listen_percent')) === '100')) &&
      (await page.js(`document.querySelector('[data-rule="full_listen_percent"] button[aria-label^="More"]').disabled`)) === true &&
      (await cardText('full_listen_percent')).includes('counted from 98%') &&
      (await page.waitFor(async () => (await rules()).full_listen_percent === 100)),
    await cardText('full_listen_percent'),
  )
  await page.type(box('full_listen_percent'), '82')
  await tapIn('full_listen_percent', 'Less')
  check('minus goes down to the next round step', (await page.waitFor(async () => (await typed('full_listen_percent')) === '80')) && (await page.waitFor(async () => (await rules()).full_listen_percent === 80)), show(await rules()))
  await tapIn('daily_full_listen_cap', 'More')
  await tapIn('day_one_hours', 'More')
  await page.type(box('reactions_per_song'), '0')
  check(
    'the other numbers save the same way',
    await page.waitFor(async () => show(await rules()) === show({ ...START, daily_full_listen_cap: 11, day_one_hours: 25, reactions_per_song: 0 })),
    show(await rules()),
  )
  check('zero reactions is allowed, and said in words', (await cardText('reactions_per_song')).includes('nobody can react') && (await page.js(`document.querySelector('[data-rule="reactions_per_song"] button[aria-label^="Less"]').disabled`)) === true, await cardText('reactions_per_song'))

  // --- The switch ---------------------------------------------------------------------------------
  await page.clickSelector('[role="switch"]')
  check('the shuffle-lock switch saves at once', (await page.waitFor(async () => (await rules()).default_shuffle_lock === false)) && (await page.js(`document.querySelector('[role="switch"]').getAttribute('aria-checked')`)) === 'false', show(await rules()))
  await settled()
  await page.reload()
  await page.need('A change counts for listens from now on')
  check(
    'after a reload the screen shows what was saved',
    show(await Promise.all(['play_seconds', 'full_listen_percent', 'daily_full_listen_cap', 'day_one_hours', 'reactions_per_song'].map(typed))) === show(['30', '80', '11', '25', '0']) &&
      (await page.js(`document.querySelector('[role="switch"]').getAttribute('aria-checked')`)) === 'false',
    await page.text(),
  )
  await page.clickSelector('[role="switch"]')
  await page.waitFor(async () => (await rules()).default_shuffle_lock === true)

  // --- A change made while typing is not lost when the screen is left ------------------------------
  await page.type(box('daily_full_listen_cap'), '12')
  await page.click('Dashboard')
  await page.need('Hi,')
  check('a number typed right before leaving the screen is still saved', await page.waitFor(async () => (await rules()).daily_full_listen_cap === 12), show(await rules()))

  // --- A laptop-sized screen -----------------------------------------------------------------------
  await page.setSize(1280, 800, false)
  await page.goto('/admin/rules')
  await page.need('A change counts for listens from now on')
  check('the Rules screen fits a laptop screen, with the menu on the left', (await fitsScreen()) && (await page.js(`document.querySelector('aside nav a[href$="/admin/rules"]')?.getClientRects().length > 0`)), await page.text())
  await page.sleep(300)
  await page.shot('rules-3-laptop')

  check('no errors in the browser console', page.errors.length === 0, page.errors.join(' | '))
} catch (error) {
  check('the check ran to the end', false, error instanceof Error ? error.message : String(error))
} finally {
  try {
    if (api && before) {
      const back = await api.from('settings').update(before).eq('id', 1).select().single()
      check('the rules are as they were before the check', !back.error && Object.keys(before).every((name) => back.data[name] === before[name]), show(back.error ?? back.data))
    }
  } catch (error) {
    check('the rules are as they were before the check', false, String(error))
  }
  try {
    const left = removeCheckData(mine)
    check('the throwaway accounts and links are deleted', left.users + left.profiles + left.links === 0, show(left))
  } catch (error) {
    check('the throwaway accounts and links are deleted', false, String(error))
  }
  await page?.close()
}

finish()
