import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { Database } from './database.types.ts'

// Only the publishable key is used in the browser. The secret and service-role
// keys must never appear in this app's code.
export const supabaseUrl = import.meta.env.VITE_SUPABASE_URL?.trim().replace(/\/+$/, '') || ''
export const supabaseKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim() || ''

// The client knows the database's tables and columns from database.types.ts.
// That file is generated: after a database change, run "npm run db:types".
export type AppSupabaseClient = SupabaseClient<Database>

// null when the two settings are missing, so pages can say so instead of crashing.
export const supabase: AppSupabaseClient | null =
  supabaseUrl && supabaseKey ? createClient<Database>(supabaseUrl, supabaseKey) : null
