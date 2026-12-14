import type { Award, Badge, BadgeKey } from './badgeInfo.ts'
import type { Database } from './database.types.ts'
import { explain, NO_SERVER } from './errors.ts'
import { supabase } from './supabase.ts'

// Badges on the server. The database hands out the automatic ones and
// decides who may see which award (see the badges migration); the admin
// makes custom badges and gives them by hand.

type BadgeRow = Database['public']['Tables']['badges']['Row']
type AwardRow = Database['public']['Tables']['user_badges']['Row']

const toBadge = (row: BadgeRow): Badge => ({ id: row.id, key: row.key as BadgeKey | null, name: row.name, description: row.description, icon: row.icon, custom: row.is_custom })
const toAward = (row: AwardRow): Award => ({ badgeId: row.badge_id, userId: row.user_id, releaseId: row.release_id, awardedAt: row.awarded_at })

// Every badge there is: the three automatic ones first, then the admin's own, oldest first.
export async function loadBadges(): Promise<Badge[]> {
  if (!supabase) throw new Error(NO_SERVER)
  const { data, error } = await supabase.from('badges').select('*').order('is_custom').order('created_at').order('name')
  if (error) throw explain(error, 'load the badges')
  return data.map(toBadge)
}

// The badges of one person, as far as the person asking may know of them.
export async function loadAwards(userId: string): Promise<Award[]> {
  if (!supabase) throw new Error(NO_SERVER)
  const { data, error } = await supabase.from('user_badges').select('*').eq('user_id', userId)
  if (error) throw explain(error, 'load the badges')
  return data.map(toAward)
}

// --- The admin's side -----------------------------------------------------------

// Every award of every friend.
export async function loadAllAwards(): Promise<Award[]> {
  if (!supabase) throw new Error(NO_SERVER)
  const { data, error } = await supabase.from('user_badges').select('*')
  if (error) throw explain(error, 'load who has which badge')
  return data.map(toAward)
}

export interface BadgeFields {
  name: string
  description: string
  icon: string
}

export async function addBadge(fields: BadgeFields): Promise<Badge> {
  if (!supabase) throw new Error(NO_SERVER)
  const { data, error } = await supabase.from('badges').insert(fields).select().single()
  if (error) throw explain(error, 'make the badge')
  return toBadge(data)
}

export async function saveBadge(id: string, fields: Partial<BadgeFields>): Promise<Badge> {
  if (!supabase) throw new Error(NO_SERVER)
  const { data, error } = await supabase.from('badges').update(fields).eq('id', id).select().single()
  if (error) throw explain(error, 'save the badge')
  return toBadge(data)
}

// Deletes a custom badge. Everyone who had it loses it.
export async function removeBadge(id: string): Promise<void> {
  if (!supabase) throw new Error(NO_SERVER)
  const { error } = await supabase.from('badges').delete().eq('id', id)
  if (error) throw explain(error, 'delete the badge')
}

// Gives a custom badge to a friend. Giving it twice changes nothing.
export async function giveBadge(badgeId: string, userId: string): Promise<void> {
  if (!supabase) throw new Error(NO_SERVER)
  const { error } = await supabase.from('user_badges').insert({ badge_id: badgeId, user_id: userId })
  if (error && error.code !== '23505') throw explain(error, 'give the badge')
}

export async function takeBadge(badgeId: string, userId: string): Promise<void> {
  if (!supabase) throw new Error(NO_SERVER)
  const { error } = await supabase.from('user_badges').delete().eq('badge_id', badgeId).eq('user_id', userId).is('release_id', null)
  if (error) throw explain(error, 'take the badge back')
}
