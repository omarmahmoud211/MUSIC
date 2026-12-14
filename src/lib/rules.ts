import type { Database } from './database.types.ts'
import { explain, NO_SERVER } from './errors.ts'
import type { NumberRule } from './rulesInfo.ts'
import { supabase } from './supabase.ts'

// Reading and changing the listen rules. They are one row in the database,
// which every member may read and only the admin may change. What each rule
// means is in rulesInfo.ts.

export type Settings = Database['public']['Tables']['settings']['Row']
export type RuleChanges = Partial<Pick<Settings, NumberRule | 'default_shuffle_lock'>>

export async function loadRules(): Promise<Settings> {
  if (!supabase) throw new Error(NO_SERVER)
  const { data, error } = await supabase.from('settings').select('*').eq('id', 1).single()
  if (error) throw explain(error, 'load the rules')
  return data
}

export async function saveRules(changes: RuleChanges): Promise<Settings> {
  if (!supabase) throw new Error(NO_SERVER)
  const { data, error } = await supabase.from('settings').update(changes).eq('id', 1).select().single()
  if (error) throw explain(error, 'save the rules')
  return data
}
