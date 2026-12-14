import { explain, NO_SERVER } from './errors.ts'
import type { FeedRow, FeedType } from './feedInfo.ts'
import { supabase } from './supabase.ts'

// The activity feed on the server. The database writes its rows and decides
// who may read which (see the activity migration).
export async function loadFeed(limit = 30): Promise<FeedRow[]> {
  if (!supabase) throw new Error(NO_SERVER)
  const { data, error } = await supabase.rpc('activity_feed', { p_limit: limit })
  if (error) throw explain(error, 'load the feed')
  return data.map((row) => ({
    id: row.id,
    type: row.type as FeedType,
    userId: row.user_id,
    releaseId: row.release_id,
    data: (row.data && typeof row.data === 'object' && !Array.isArray(row.data) ? row.data : {}) as Record<string, unknown>,
    at: row.created_at,
  }))
}

// The titles of songs, as far as the reader may know them.
export async function loadSongTitles(songIds: readonly string[]): Promise<Map<string, string>> {
  if (!supabase || songIds.length === 0) return new Map()
  const { data } = await supabase.from('songs').select('id, title').in('id', [...songIds])
  return new Map((data ?? []).map((song) => [song.id, song.title]))
}
