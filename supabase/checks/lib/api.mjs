// Shared by the checks in this folder: talks to the real project the way the
// app does, with the public key only.

import { createClient } from '@supabase/supabase-js'
import { CHECK_LABEL, EMAIL_DOMAIN, makeLink, sql, throwawayPassword, throwawayUsername } from './sql.mjs'

export const url = process.env.VITE_SUPABASE_URL
export const key = process.env.VITE_SUPABASE_PUBLISHABLE_KEY
if (!url || !key) {
  console.error('Missing VITE_SUPABASE_URL or VITE_SUPABASE_PUBLISHABLE_KEY (they live in .env.local).')
  process.exit(1)
}

// A fresh client that keeps nothing between runs, like a browser with no saved login.
export const newClient = () => createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })

// Calls a server function and returns { status, body } whether it worked or not.
export async function call(client, name, body) {
  const { data, error } = await client.functions.invoke(name, { body })
  if (!error) return { status: 200, body: data }
  const response = error.context
  if (response && typeof response.json === 'function') {
    return { status: response.status, body: await response.json().catch(() => null) }
  }
  return { status: 0, body: { error: String(error.message ?? error) } }
}

export const redeem = (client, body) => call(client, 'redeem-invite', body)

// Creates a throwaway account the way a friend does, through an invite link,
// and returns its username and password. With admin, it is then made the admin.
// The account counts as onboarded (name and avatar chosen), so the app opens
// straight away; pass onboarded: false for a brand-new friend.
export async function makeAccount({ admin = false, onboarded = true } = {}) {
  const person = { username: throwawayUsername(), password: throwawayPassword() }
  const answer = await redeem(newClient(), { action: 'redeem', code: makeLink('account'), ...person })
  if (answer.status !== 200) throw new Error(`Could not create ${person.username}: ${JSON.stringify(answer)}`)
  const changes = [admin && "role = 'admin'", onboarded && 'onboarded_at = now()'].filter(Boolean)
  if (changes.length > 0) sql(`update public.profiles set ${changes.join(', ')} where username = '${person.username}';`)
  return person
}

// Logs a throwaway account in and returns its client and id.
export async function logIn(username, password) {
  const client = newClient()
  const { data, error } = await client.auth.signInWithPassword({ email: `${username}@${EMAIL_DOMAIN}`, password })
  if (error) throw new Error(`Could not log in as ${username}: ${error.message}`)
  return { client, id: data.user.id }
}

// A release counts as a check's own when its title starts with CHECK_LABEL.
// A song does when it is on such a release and on no other. A file does when
// it belongs to one of those, or when a throwaway account uploaded it.
const ON_RELEASE = (title) => `
  exists (
    select 1 from public.release_tracks t join public.releases r on r.id = t.release_id
    where t.song_id = s.id and r.title ${title} '${CHECK_LABEL}:%'
  )`
const CHECK_SONGS = `${ON_RELEASE('like')} and not ${ON_RELEASE('not like')}`
const CHECK_FILES = `
  o.bucket_id = 'media' and (
    o.owner_id in (select p.id::text from public.profiles p where p.username ~ '^chk_[0-9a-f]{10}$')
    or (split_part(o.name, '/', 1) = 'releases'
        and split_part(o.name, '/', 2) in (select r.id::text from public.releases r where r.title like '${CHECK_LABEL}:%'))
    or (split_part(o.name, '/', 1) = 'songs'
        and split_part(o.name, '/', 2) in (select s.id::text from public.songs s where ${CHECK_SONGS}))
  )`

// Deletes the releases, songs and files the checks made (also leftovers of a
// run that crashed) and reports what is still there. Files can only be deleted
// through the storage service, so this needs the client of a logged-in admin.
// Call it before the throwaway accounts are deleted.
//
// "songs" in the answer counts every song that is on no release at all. The
// app never leaves one behind, so any such song is a leftover.
export async function removeCheckReleases(client) {
  const names = sql(`select o.name from storage.objects o where ${CHECK_FILES};`).map((row) => row.name)
  if (names.length > 0) {
    const { error } = await client.storage.from('media').remove(names)
    if (error) throw new Error(`Could not delete the check's files: ${error.message}`)
  }
  const [left] = sql(`
    delete from public.songs s where ${CHECK_SONGS};
    delete from public.releases where title like '${CHECK_LABEL}:%';
    select (select count(*) from public.releases where title like '${CHECK_LABEL}:%') as releases,
           (select count(*) from public.songs s where not exists (select 1 from public.release_tracks t where t.song_id = s.id)) as songs,
           (select count(*) from storage.objects o where ${CHECK_FILES}) as files;
  `)
  return { releases: Number(left.releases), songs: Number(left.songs), files: Number(left.files) }
}

// Collects results and prints them. finish() ends the program with the right exit code.
export function reporter() {
  const results = []
  return {
    check(name, passed, detail = '') {
      results.push(Boolean(passed))
      const note = passed || !detail ? '' : `  ->  ${String(detail).replace(/\s+/g, ' ').slice(0, 400)}`
      console.log(`${passed ? 'ok  ' : 'FAIL'} ${name}${note}`)
    },
    finish() {
      const failed = results.filter((passed) => !passed).length
      console.log(`\n${results.length - failed} of ${results.length} checks passed`)
      process.exit(failed ? 1 : 0)
    },
  }
}
