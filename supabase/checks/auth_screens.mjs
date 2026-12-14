// Screen check for step 1.2: drives a hidden browser through the join, login
// and reset screens, the way a friend would use them on a phone.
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
  check('the account is created and the app opens', await atHome(), await page.text())
  await page.shot('3-home')

  // The login is remembered.
  await page.reload()
  check('after a reload you are still logged in', await atHome(), await page.text())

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
