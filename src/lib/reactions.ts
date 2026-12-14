import { explain, NO_SERVER } from './errors.ts'
import type { Reaction } from './reactionInfo.ts'
import { supabase } from './supabase.ts'

// Reactions on the server. The database decides who may read and leave them
// (see the reactions migration).

export interface ReactionRules {
  emoji: string[]
  // How many one person may leave on one song.
  limit: number
}

let rules: Promise<ReactionRules> | null = null
// The emoji set and the limit. Asked once per visit; the admin changes them rarely.
export function loadReactionRules(): Promise<ReactionRules> {
  rules ??= (async () => {
    if (!supabase) throw new Error(NO_SERVER)
    const { data, error } = await supabase.from('settings').select('reaction_emoji, reactions_per_song').eq('id', 1).single()
    if (error) throw explain(error, 'load the reactions')
    return { emoji: data.reaction_emoji, limit: data.reactions_per_song }
  })().catch((error: unknown) => {
    rules = null
    throw error
  })
  return rules
}

// Every reaction on a song, in the order of the song, with who left each.
export async function loadReactions(songId: string): Promise<Reaction[]> {
  if (!supabase) throw new Error(NO_SERVER)
  const [found, people] = await Promise.all([
    supabase.from('reactions').select('id, user_id, t_ms, emoji').eq('song_id', songId).order('t_ms').order('created_at'),
    supabase.from('profiles').select('id, display_name'),
  ])
  if (found.error) throw explain(found.error, 'load the reactions')
  const names = new Map((people.data ?? []).map((person) => [person.id, person.display_name]))
  return found.data.map((row) => ({ id: row.id, userId: row.user_id, name: names.get(row.user_id) ?? '', tMs: row.t_ms, emoji: row.emoji }))
}

// Leaves a reaction at a moment of the song.
export async function react(songId: string, tMs: number, emoji: string): Promise<{ id: string; tMs: number }> {
  if (!supabase) throw new Error(NO_SERVER)
  const { data, error } = await supabase.rpc('react', { p_song_id: songId, p_t_ms: Math.max(Math.round(tMs), 0), p_emoji: emoji })
  if (error) throw explain(error, 'leave the reaction')
  return { id: data.id, tMs: data.t_ms }
}
