// Screen check for steps 1.2 and 1.10: drives a hidden browser through the
// join, login and reset screens, the way a friend would use them on a phone,
// and through what a new friend meets first: choosing a name and an avatar,
// the install guide, and later the small reminder to install.
//
// It uses a throwaway account on the real project and deletes it at the end.
//
// Run it from the project folder, with the app running (npm run dev):
//   npm run screens:check
// or point it at another copy of the app, such as the live site:
//   npm run screens:check -- https://<the live site address>
// Set SHOTS_DIR to a folder to keep a picture of each screen.

import { openBrowser } from './lib/browser.mjs'
import { makeLink, removeCheckData, sql, throwawayPassword, throwawayUsername } from './lib/sql.mjs'

const baseUrl = process.argv[2] ?? 'http://localhost:5173'
const USERNAME = throwawayUsername()
const firstPassword = throwawayPassword()
const secondPassword = throwawayPassword()
const mine = { usernames: [USERNAME] }

const results = []
function check(name, passed, detail = '') {
  results.push(passed)
  console.log(`${passed ? 'ok  ' : 'FAIL'} ${name}${passed || !detail ? '' : `  ->  ${String(detail).replace(/\s+/g, ' ').slice(0, 300)}`}`)
}

try {
  await fetch(baseUrl)
} catch {
  console.error(`Nothing answers at ${baseUrl}. Start the app first:  npm run dev`)
  process.exit(1)
}

let page
const show = (value) => JSON.stringify(value)
const exists = (selector) => page.js(`Boolean(document.querySelector(${show(selector)}))`)
const fitsScreen = () =>
  page.js(`document.documentElement.scrollWidth <= window.innerWidth + 1 &&
    [...document.querySelectorAll('#root *')].every((item) => item.closest('.sr-only') || item.getClientRects().length === 0 || item.getBoundingClientRect().right <= window.innerWidth + 1)`)
// The avatar as the welcome page shows it: the face, its color and the name next to it.
const preview = () =>
  page.js(`(() => { const face = document.querySelector('[data-avatar-preview]'); return face ? face.innerText.trim() + ' ' + getComputedStyle(face).backgroundColor + ' ' + document.querySelector('[data-name-preview]').innerText.trim() : '' })()`)
// Picks a face or a color by its name.
const pick = (name) => page.js(`[...document.querySelectorAll('label')].find((label) => label.querySelector('span.sr-only')?.textContent === ${show(name)}).click()`)
const installWay = () => page.js(`document.querySelector('[data-install-way]')?.dataset.installWay ?? ''`)
// The account's row, as one line: name / face / color / whether it is marked as onboarded.
const profile = () => sql(`select display_name || ' / ' || avatar_emoji || ' / ' || avatar_color || ' / ' || (onboarded_at is not null) as line from public.profiles where username = '${USERNAME}';`)[0].line
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1'
// True once the app's home page is showing for the throwaway account.
const atHome = (timeout = 25000) =>
  page.waitFor(async () => (await page.path()) === '/' && (await page.account()) === USERNAME, { timeout })
// True once the login page is showing.
const atLogin = () => page.waitFor(async () => (await page.path()) === '/login' && (await page.text()).includes('No account yet?'))
const logOut = async () => {
  await page.openAccount()
  await page.click('Log out')
  if (!(await atLogin())) throw new Error('Logging out did not lead to the login page. It shows: ' + (await page.text()))
}

