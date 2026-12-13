import type { Database } from './database.types.ts'
import { explain, NO_SERVER } from './errors.ts'
import { supabase } from './supabase.ts'

// Credits: who did what (a role and a name), for one song or for a whole
// release. Featured artists are not credits: they live with the song and show
// in its title line. Only the admin can change credits; friends read the
// credits of what they may play.

export type Credit = Database['public']['Tables']['credits']['Row']
// A credit belongs to a release or to a song, never both.
export type CreditOwner = { releaseId: string } | { songId: string }

export const CREDIT_ROLE_MAX = 60
export const CREDIT_NAME_MAX = 100
// Offered while typing a role. Any other role can be typed too.
export const ROLE_IDEAS = ['Producer', 'Writer', 'Composer', 'Vocals', 'Mixing', 'Mastering', 'Guitar', 'Bass', 'Drums', 'Keys', 'Cover art', 'Recorded at']

export type CreditChanges = Partial<Pick<Credit, 'role' | 'name'>>

const tidy = (text: string, max: number) => text.replace(/\s+/g, ' ').trim().slice(0, max).trim()

// The credits of a release or a song, in the order they were added.
export async function loadCredits(owner: CreditOwner): Promise<Credit[]> {
  if (!supabase) throw new Error(NO_SERVER)
  const query = supabase.from('credits').select('*')
  const { data, error } = await ('releaseId' in owner ? query.eq('release_id', owner.releaseId) : query.eq('song_id', owner.songId))
    .order('position')
    .order('id')
  if (error) throw explain(error, 'load the credits')
  return data
}

// Adds a credit after the ones that are there. `after` is the position of the
// last of those (0 when there are none).
export async function addCredit(owner: CreditOwner, role: string, name: string, after: number): Promise<Credit> {
  if (!supabase) throw new Error(NO_SERVER)
  const { data, error } = await supabase
    .from('credits')
    .insert({
      ...('releaseId' in owner ? { release_id: owner.releaseId } : { song_id: owner.songId }),
      role: tidy(role, CREDIT_ROLE_MAX),
      name: tidy(name, CREDIT_NAME_MAX),
      position: after + 1,
    })
    .select()
    .single()
  if (error) throw explain(error, 'add the credit')
  return data
}

export async function saveCredit(id: string, changes: CreditChanges): Promise<Credit> {
  if (!supabase) throw new Error(NO_SERVER)
  const tidied: CreditChanges = {}
  if (changes.role !== undefined) tidied.role = tidy(changes.role, CREDIT_ROLE_MAX)
  if (changes.name !== undefined) tidied.name = tidy(changes.name, CREDIT_NAME_MAX)
  const { data, error } = await supabase.from('credits').update(tidied).eq('id', id).select().single()
  if (error) throw explain(error, 'save the credit')
  return data
}

export async function removeCredit(id: string): Promise<void> {
  if (!supabase) throw new Error(NO_SERVER)
  const { data, error } = await supabase.from('credits').delete().eq('id', id).select('id')
  if (error) throw explain(error, 'remove the credit')
  if (data.length === 0) throw new Error('Could not remove the credit. It no longer exists, or only the admin may do this.')
}
