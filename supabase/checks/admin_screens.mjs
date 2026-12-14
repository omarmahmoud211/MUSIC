// Screen check for step 1.3: drives a hidden browser through the admin panel
// and its Friends screen, on a phone-sized screen and then a laptop-sized one.
//
// It uses throwaway accounts on the real project (one is made admin for the
// length of the check) and deletes them at the end. Real friends and real
// links may be on the screen too, so every step looks only at its own cards.
//
// Run it with the other screen checks:   npm run screens:check
// or alone:   node --env-file=.env.local supabase/checks/admin_screens.mjs [address of the app]

import { newClient, redeem, reporter } from './lib/api.mjs'
import { openBrowser } from './lib/browser.mjs'
import { CHECK_LABEL, makeLink, removeCheckData, sql, throwawayPassword, throwawayUsername } from './lib/sql.mjs'

const baseUrl = process.argv[2] ?? 'http://localhost:5173'
const admin = { username: throwawayUsername(), password: throwawayPassword() }
const friend = { username: throwawayUsername(), password: throwawayPassword() }
const newcomer = { username: throwawayUsername(), password: throwawayPassword() }
const mine = { usernames: [admin.username, friend.username, newcomer.username] }
const linkName = `${CHECK_LABEL}: made on screen`
const resetName = `New password for @${friend.username}`

const LINK_CARDS = 'section[aria-labelledby="links-heading"] li'
const MEMBER_CARDS = 'section[aria-labelledby="joined-heading"] li'

const { check, finish } = reporter()

try {
  await fetch(baseUrl)
} catch {
  console.error(`Nothing answers at ${baseUrl}. Start the app first:  npm run dev`)
  process.exit(1)
}

let page
const logIn = async (person) => {
  await page.goto('/login')
  await page.need('No account yet?')
  await page.type('input[name="username"]', person.username)
  await page.type('input[name="password"]', person.password)
  await page.click('Log in')
  const home = async () => (await page.path()) === '/' && (await page.account()) === person.username
  if (!(await page.waitFor(home, { timeout: 25000 }))) {
    throw new Error(`Could not log in as ${person.username}. The page shows: ${await page.text()}`)
  }
}
const logOut = async () => {
  await page.goto('/')
  await page.openAccount()
  await page.click('Log out')
  await page.need('No account yet?')
}
// True when the page is not wider than the screen (nothing sticks out sideways).
const fitsScreen = () => page.js('document.documentElement.scrollWidth <= window.innerWidth + 1')
const count = (query) => Number(sql(query)[0].n)
const friendsText = () => {
  const n = count(`select count(*) as n from public.profiles where role <> 'admin';`)
  return n === 1 ? '1 friend' : `${n} friends`
}
// Is there a card (in one of the two lists) that contains these words?
const hasCard = (cards, words) =>
  page.js(`[...document.querySelectorAll(${JSON.stringify(cards)})].some((card) => card.innerText.includes(${JSON.stringify(words)}))`)
// The link shown in the link card that contains these words.
const linkIn = (words) =>
  page.js(
    `(() => { const card = [...document.querySelectorAll(${JSON.stringify(LINK_CARDS)})].find((item) => item.innerText.includes(${JSON.stringify(words)})); return card?.querySelector('input[aria-label="The link"]')?.value ?? '' })()`,
  )
const codeOf = (link) => link.split('/join/')[1] ?? ''

