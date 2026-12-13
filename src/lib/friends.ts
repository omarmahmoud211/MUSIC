import { FunctionsHttpError } from '@supabase/supabase-js'
import type { Database } from './database.types.ts'
import { supabase } from './supabase.ts'

// What the admin's Friends screen reads and changes. The database decides who
// may do each of these: for anyone but the admin they return nothing or fail.

export type Member = Database['public']['Tables']['profiles']['Row']
export type InviteLink = Database['public']['Tables']['invites']['Row']

// How long a new link lasts.
export const INVITE_DAYS_CHOICES = [1, 7, 30] as const
export const INVITE_DAYS_DEFAULT = 7
export const RESET_HOURS = 24
export const LABEL_MAX = 40

const NO_SERVER = 'This copy of the app was built without its server settings.'
const NO_ANSWER = 'Could not reach the server. Check your connection and try again.'

// Turns a database error into a sentence for the screen.
function explain(error: { message: string; code?: string }, doing: string): Error {
  // PostgREST answers with an empty code when the request never arrived.
  if (!error.code && /fetch|network|load failed/i.test(error.message)) return new Error(NO_ANSWER)
  return new Error(`Could not ${doing}. ${error.message}`)
}

// The address a friend opens to use a link.
export function linkUrl(code: string): string {
  return new URL(`${import.meta.env.BASE_URL}join/${code}`, window.location.origin).href
}

export function isUsed(link: InviteLink): boolean {
  return link.redeemed_at !== null
}

export function isExpired(link: InviteLink, now: number = Date.now()): boolean {
  return new Date(link.expires_at).getTime() <= now
}

export interface FriendsData {
  // Everyone with an account, oldest first.
  members: Member[]
  // Every link ever made that still exists, used or not.
  links: InviteLink[]
}

export async function loadFriends(): Promise<FriendsData> {
  if (!supabase) throw new Error(NO_SERVER)
  const [members, links] = await Promise.all([
    supabase.from('profiles').select('*').order('created_at', { ascending: true }),
    supabase.from('invites').select('*').order('expires_at', { ascending: false }),
  ])
  if (members.error) throw explain(members.error, 'load your friends')
  if (links.error) throw explain(links.error, 'load the links')
  return { members: members.data, links: links.data }
}

// Makes an invite link. The database picks the code.
export async function createInviteLink(label: string, days: number): Promise<InviteLink> {
  if (!supabase) throw new Error(NO_SERVER)
  const expiresAt = new Date(Date.now() + days * 24 * 3600_000).toISOString()
  const { data, error } = await supabase
    .from('invites')
    .insert({ label: label.trim().slice(0, LABEL_MAX), kind: 'invite', expires_at: expiresAt })
    .select()
    .single()
  if (error) throw explain(error, 'create the link')
  return data
}

// Makes a link that lets one person pick a new password. Any older unused
// reset link of theirs is deleted first, so only the newest one works.
export async function createResetLink(member: Member): Promise<InviteLink> {
  if (!supabase) throw new Error(NO_SERVER)
  const old = await supabase.from('invites').delete().eq('kind', 'reset').eq('user_id', member.id).is('redeemed_at', null)
  if (old.error) throw explain(old.error, 'replace the old reset link')
  const expiresAt = new Date(Date.now() + RESET_HOURS * 3600_000).toISOString()
  const { data, error } = await supabase
    .from('invites')
    .insert({ label: `@${member.username}`, kind: 'reset', user_id: member.id, expires_at: expiresAt })
    .select()
    .single()
  if (error) throw explain(error, 'create the reset link')
  return data
}

export async function deleteLink(id: string): Promise<void> {
  if (!supabase) throw new Error(NO_SERVER)
  const { error } = await supabase.from('invites').delete().eq('id', id)
  if (error) throw explain(error, 'delete the link')
}

const REMOVE_MESSAGES: Record<string, string> = {
  not_admin: 'Only the admin can remove a friend.',
  not_logged_in: 'You are logged out. Log in again, then retry.',
  friend_not_found: 'That friend is already gone.',
  cannot_remove_yourself: 'You cannot remove your own account.',
  cannot_remove_admin: 'An admin account cannot be removed.',
}

// Deletes a friend's account for good, through the remove-friend server function.
export async function removeFriend(id: string): Promise<void> {
  if (!supabase) throw new Error(NO_SERVER)
  let failure: unknown
  try {
    const { error } = await supabase.functions.invoke('remove-friend', { body: { user_id: id } })
    if (!error) return
    failure = error
  } catch (error) {
    failure = error
  }
  if (failure instanceof FunctionsHttpError) {
    const body: unknown = await (failure.context as Response).json().catch(() => null)
    const reason = body && typeof body === 'object' && 'error' in body ? String((body as { error: unknown }).error) : ''
    throw new Error(REMOVE_MESSAGES[reason] ?? 'Could not remove this friend. Try again in a minute.')
  }
  throw new Error(NO_ANSWER)
}

// Puts text on the clipboard. Returns false if the browser refused.
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    // Older browsers, or a page that is not allowed to use the clipboard.
    try {
      const box = document.createElement('textarea')
      box.value = text
      box.setAttribute('readonly', '')
      box.style.position = 'fixed'
      box.style.opacity = '0'
      document.body.appendChild(box)
      box.select()
      const done = document.execCommand('copy')
      box.remove()
      return done
    } catch {
      return false
    }
  }
}
