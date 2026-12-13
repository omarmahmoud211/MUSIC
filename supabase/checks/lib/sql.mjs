// Shared by the checks in this folder: runs SQL on the real project as the
// database owner, through the Supabase CLI. The CLI must be logged in.

import { execSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const projectDir = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')

// Runs the text as one request and returns the rows of its last statement.
export function sql(text) {
  const dir = mkdtempSync(join(tmpdir(), 'music-sql-'))
  try {
    const file = join(dir, 'query.sql')
    writeFileSync(file, text)
    const out = execSync(`npx supabase db query --remote --yes -f "${file}"`, {
      cwd: projectDir,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    const start = out.indexOf('{')
    return start === -1 ? [] : (JSON.parse(out.slice(start, out.lastIndexOf('}') + 1)).rows ?? [])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

// The checks create throwaway accounts and links on the real project, then
// delete them. Two things keep that from ever touching a real friend:
//   1. every throwaway username is "chk_" plus ten random characters
//   2. every throwaway link has a label that starts with CHECK_LABEL
// An account is deleted only when both are true.
export const CHECK_LABEL = 'automatic check'
export const EMAIL_DOMAIN = 'music.invalid'

export function throwawayUsername() {
  return `chk_${randomBytes(5).toString('hex')}`
}

export function throwawayPassword() {
  return `pw-${randomBytes(12).toString('hex')}`
}

// Makes a link the way the admin screen will, and returns its code.
// kind is 'invite' or 'reset'; a reset link needs the account's id.
export function makeLink(name, { kind = 'invite', userId = null, expires = "now() + interval '1 hour'" } = {}) {
  const [row] = sql(`
    insert into public.invites (label, kind, user_id, expires_at)
    values ('${CHECK_LABEL}: ${name}', '${kind}', ${userId ? `'${userId}'` : 'null'}, ${expires})
    returning code;
  `)
  return row.code
}

// Deletes what the checks made (also leftovers of a run that crashed) and
// reports what is still there. Pass the usernames and emails of this run.
export function removeCheckData({ usernames = [], emails = [] } = {}) {
  const allEmails = [...emails, ...usernames.map((name) => `${name}@${EMAIL_DOMAIN}`)]
  const emailList = allEmails.length ? allEmails.map((email) => `'${email}'`).join(', ') : "''"
  const nameList = usernames.length ? usernames.map((name) => `'${name}'`).join(', ') : "''"
  const [left] = sql(`
    delete from auth.users u
    using public.profiles p
    where p.id = u.id
      and p.username ~ '^chk_[0-9a-f]{10}$'
      and exists (
        select 1 from public.invites i
        where i.label like '${CHECK_LABEL}:%' and (i.redeemed_by = p.id or i.user_id = p.id)
      );
    delete from auth.users where email in (${emailList});
    delete from public.invites where label like '${CHECK_LABEL}:%';
    select (select count(*) from auth.users where email in (${emailList})) as users,
           (select count(*) from public.profiles where username in (${nameList})) as profiles,
           (select count(*) from public.invites where label like '${CHECK_LABEL}:%') as links;
  `)
  return { users: Number(left.users), profiles: Number(left.profiles), links: Number(left.links) }
}
