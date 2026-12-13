// End-to-end check of what the admin's Friends screen does (step 1.3).
//
// It talks to the real project the same way the app does (public key only),
// with three throwaway accounts that it creates and then deletes: one is made
// admin for the length of the check, the other two are ordinary friends.
//   1. only the admin can create, read, change and delete links
//   2. the app can never choose a link's code or mark a link used
//   3. only the admin can remove a friend, and never themselves or an admin
//   4. a removed friend loses access at once, even on a device still logged in
//
// Run it from the project folder:   npm run friends:check
// It needs the Supabase CLI to be logged in.

import { call, logIn, newClient, redeem, reporter } from './lib/api.mjs'
import { CHECK_LABEL, makeLink, removeCheckData, sql, throwawayPassword, throwawayUsername } from './lib/sql.mjs'

const admin = { username: throwawayUsername(), password: throwawayPassword() }
const friend = { username: throwawayUsername(), password: throwawayPassword() }
const other = { username: throwawayUsername(), password: throwawayPassword() }
const mine = { usernames: [admin.username, friend.username, other.username] }

const { check, finish } = reporter()
const inAnHour = () => new Date(Date.now() + 3600e3).toISOString()
const show = (result) => JSON.stringify(result.data ?? result.error ?? result)

try {
  removeCheckData(mine)

  // Three accounts, made the normal way through invite links.
  const visitor = newClient()
  for (const person of [admin, friend, other]) {
    const answer = await redeem(visitor, { action: 'redeem', code: makeLink('friends check'), ...person })
    if (answer.status !== 200) throw new Error(`Could not create ${person.username}: ${JSON.stringify(answer)}`)
  }
  sql(`update public.profiles set role = 'admin' where username = '${admin.username}';`)
  Object.assign(admin, await logIn(admin.username, admin.password))
  Object.assign(friend, await logIn(friend.username, friend.password))
  Object.assign(other, await logIn(other.username, other.password))

  // 1. Links, as the admin.
  const made = await admin.client
    .from('invites')
    .insert({ label: `${CHECK_LABEL}: made by admin`, expires_at: inAnHour() })
    .select()
    .single()
  check('the admin can create an invite link', made.data?.code?.length === 32 && made.data.kind === 'invite', show(made))
  const ownCode = await admin.client
    .from('invites')
    .insert({ label: `${CHECK_LABEL}: own code`, expires_at: inAnHour(), code: 'a'.repeat(32) })
    .select()
  check('the app cannot choose the code of a link', Boolean(ownCode.error), show(ownCode))
  const reset = await admin.client
    .from('invites')
    .insert({ label: `${CHECK_LABEL}: reset`, kind: 'reset', user_id: friend.id, expires_at: inAnHour() })
    .select()
    .single()
  check('the admin can create a reset link for a friend', reset.data?.kind === 'reset' && reset.data.user_id === friend.id, show(reset))
  const noOwner = await admin.client
    .from('invites')
    .insert({ label: `${CHECK_LABEL}: reset for nobody`, kind: 'reset', expires_at: inAnHour() })
    .select()
  check('a reset link must belong to someone', Boolean(noOwner.error), show(noOwner))
  const list = await admin.client.from('invites').select('id, code, label')
  check('the admin can read the links', (list.data ?? []).some((row) => row.id === made.data?.id), show(list))
  const used = await admin.client.from('invites').update({ redeemed_at: new Date().toISOString() }).eq('id', made.data?.id).select()
  check('the app cannot mark a link used', Boolean(used.error), show(used))
  const longer = await admin.client
    .from('invites')
    .update({ expires_at: new Date(Date.now() + 2 * 3600e3).toISOString() })
    .eq('id', made.data?.id)
    .select()
  check('the admin can change when a link expires', longer.data?.length === 1, show(longer))
  const everyone = await admin.client.from('profiles').select('id, username, role')
  check(
    'the admin sees who joined',
    [admin, friend, other].every((person) => (everyone.data ?? []).some((row) => row.username === person.username)),
    show(everyone),
  )

  // The reset link really works for the friend.
  const newPassword = throwawayPassword()
  const resetUsed = await redeem(visitor, { action: 'redeem', code: reset.data?.code, password: newPassword })
  check('the reset link made by the admin works', resetUsed.status === 200 && resetUsed.body?.username === friend.username, JSON.stringify(resetUsed))
  friend.password = newPassword

  // 2. Links, as a friend.
  const friendList = await friend.client.from('invites').select('id')
  check('a friend cannot read the links', !friendList.error && friendList.data.length === 0, show(friendList))
  const friendDelete = await friend.client.from('invites').delete().eq('id', made.data?.id).select()
  check('a friend cannot delete a link', (friendDelete.data ?? []).length === 0, show(friendDelete))
  const gone = await admin.client.from('invites').delete().eq('id', made.data?.id).select()
  check('the admin can delete a link', gone.data?.length === 1, show(gone))

  // 3. Removing a friend: who may, and whom.
  let answer = await call(visitor, 'remove-friend', { user_id: other.id })
  check('someone who is not logged in cannot remove a friend', answer.status === 401, JSON.stringify(answer))
  answer = await call(friend.client, 'remove-friend', { user_id: other.id })
  check('a friend cannot remove another friend', answer.status === 403 && answer.body?.error === 'not_admin', JSON.stringify(answer))
  answer = await call(friend.client, 'remove-friend', { user_id: admin.id })
  check('a friend cannot remove the admin', answer.status === 403 && answer.body?.error === 'not_admin', JSON.stringify(answer))
  answer = await call(admin.client, 'remove-friend', { user_id: 'not-an-id' })
  check('a bad id is refused', answer.status === 400 && answer.body?.error === 'bad_request', JSON.stringify(answer))
  answer = await call(admin.client, 'remove-friend', { user_id: '00000000-0000-4000-8000-000000000000' })
  check('an unknown id is refused', answer.status === 404 && answer.body?.error === 'friend_not_found', JSON.stringify(answer))
  answer = await call(admin.client, 'remove-friend', { user_id: admin.id })
  check('the admin cannot remove themselves', answer.status === 400 && answer.body?.error === 'cannot_remove_yourself', JSON.stringify(answer))
  sql(`update public.profiles set role = 'admin' where username = '${other.username}';`)
  answer = await call(admin.client, 'remove-friend', { user_id: other.id })
  check('an admin cannot be removed', answer.status === 400 && answer.body?.error === 'cannot_remove_admin', JSON.stringify(answer))
  sql(`update public.profiles set role = 'listener' where username = '${other.username}';`)
  const stillThere = sql(`select count(*) as n from public.profiles where username in ('${friend.username}', '${other.username}');`)[0]
  check('nobody was removed by the refused tries', Number(stillThere.n) === 2, JSON.stringify(stillThere))

  // 4. The admin removes the friend.
  const before = await friend.client.from('profiles').select('id')
  check('before removal the friend can read profiles', (before.data ?? []).length >= 3, show(before))
  answer = await call(admin.client, 'remove-friend', { user_id: friend.id })
  check('the admin can remove a friend', answer.status === 200 && answer.body?.removed === true && answer.body?.username === friend.username, JSON.stringify(answer))

  const after = await friend.client.from('profiles').select('id')
  check('the removed friend reads nothing, on a device still logged in', !after.error && after.data.length === 0, show(after))
  const rules = await friend.client.from('settings').select('play_seconds')
  check('the removed friend cannot read the listen rules', (rules.data ?? []).length === 0, show(rules))
  const again = await newClient().auth.signInWithPassword({ email: `${friend.username}@music.invalid`, password: friend.password })
  check('the removed friend cannot log in again', again.error?.code === 'invalid_credentials', again.error?.code ?? 'it logged in')
  const left = sql(`
    select (select count(*) from auth.users where email = '${friend.username}@music.invalid') as logins,
           (select count(*) from public.profiles where username = '${friend.username}') as profiles,
           (select count(*) from public.invites where user_id = '${friend.id}' or redeemed_by = '${friend.id}') as links,
           (select count(*) from public.profiles where username = '${other.username}') as other_friend;
  `)[0]
  check(
    'the login, the profile and the links of the removed friend are gone, and nobody else was touched',
    Number(left.logins) === 0 && Number(left.profiles) === 0 && Number(left.links) === 0 && Number(left.other_friend) === 1,
    JSON.stringify(left),
  )
  answer = await call(admin.client, 'remove-friend', { user_id: friend.id })
  check('removing the same friend twice is refused', answer.status === 404, JSON.stringify(answer))
} catch (error) {
  check('the check ran to the end', false, error instanceof Error ? error.message : String(error))
} finally {
  try {
    const left = removeCheckData(mine)
    check('the throwaway accounts and links are deleted', left.users + left.profiles + left.links === 0, JSON.stringify(left))
  } catch (error) {
    check('the throwaway accounts and links are deleted', false, error instanceof Error ? error.message : String(error))
  }
}

finish()
