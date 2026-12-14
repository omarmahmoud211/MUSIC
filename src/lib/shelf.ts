import { explain, NO_SERVER } from './errors.ts'
import { loadLibrary } from './library.ts'
import { stubRows, stubsOf, type Stub } from './stubInfo.ts'
import { supabase } from './supabase.ts'

// Profiles and shelves: who is in the group, and the ticket stubs each of
// them has collected. The database decides what of a shelf the person asking
// may see (see the stub_shelf function): only stubs of releases that are out
// for them too.

export interface Person {
  id: string
  username: string
  name: string
  emoji: string
  color: string
  // The artist. He has no stubs: the listener numbers are the friends'.
  admin: boolean
}

// Everyone in the group, by name.
export async function loadPeople(): Promise<Person[]> {
  if (!supabase) throw new Error(NO_SERVER)
  const { data, error } = await supabase.from('profiles').select('id, username, display_name, avatar_emoji, avatar_color, role').order('display_name').order('username')
  if (error) throw explain(error, 'load the profiles')
  return data.map((row) => ({ id: row.id, username: row.username, name: row.display_name, emoji: row.avatar_emoji, color: row.avatar_color, admin: row.role === 'admin' }))
}

// The stubs of one person, the newest first.
//
// asAdmin: the admin is given what friends are given: stubs of releases that
// are out.
export async function loadShelf(userId: string, asAdmin: boolean): Promise<Stub[]> {
  if (!supabase) throw new Error(NO_SERVER)
  const [rows, releases] = await Promise.all([supabase.rpc('stub_shelf', { p_user_id: userId }), loadLibrary(asAdmin)])
  if (rows.error) throw explain(rows.error, 'load the ticket stubs')
  return stubsOf(stubRows(rows.data), releases)
}
