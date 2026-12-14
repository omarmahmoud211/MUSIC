import { hundred, type Dropoff } from './dropoff.ts'
import { explain, NO_SERVER } from './errors.ts'
import type { Member } from './friends.ts'
import type { Release } from './releaseInfo.ts'
import type { ListenRow } from './statsInfo.ts'
import { supabase } from './supabase.ts'

// Reading the numbers for the Stats screens. Only the admin gets them: the
// database refuses anyone else. How they are added up is in statsInfo.ts.

// The listens of friends, added up per release, song and friend: of one
// release, or of all of them.
export async function loadListenStats(releaseId?: string): Promise<ListenRow[]> {
  if (!supabase) throw new Error(NO_SERVER)
  const { data, error } = await supabase.rpc('listen_stats', releaseId ? { p_release_id: releaseId } : {})
  if (error) throw explain(error, 'load the stats')
  return data.map((row) => ({
    releaseId: row.release_id,
    songId: row.song_id,
    userId: row.user_id,
    starts: row.starts,
    plays: row.plays,
    fulls: row.full_listens,
    through: row.heard_through,
    skips: row.skips,
    heardMs: Number(row.heard_ms),
    firstAt: row.first_at,
    lastAt: row.last_at,
  }))
}

// The drop-off map of one song on one release: how often each 1% of it was
// heard by friends, and where their listens stopped.
export async function loadDropoff(releaseId: string, songId: string): Promise<Dropoff> {
  if (!supabase) throw new Error(NO_SERVER)
  const { data, error } = await supabase.rpc('listen_dropoff', { p_release_id: releaseId, p_song_id: songId })
  if (error) throw explain(error, 'load the drop-off map')
  const row = data.at(0)
  return { heard: hundred(row?.heard), exits: hundred(row?.exits), listens: row?.listens ?? 0, finished: row?.finished ?? 0 }
}

// Your friends: everyone with an account except you, oldest first.
export async function loadListeners(): Promise<Member[]> {
  if (!supabase) throw new Error(NO_SERVER)
  const { data, error } = await supabase.from('profiles').select('*').neq('role', 'admin').order('created_at', { ascending: true })
  if (error) throw explain(error, 'load your friends')
  return data
}

// The friends a release is for: all of them, or the ones picked for it.
export async function loadGetters(release: Pick<Release, 'id' | 'audience_mode'>): Promise<Member[]> {
  if (!supabase) throw new Error(NO_SERVER)
  const friends = await loadListeners()
  if (release.audience_mode !== 'selected') return friends
  const { data, error } = await supabase.from('release_audience').select('user_id').eq('release_id', release.id)
  if (error) throw explain(error, 'load who gets this release')
  const picked = new Set(data.map((row) => row.user_id))
  return friends.filter((friend) => picked.has(friend.id))
}
