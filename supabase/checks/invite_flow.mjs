// End-to-end check of the invite and reset links (step 1.2).
//
// It talks to the real project the same way the app does (public key only),
// using a throwaway account that it creates and then deletes:
//   1. public sign-up is refused
//   2. a bad, expired or used link is refused
//   3. a good invite link creates an account that can log in
//   4. the new account is an ordinary listener and cannot promote itself
//   5. a reset link sets a new password and the old one stops working
//
// Run it from the project folder:   npm run invite:check
// It needs the Supabase CLI to be logged in (it creates the test links with it).

import { createClient } from '@supabase/supabase-js'
import {
  EMAIL_DOMAIN,
  makeLink,
  removeCheckData,
  sql,
  throwawayPassword,
  throwawayUsername,
} from './lib/sql.mjs'

const url = process.env.VITE_SUPABASE_URL
const key = process.env.VITE_SUPABASE_PUBLISHABLE_KEY
if (!url || !key) {
  console.error('Missing VITE_SUPABASE_URL or VITE_SUPABASE_PUBLISHABLE_KEY (they live in .env.local).')
  process.exit(1)
}

const USERNAME = throwawayUsername()
const EMAIL = `${USERNAME}@${EMAIL_DOMAIN}`
const SIGNUP_EMAIL = `${throwawayUsername()}@${EMAIL_DOMAIN}`
const firstPassword = throwawayPassword()
const secondPassword = throwawayPassword()
const mine = { usernames: [USERNAME], emails: [SIGNUP_EMAIL] }

const results = []
function check(name, passed, detail = '') {
  results.push({ name, passed })
  console.log(`${passed ? 'ok  ' : 'FAIL'} ${name}${passed || !detail ? '' : `  ->  ${detail}`}`)
}

// A fresh client that keeps nothing between runs, like a browser with no saved login.
const newClient = () => createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })

async function redeem(client, body) {
  const { data, error } = await client.functions.invoke('redeem-invite', { body })
  if (!error) return { status: 200, body: data }
  const response = error.context
  if (response && typeof response.json === 'function') {
    return { status: response.status, body: await response.json().catch(() => null) }
  }
  return { status: 0, body: { error: String(error.message ?? error) } }
}

