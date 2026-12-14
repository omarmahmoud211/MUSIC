import { explain, NO_SERVER } from './errors.ts'
import { supabase } from './supabase.ts'

// Who has seen which release tour. The database keeps it, so a tour plays by
// itself once per friend, whichever device they open the release on.

// Whether the person who is logged in has seen the tour of this release.
export async function tourSeen(releaseId: string): Promise<boolean> {
  if (!supabase) throw new Error(NO_SERVER)
  const { data: who } = await supabase.auth.getSession()
  const userId = who.session?.user.id
  if (!userId) return true
  const { data, error } = await supabase.from('tour_views').select('seen_at').eq('release_id', releaseId).eq('user_id', userId).maybeSingle()
  if (error) throw explain(error, 'look up the tour')
  return data !== null
}

// Notes that the tour of this release was seen. The database refuses for a
// release this person cannot open.
export async function markTourSeen(releaseId: string): Promise<void> {
  if (!supabase) throw new Error(NO_SERVER)
  const { error } = await supabase.rpc('see_tour', { p_release_id: releaseId })
  if (error) throw explain(error, 'save that the tour was seen')
}
