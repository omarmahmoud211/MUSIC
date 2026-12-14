import type { Profile } from '../auth/AuthContext.ts'
import { explain } from './errors.ts'
import { supabase } from './supabase.ts'

// Saves the name and avatar and marks onboarding as done. Answers with the profile as saved.
export async function finishOnboarding(name: string, emoji: string, color: string): Promise<Profile> {
  if (!supabase) throw new Error('This copy of the app was built without its server settings.')
  const { data, error } = await supabase.rpc('finish_onboarding', { p_display_name: name.trim(), p_avatar_emoji: emoji, p_avatar_color: color })
  if (error) throw explain(error, 'save your name and avatar')
  return data
}