try {
  removeCheckData(mine)
  const links = {
    good: makeLink('invite'),
    second: makeLink('second invite'),
    expired: makeLink('expired', { expires: "now() - interval '1 minute'" }),
  }

  const visitor = newClient()

  // 1. Accounts can only come from an invite link.
  const signUp = await visitor.auth.signUp({ email: SIGNUP_EMAIL, password: firstPassword })
  check('public sign-up is refused', Boolean(signUp.error), `it answered: ${JSON.stringify(signUp.data)}`)
  const guest = await newClient().auth.signInAnonymously()
  check('logging in as a nameless guest is refused', Boolean(guest.error), 'a guest session was created')

  // 2. The function refuses callers without the app's key, and answers browsers' permission checks.
  const noKey = await fetch(`${url}/functions/v1/redeem-invite`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ action: 'check', code: links.good }),
  })
  check('a call without the app key is refused', noKey.status === 401, `status ${noKey.status}`)
  const preflight = await fetch(`${url}/functions/v1/redeem-invite`, {
    method: 'OPTIONS',
    headers: {
      origin: 'https://example.github.io',
      'access-control-request-method': 'POST',
      'access-control-request-headers': 'authorization, apikey, content-type, x-client-info',
    },
  })
  check(
    'browsers on other sites are allowed to call it (CORS)',
    preflight.ok && preflight.headers.get('access-control-allow-origin') === '*',
    `status ${preflight.status}, allow-origin ${preflight.headers.get('access-control-allow-origin')}`,
  )

  // 3. Links that must not work.
  let answer = await redeem(visitor, { action: 'check', code: 'f'.repeat(32) })
  check('an unknown link is refused', answer.status === 404 && answer.body?.error === 'invite_not_found', JSON.stringify(answer))
  answer = await redeem(visitor, { action: 'check', code: links.expired })
  check('an expired link is refused', answer.status === 410 && answer.body?.error === 'invite_expired', JSON.stringify(answer))
  answer = await redeem(visitor, { action: 'redeem', code: links.expired, username: USERNAME, password: firstPassword })
  check('an expired link cannot create an account', answer.status === 410, JSON.stringify(answer))

  // 4. A good invite link.
  answer = await redeem(visitor, { action: 'check', code: links.good })
  check('a good invite link is accepted', answer.status === 200 && answer.body?.kind === 'invite', JSON.stringify(answer))
  answer = await redeem(visitor, { action: 'redeem', code: links.good, username: 'Bad Name!', password: firstPassword })
  check('a bad username is refused', answer.status === 400 && answer.body?.error === 'username_invalid', JSON.stringify(answer))
  answer = await redeem(visitor, { action: 'redeem', code: links.good, username: USERNAME, password: 'short' })
  check('a short password is refused', answer.status === 400 && answer.body?.error === 'password_invalid', JSON.stringify(answer))
  // 40 Arabic letters are 80 bytes, more than the login system can keep.
  answer = await redeem(visitor, { action: 'redeem', code: links.good, username: USERNAME, password: 'م'.repeat(40) })
  check('a password that is too long is refused', answer.status === 400 && answer.body?.error === 'password_invalid', JSON.stringify(answer))
  answer = await redeem(visitor, { action: 'redeem', code: links.good, username: USERNAME, password: firstPassword })
  check('the invite link creates the account', answer.status === 200 && answer.body?.username === USERNAME, JSON.stringify(answer))
  answer = await redeem(visitor, { action: 'redeem', code: links.good, username: throwawayUsername(), password: firstPassword })
  check('the same link cannot be used twice', answer.status === 410 && answer.body?.error === 'invite_used', JSON.stringify(answer))

  // A second link cannot take a username that is in use, and is not used up by trying.
  answer = await redeem(visitor, { action: 'redeem', code: links.second, username: USERNAME.toUpperCase(), password: firstPassword })
  check('a taken username is refused', answer.status === 409 && answer.body?.error === 'username_taken', JSON.stringify(answer))
  answer = await redeem(visitor, { action: 'check', code: links.second })
  check('a refused try does not use up the link', answer.status === 200 && answer.body?.kind === 'invite', JSON.stringify(answer))

  // 5. The new account.
  const friend = newClient()
  const login = await friend.auth.signInWithPassword({ email: EMAIL, password: firstPassword })
  check('the new account can log in', !login.error && Boolean(login.data.session), login.error?.message)
  const userId = login.data.user?.id

  const me = await friend.from('profiles').select('*').eq('id', userId).maybeSingle()
  check(
    'it has a listener profile',
    me.data?.username === USERNAME && me.data?.role === 'listener' && me.data?.display_name === USERNAME,
    JSON.stringify(me.data ?? me.error),
  )
  const promote = await friend.from('profiles').update({ role: 'admin' }).eq('id', userId).select()
  check('it cannot make itself admin', Boolean(promote.error), JSON.stringify(promote.data))
  const rename = await friend.from('profiles').update({ display_name: 'Check' }).eq('id', userId).select()
  check('it can change its own display name', rename.data?.[0]?.display_name === 'Check', JSON.stringify(rename.error))
  const invites = await friend.from('invites').select('id')
  check('it cannot see invite links', !invites.error && invites.data.length === 0, JSON.stringify(invites.data ?? invites.error))
  const ownLink = await friend.from('invites').insert({ label: 'mine', expires_at: new Date(Date.now() + 3600e3).toISOString() }).select()
  check('it cannot create invite links', Boolean(ownLink.error), JSON.stringify(ownLink.data))
  const rules = await friend.from('settings').select('play_seconds').maybeSingle()
  check('it can read the listen rules', rules.data?.play_seconds > 0, JSON.stringify(rules.error))
  const weak = await friend.auth.updateUser({ password: 'short7!' })
  check('it cannot switch to a short password', Boolean(weak.error), 'a 7-character password was accepted')
  await friend.auth.signOut({ scope: 'local' })

  const used = sql(`
    select redeemed_at is not null as used, redeemed_by = '${userId}' as by_user
    from public.invites where redeemed_by = '${userId}';
  `)[0]
  check('the link is marked as used by that account', used?.used === true && used?.by_user === true, JSON.stringify(used))

  // 6. A reset link for that account.
  const resetCode = makeLink('reset', { kind: 'reset', userId })
  answer = await redeem(visitor, { action: 'check', code: resetCode })
  check('a reset link shows whose it is', answer.status === 200 && answer.body?.kind === 'reset' && answer.body?.username === USERNAME, JSON.stringify(answer))
  answer = await redeem(visitor, { action: 'redeem', code: resetCode, password: secondPassword })
  check('the reset link sets a new password', answer.status === 200 && answer.body?.kind === 'reset', JSON.stringify(answer))
  answer = await redeem(visitor, { action: 'redeem', code: resetCode, password: firstPassword })
  check('the reset link cannot be used twice', answer.status === 410, JSON.stringify(answer))

  const oldLogin = await newClient().auth.signInWithPassword({ email: EMAIL, password: firstPassword })
  check('the old password no longer works', oldLogin.error?.code === 'invalid_credentials', oldLogin.error?.code ?? 'it logged in')
  const newLogin = await newClient().auth.signInWithPassword({ email: EMAIL, password: secondPassword })
  check('the new password works', !newLogin.error && Boolean(newLogin.data.session), newLogin.error?.message)
} catch (error) {
  check('the check ran to the end', false, error instanceof Error ? error.message : String(error))
} finally {
  try {
    const left = removeCheckData(mine)
    check('the throwaway account and links are deleted', left.users + left.profiles + left.links === 0, JSON.stringify(left))
  } catch (error) {
    check('the throwaway account and links are deleted', false, error instanceof Error ? error.message : String(error))
  }
}

const failed = results.filter((result) => !result.passed).length
console.log(`\n${results.length - failed} of ${results.length} checks passed`)
process.exit(failed ? 1 : 0)
