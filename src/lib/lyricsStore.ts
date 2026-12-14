import { explain, NO_SERVER } from './errors.ts'
import { fromPlain, parseLyrics, toPlain, type LyricLine } from './lyrics.ts'
import { supabase } from './supabase.ts'

// Reading and saving the lyrics of one mix of a song. The database decides
// who gets them: a friend only for a song they may play, and only the admin
// may save.

// The lyrics of a mix. Empty when it has none (or may not be read).
export async function loadLyrics(versionId: string): Promise<LyricLine[]> {
  if (!supabase) throw new Error(NO_SERVER)
  const { data, error } = await supabase.from('song_versions').select('lyrics, lyrics_plain').eq('id', versionId).maybeSingle()
  if (error) throw explain(error, 'load the lyrics')
  if (!data) return []
  const lines = parseLyrics(data.lyrics)
  // Words that were saved without lines still show, as plain lyrics.
  return lines.length > 0 ? lines : fromPlain(data.lyrics_plain ?? '')
}

// Saves the lyrics of a mix: the lines with their times, and the words alone.
export async function saveLyrics(versionId: string, lines: readonly LyricLine[]): Promise<void> {
  if (!supabase) throw new Error(NO_SERVER)
  const empty = lines.length === 0
  const { data, error } = await supabase
    .from('song_versions')
    .update({ lyrics: empty ? null : lines.map((line) => ({ t: line.t, text: line.text })), lyrics_plain: empty ? null : toPlain(lines) })
    .eq('id', versionId)
    .select('id')
  if (error) throw explain(error, 'save the lyrics')
  // The database answers "fine, nothing changed" when it refuses.
  if (data.length === 0) throw new Error('Could not save the lyrics. Only the admin may do this.')
}

// What this tab has loaded, so that opening the lyrics of the song that is on
// does not ask twice. Saving through the editor refreshes it.
const known = new Map<string, LyricLine[]>()

export async function lyricsOf(versionId: string): Promise<LyricLine[]> {
  const have = known.get(versionId)
  if (have) return have
  const lines = await loadLyrics(versionId)
  known.set(versionId, lines)
  return lines
}

export function rememberLyrics(versionId: string, lines: LyricLine[]): void {
  known.set(versionId, lines)
}

export function forgetLyrics(): void {
  known.clear()
}