try {
  removeCheckData(mine)
  const visitor = newClient()
  for (const person of [admin, friend]) {
    const answer = await redeem(visitor, { action: 'redeem', code: makeLink('admin screens'), ...person })
    if (answer.status !== 200) throw new Error(`Could not create ${person.username}: ${JSON.stringify(answer)}`)
  }
  // Both have chosen their name and avatar already, so the app opens straight away.
  sql(`update public.profiles set onboarded_at = now(), role = case when username = '${admin.username}' then 'admin'::public.user_role else role end where username in ('${admin.username}', '${friend.username}');`)

  page = await openBrowser(baseUrl)

  // A friend has no way in.
  await logIn(friend)
  await page.openAccount()
  check('a friend has no admin button in the account menu', !(await page.has('Open the admin panel')), await page.text())
  await page.goto('/admin/friends')
  check('a friend who types the admin address is refused', await page.waitText('Admin only'), await page.text())
  check('and sees nothing from the Friends screen', !(await page.text()).includes('Invite a friend'), await page.text())
  await logOut()

  // The admin gets in.
  await logIn(admin)
  await page.openAccount()
  await page.click('Open the admin panel')
  check('the admin button opens the dashboard', (await page.waitText('Hi,')) && (await page.path()) === '/admin', await page.path())
  const friendCount = count(`select count(*) as n from public.profiles where role <> 'admin';`)
  check('the dashboard counts the friends', await page.waitFor(async () => new RegExp(`Friends\\s+${friendCount}\\s`).test(await page.text())), await page.text())
  await page.shot('admin-1-dashboard-phone')
  check('the dashboard fits a phone screen', await fitsScreen())

  // The menu along the bottom of a phone.
  await page.click('Friends')
  check('the bottom menu opens the Friends screen', (await page.waitText('Invite a friend')) && (await page.path()) === '/admin/friends', await page.path())
  check('it lists who joined', (await page.waitFor(() => hasCard(MEMBER_CARDS, `@${friend.username}`))) && (await page.text()).includes(friendsText()), await page.text())
  check('the admin is marked as you', await hasCard(MEMBER_CARDS, 'You'), await page.text())
  await page.shot('admin-2-friends-phone')

  // Create an invite link.
  await page.type('input[name="label"]', linkName)
  await page.click('1 day')
  await page.click('Create invite link')
  check('a new invite link shows up', await page.waitFor(() => hasCard(LINK_CARDS, linkName)), await page.text())
  const shownLink = await linkIn(linkName)
  check('the link is a full address with a 32-character code', shownLink.startsWith(`${baseUrl.replace(/\/+$/, '')}/join/`) && /^[0-9a-f]{32}$/.test(codeOf(shownLink)), shownLink)
  const hours = Number(sql(`select extract(epoch from (expires_at - now())) / 3600 as n from public.invites where code = '${codeOf(shownLink)}';`)[0]?.n)
  // The app counts the day from this computer's clock and the answer here is
  // measured with the server's, so the two may be some seconds apart.
  check('it was saved to last 1 day', hours > 23.9 && hours < 24.1, `${hours} hours`)
  await page.click('Copy link', { within: LINK_CARDS, containing: linkName })
  const copied = await page.waitFor(async () => (await page.js('navigator.clipboard.readText().catch(() => "")')) === shownLink, { timeout: 5000 })
  check('Copy link puts the link on the clipboard', copied && (await hasCard(LINK_CARDS, 'Copied')), await page.js('navigator.clipboard.readText().catch((error) => String(error))'))
  await page.shot('admin-3-new-link-phone')
  check('the Friends screen fits a phone screen', await fitsScreen())

  // Someone joins with that link.
  let answer = await redeem(visitor, { action: 'redeem', code: codeOf(shownLink), ...newcomer })
  check('the link made on screen works', answer.status === 200, JSON.stringify(answer))
  await page.click('Refresh')
  check('after Refresh the newcomer is listed, with the name of their link', await page.waitFor(async () =>
    (await hasCard(MEMBER_CARDS, `@${newcomer.username}`)) && (await hasCard(MEMBER_CARDS, `link: ${linkName}`)) && (await page.text()).includes(friendsText()),
  ), await page.text())
  check('and the used link is no longer waiting', !(await hasCard(LINK_CARDS, linkName)), await page.text())

  // A link for a forgotten password.
  await page.click('New password link', { within: MEMBER_CARDS, containing: `@${friend.username}` })
  check('a reset link shows up for that friend', await page.waitFor(() => hasCard(LINK_CARDS, resetName)), await page.text())
  const resetLink = await linkIn(resetName)
  answer = await redeem(visitor, { action: 'check', code: codeOf(resetLink) })
  check('the reset link belongs to that friend', answer.status === 200 && answer.body?.kind === 'reset' && answer.body?.username === friend.username, JSON.stringify(answer))
  await page.click('New password link', { within: MEMBER_CARDS, containing: `@${friend.username}` })
  const replaced = await page.waitFor(async () => {
    const link = await linkIn(resetName)
    return link !== '' && link !== resetLink
  })
  check('asking again replaces the old reset link', replaced && count(`select count(*) as n from public.invites where kind = 'reset' and redeemed_at is null and label = '@${friend.username}';`) === 1)
  answer = await redeem(visitor, { action: 'check', code: codeOf(resetLink) })
  check('and the old reset link stops working', answer.status === 404, JSON.stringify(answer))
  await page.shot('admin-4-reset-link-phone')

  // Delete a link.
  await page.click('Delete', { within: LINK_CARDS, containing: resetName })
  check('deleting a link asks first', await page.waitText('It stops working right away'), await page.text())
  await page.click('Cancel', { within: LINK_CARDS, containing: resetName })
  check('Cancel keeps the link', await page.waitFor(() => hasCard(LINK_CARDS, 'Copy link')), await page.text())
  await page.click('Delete', { within: LINK_CARDS, containing: resetName })
  await page.click('Yes, delete', { within: LINK_CARDS, containing: resetName })
  const deleted = await page.waitFor(async () => !(await hasCard(LINK_CARDS, resetName)))
  check('Yes deletes the link', deleted && count(`select count(*) as n from public.invites where kind = 'reset' and label = '@${friend.username}';`) === 0, await page.text())

  // The admin's own card.
  const adminHasRemove = await page.js(
    `(() => { const card = [...document.querySelectorAll(${JSON.stringify(MEMBER_CARDS)})].find((item) => item.innerText.includes('@${admin.username}')); return [...card.querySelectorAll('button')].some((button) => button.innerText.trim() === 'Remove') })()`,
  )
  check('the admin has no Remove button', !adminHasRemove)

  // Remove a friend.
  await page.click('Remove', { within: MEMBER_CARDS, containing: `@${friend.username}` })
  check('removing a friend asks first', await page.waitText('This cannot be undone'), await page.text())
  await page.shot('admin-5-remove-phone')
  await page.click('Yes, remove', { within: MEMBER_CARDS, containing: `@${friend.username}` })
  check('the removed friend leaves the list', await page.waitFor(async () => !(await hasCard(MEMBER_CARDS, `@${friend.username}`))), await page.text())
  check('and the account is deleted', count(`select count(*) as n from auth.users where email = '${friend.username}@music.invalid';`) === 0)
  check('the other friend is still there', count(`select count(*) as n from public.profiles where username = '${newcomer.username}';`) === 1 && (await hasCard(MEMBER_CARDS, `@${newcomer.username}`)))

  // A laptop-sized screen: the menu moves to the left side.
  await page.setSize(1280, 800, false)
  await page.reload()
  await page.need('Who joined')
  const layout = await page.js(`({
    side: getComputedStyle(document.querySelector('aside')).display !== 'none',
    bottom: [...document.querySelectorAll('nav')].some((nav) => getComputedStyle(nav).position === 'fixed' && getComputedStyle(nav).display !== 'none'),
  })`)
  check('on a laptop the menu is on the left and the bottom menu is gone', layout.side && !layout.bottom, JSON.stringify(layout))
  await page.shot('admin-6-friends-laptop')
  await page.click('Dashboard')
  check('the side menu opens the dashboard', (await page.waitText('Hi,')) && (await page.path()) === '/admin', await page.path())
  await page.click('← Back to the app')
  check('Back to the app returns to the home page', await page.waitFor(async () => (await page.path()) === '/'), await page.path())
  await page.goto('/admin/nothing-here')
  check('an unknown admin address says so', await page.waitText('Go to the dashboard'), await page.text())

  check('no errors in the browser console', page.errors.length === 0, page.errors.join(' | '))
} catch (error) {
  check('the check ran to the end', false, error instanceof Error ? error.message : String(error))
} finally {
  try {
    const left = removeCheckData(mine)
    check('the throwaway accounts and links are deleted', left.users + left.profiles + left.links === 0, JSON.stringify(left))
  } catch (error) {
    check('the throwaway accounts and links are deleted', false, String(error))
  }
  await page?.close()
}

finish()