try {
  removeCheckData(mine)
  const inviteCode = makeLink('screens invite')
  page = await openBrowser(baseUrl)

  // Not logged in: the home page sends you to the login page.
  await page.goto('/')
  check('logged out, the home page shows the login page', await atLogin(), await page.path())
  await page.shot('1-login')

  // The invite link.
  await page.goto(`/join/${inviteCode}`)
  check('the invite link shows the sign-up form', await page.waitText('You are invited'), await page.text())
  await page.shot('2-join')
  await page.type('input[name="username"]', USERNAME.toUpperCase())
  check('the username is turned into small letters', (await page.js(`document.querySelector('input[name="username"]').value`)) === USERNAME)
  await page.type('input[name="new-password"]', 'short')
  await page.type('input[name="repeat-password"]', 'short')
  await page.click('Create my account')
  check('a short password is caught', await page.waitText('Passwords need at least 8 characters'), await page.text())
  await page.type('input[name="new-password"]', firstPassword)
  await page.type('input[name="repeat-password"]', `${firstPassword}x`)
  await page.click('Create my account')
  check('two different passwords are caught', await page.waitText('The two passwords are not the same'), await page.text())
  await page.type('input[name="repeat-password"]', firstPassword)
  await page.click('Create my account')
  // A new friend first chooses the name and the face the others will see.
  check('the account is created and the welcome page opens', (await page.waitText('Welcome in', { timeout: 25000 })) && (await page.path()) === '/', await page.text())
  check('it starts from the account as it is: the first face and color, the username for a name', (await preview()) === `🎧 rgb(124, 58, 237) @${USERNAME}`, await preview())
  check('before that, nothing is marked in the database', profile() === `${USERNAME} / 🎧 / #7c3aed / false`, profile())
  await page.click('Continue')
  check('a name is asked for', (await page.waitText('Type the name friends should see')) && profile().endsWith('/ false'), await page.text())
  await page.type('input[name="display-name"]', '  Check Friend ')
  await pick('Fox')
  await pick('Orange')
  check('the picture follows every choice', await page.waitFor(async () => (await preview()) === '🦊 rgb(234, 88, 12) Check Friend'), await preview())
  check('the welcome page fits a phone screen', await fitsScreen())
  await page.sleep(400)
  await page.shot('3-welcome')
  await page.click('Continue')
  check('Continue leads on to the install guide', (await page.waitText('Keep MUSIC one tap away')) && (await page.text()).includes('Nice to meet you, Check Friend'), await page.text())
  check('the name (tidied) and the avatar are saved, and the account is marked', profile() === 'Check Friend / 🦊 / #ea580c / true', profile())
  check('the guide says how this browser installs the app, and has a Later button', ['desktop-menu', 'android-menu', 'button'].includes(await installWay()) && (await page.has('Later')), await installWay())
  check('it shows the app’s own icon', await page.waitFor(() => page.js(`(() => { const icon = document.querySelector('[data-install-way] img'); return Boolean(icon && icon.complete && icon.naturalWidth === 192) })()`)))
  check('the install guide fits a phone screen', await fitsScreen())
  await page.shot('3-install-guide')
  await page.click('Later')
  check('Later opens the app', await atHome(), await page.text())
  check('the account button wears the new avatar', (await page.js(`document.querySelector('header button[aria-haspopup="menu"]')?.innerText.trim() ?? ''`)) === '🦊')
  await page.shot('3-home')

  // The login is remembered.
  await page.reload()
  check('after a reload you are still logged in, and are not asked for a name again', (await atHome()) && !(await page.text()).includes('Welcome in'), await page.text())

  // The install guide stays within reach, in the account menu.
  await page.openAccount()
  await page.click('Install the app')
  check('the account menu opens the install guide', (await page.waitFor(() => exists('[role="dialog"] [data-install-way]'))) && (await page.text()).includes('Install MUSIC'), await page.text())
  await page.shot('3-install-from-menu')
  await page.click('Close')
  check('Close puts it away', await page.waitFor(async () => !(await exists('[role="dialog"]'))))

  // On an iPhone the guide shows the three steps instead.
  // An iPhone never offers to install by itself, which this browser does on
  // the live site, whatever name it goes by: that offer is kept from the app.
  const ownName = await page.js('navigator.userAgent')
  await page.setUserAgent(IPHONE)
  const offerAgain = await page.beforeLoad(`window.addEventListener('beforeinstallprompt', (event) => event.stopImmediatePropagation(), true)`)
  await page.reload()
  await atHome()
  await page.openAccount()
  await page.click('Install the app')
  check('on an iPhone the guide shows three steps: Share, Add to Home Screen, Add', (await page.waitText('Tap Share')) && (await installWay()) === 'iphone' && (await page.text()).includes('Choose Add to Home Screen') && (await page.text()).includes('Tap Add') && (await page.js(`document.querySelectorAll('[role="dialog"] ol > li').length`)) === 3, await page.text())
  check('the iPhone guide fits a phone screen', await fitsScreen())
  await page.sleep(400)
  await page.shot('3-install-iphone')
  await page.click('Close')
  await page.setUserAgent(ownName)
  await offerAgain()

  // The small reminder, on the third visit.
  await page.js(`localStorage.setItem('music.install', JSON.stringify({ count: 2, last: 0, reminded: false }))`)
  await page.reload()
  await atHome()
  check('on the third visit Home shows a small reminder to install', await page.waitText('MUSIC can live on your home screen'), await page.text())
  check('Home with the reminder fits a phone screen', await fitsScreen())
  await page.shot('3-reminder')
  await page.click('Show me how')
  check('Show me how opens the install guide', await page.waitFor(() => exists('[role="dialog"] [data-install-way]')))
  await page.click('Close')
  check('after that the reminder is gone', (await page.waitFor(async () => !(await exists('[role="dialog"]')))) && !(await page.text()).includes('MUSIC can live on your home screen'), await page.text())
  await page.reload()
  await atHome()
  check('and it does not come back', !(await page.text()).includes('MUSIC can live on your home screen') && (await page.js(`JSON.parse(localStorage.getItem('music.install')).reminded`)) === true, await page.js(`localStorage.getItem('music.install')`))

  // The name and the face can be changed later, from the account menu.
  await page.openAccount()
  await page.click('Change name and face')
  check('the account menu opens the name and face, as they are now', (await page.waitFor(() => exists('[role="dialog"] [data-avatar-preview]'))) && (await preview()) === '🦊 rgb(234, 88, 12) Check Friend' && (await page.js(`document.querySelector('input[name="display-name"]').value`)) === 'Check Friend', await preview())
  await page.type('input[name="display-name"]', 'Checked')
  await pick('Owl')
  await pick('Teal')
  check('the panel fits a phone screen', await fitsScreen())
  await page.sleep(400)
  await page.shot('3-change-profile')
  await page.click('Save')
  check('Save closes the panel and the account button wears the new face', (await page.waitFor(async () => !(await exists('[role="dialog"]')))) && (await page.waitFor(async () => (await page.js(`document.querySelector('header button[aria-haspopup="menu"]')?.innerText.trim() ?? ''`)) === '🦉')))
  check('in the database the change is saved, and the account stays marked', profile() === 'Checked / 🦉 / #0d9488 / true', profile())

  // A link opened while logged in.
  await page.goto(`/join/${inviteCode}`)
  check('a logged-in person opening a link is told to log out first', await page.waitText(`already logged in as @${USERNAME}`), await page.text())

  // Logging out.
  await page.goto('/')
  await page.openAccount()
  await page.click('Log out')
  check('Log out returns to the login page', await atLogin(), await page.path())

  // Links that no longer work.
  await page.goto(`/join/${inviteCode}`)
  check('a used link says so', await page.waitText('already used'), await page.text())
  await page.shot('4-used-link')
  await page.goto('/join/not-a-real-code')
  check('a wrong link says so', await page.waitText('not valid'), await page.text())

  // The login screen.
  await page.goto('/login')
  await page.need('No account yet?')
  await page.type('input[name="username"]', USERNAME)
  await page.type('input[name="password"]', 'definitely-wrong-pass')
  await page.click('Log in')
  check('a wrong password is refused with a clear message', await page.waitText('Wrong username or password'), await page.text())
  await page.shot('5-wrong-password')
  await page.type('input[name="password"]', firstPassword)
  await page.click('Log in')
  check('the right password logs in', await atHome(), await page.text())
  await logOut()

  // A reset link.
  const [{ id: userId }] = sql(`select id from public.profiles where username = '${USERNAME}';`)
  const resetCode = makeLink('screens reset', { kind: 'reset', userId })
  await page.goto(`/join/${resetCode}`)
  check('the reset link names the account', await page.waitText(`Pick a new password for @${USERNAME}`), await page.text())
  await page.shot('6-reset')
  await page.type('input[name="new-password"]', secondPassword)
  await page.type('input[name="repeat-password"]', secondPassword)
  await page.click('Save new password')
  check('the new password is saved and the app opens', await atHome(), await page.text())
  await logOut()
  await page.type('input[name="username"]', USERNAME)
  await page.type('input[name="password"]', firstPassword)
  await page.click('Log in')
  check('the old password no longer works', await page.waitText('Wrong username or password'), await page.text())

  // A used link whose details do log in opens the app (the answer to the
  // first try can get lost on a weak connection).
  const lostCode = makeLink('screens lost answer')
  await page.goto(`/join/${lostCode}`)
  await page.need('You are invited')
  sql(`update public.invites set redeemed_at = now() where code = '${lostCode}';`)
  await page.type('input[name="username"]', USERNAME)
  await page.type('input[name="new-password"]', secondPassword)
  await page.type('input[name="repeat-password"]', secondPassword)
  await page.click('Create my account')
  check('a link used a moment ago still opens the app', await atHome(), await page.text())
  await logOut()

  // The connection test page is open to everyone.
  await page.goto('/network-test')
  check('the connection test still passes', await page.waitText('PASS', { timeout: 20000 }), await page.text())

  check('no errors in the browser console', page.errors.length === 0, page.errors.join(' | '))
} catch (error) {
  check('the check ran to the end', false, error instanceof Error ? error.stack : String(error))
} finally {
  try {
    const left = removeCheckData(mine)
    check('the throwaway account and links are deleted', left.users + left.profiles + left.links === 0, JSON.stringify(left))
  } catch (error) {
    check('the throwaway account and links are deleted', false, String(error))
  }
  await page?.close()
}

console.log(`\n${results.filter(Boolean).length} of ${results.length} checks passed`)
process.exit(results.every(Boolean) ? 0 : 1)
