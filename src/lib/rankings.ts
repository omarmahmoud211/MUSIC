import { explain, NO_SERVER } from './errors.ts'
import { supabase } from './supabase.ts'

// Ranking the tracklist, on the server. The database decides who may rank,
// what a ranking must hold, and who sees the group's (see the rankings
// migration).

export interface RankingState {
  // May this person rank the release (completed, three tracks or more)?
  can: boolean
  // The songs that are ranked, in release order.
  songIds: string[]
  // Their own order, once sent.
  mine: string[] | null
  // The group's order, best first; null until they have sent their own.
  group: { songId: string; average: number; voters: number }[] | null
}

export async function loadRanking(releaseId: string): Promise<RankingState> {
  if (!supabase) throw new Error(NO_SERVER)
  const { data, error } = await supabase.rpc('ranking_state', { p_release_id: releaseId })
  if (error) throw explain(error, 'load the ranking')
  const raw = data as { can: boolean; song_ids: string[]; mine: string[] | null; group: { song_id: string; average: number; voters: number }[] | null }
  return { can: raw.can, songIds: raw.song_ids, mine: raw.mine, group: raw.group?.map((row) => ({ songId: row.song_id, average: Number(row.average), voters: row.voters })) ?? null }
}

export async function submitRanking(releaseId: string, songIds: readonly string[]): Promise<void> {
  if (!supabase) throw new Error(NO_SERVER)
  const { error } = await supabase.rpc('submit_ranking', { p_release_id: releaseId, p_song_ids: [...songIds] })
  if (error) throw explain(error, 'send your ranking')
}
