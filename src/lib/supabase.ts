import { createClient, type SupabaseClient } from '@supabase/supabase-js'

// Only the publishable key is used in the browser. The secret and service-role
// keys must never appear in this app's code.
export const supabaseUrl = import.meta.env.VITE_SUPABASE_URL?.trim().replace(/\/+$/, '') || ''
export const supabaseKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim() || ''

// null when the two settings are missing, so pages can say so instead of crashing.
export const supabase: SupabaseClient | null =
  supabaseUrl && supabaseKey ? createClient(supabaseUrl, supabaseKey) : null
