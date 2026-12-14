import { explain, NO_SERVER } from './errors.ts'
import { supabase } from './supabase.ts'

// Upkeep for the admin: how full the free plan is, and an export of
// everything (see the upkeep migration).

// The free plan's room.
export const MEDIA_LIMIT_BYTES = 1024 ** 3
export const DATABASE_LIMIT_BYTES = 500 * 1024 ** 2

export interface Usage {
  mediaBytes: number
  mediaFiles: number
  databaseBytes: number
}

export async function loadUsage(): Promise<Usage> {
  if (!supabase) throw new Error(NO_SERVER)
  const { data, error } = await supabase.rpc('storage_usage')
  if (error) throw explain(error, 'load the storage meter')
  const raw = data as { media_bytes: number; media_files: number; database_bytes: number }
  return { mediaBytes: Number(raw.media_bytes), mediaFiles: Number(raw.media_files), databaseBytes: Number(raw.database_bytes) }
}

// "12.4 MB", "1.02 GB".
export function sizeWords(bytes: number): string {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(2)} GB`
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MB`
  return `${Math.max(Math.round(bytes / 1024), 0)} KB`
}

// Every table the admin may read, row by row.
const TABLES = [
  'profiles', 'settings', 'invites', 'releases', 'release_audience', 'songs', 'song_versions', 'release_tracks', 'credits', 'extras', 'manual_unlocks',
  'listen_sessions', 'song_totals', 'release_completions', 'badges', 'user_badges', 'reactions', 'rankings', 'artist_notes', 'activity', 'tour_views',
] as const
const PAGE = 1000

// Everything in one object: each table's rows (or why it could not be read)
// and the list of media files. The files themselves stay on the server; the
// list says what there is to fetch.
export async function exportData(): Promise<Record<string, unknown>> {
  if (!supabase) throw new Error(NO_SERVER)
  const tables: Record<string, unknown> = {}
  for (const table of TABLES) {
    const rows: unknown[] = []
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await supabase.from(table).select('*').range(from, from + PAGE - 1)
      if (error) {
        tables[table] = { error: error.message }
        break
      }
      rows.push(...data)
      if (data.length < PAGE) {
        tables[table] = rows
        break
      }
    }
  }
  const media = await supabase.rpc('media_list')
  return { exported_at: new Date().toISOString(), tables, media: media.error ? { error: media.error.message } : media.data }
}
