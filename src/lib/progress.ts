import { progressOf, type ReleaseProgress } from './progressInfo.ts'
import { supabase } from './supabase.ts'

// Asks the server how far the person who is logged in is with a release:
// how many tracks they have heard in full, and whether shuffle is locked.
// Null when there is no answer (the release is not theirs to open).
export async function loadProgress(releaseId: string): Promise<ReleaseProgress | null> {
  if (!supabase) return null
  const { data, error } = await supabase.rpc('release_progress', { p_release_id: releaseId })
  if (error) throw error
  return progressOf(data)
}
