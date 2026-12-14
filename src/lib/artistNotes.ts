import { explain, NO_SERVER } from './errors.ts'
import { supabase } from './supabase.ts'

// Notes to the artist, on the server. A friend can only write; only the
// admin reads (see the artist_notes migration).

export const NOTE_MAX = 1000

export async function sendNote(songId: string, body: string): Promise<void> {
  if (!supabase) throw new Error(NO_SERVER)
  const { error } = await supabase.from('artist_notes').insert({ song_id: songId, body: body.trim() })
  if (error) throw explain(error, 'send the note')
}

export interface InboxNote {
  id: string
  from: string
  song: string
  body: string
  at: string
  read: boolean
}

export async function loadInbox(): Promise<InboxNote[]> {
  if (!supabase) throw new Error(NO_SERVER)
  const { data, error } = await supabase.from('artist_notes').select('*').order('created_at', { ascending: false }).limit(200)
  if (error) throw explain(error, 'load the inbox')
  const [people, songs] = await Promise.all([
    supabase.from('profiles').select('id, display_name'),
    supabase.from('songs').select('id, title').in('id', [...new Set(data.map((note) => note.song_id))]),
  ])
  const names = new Map((people.data ?? []).map((person) => [person.id, person.display_name]))
  const titles = new Map((songs.data ?? []).map((song) => [song.id, song.title]))
  return data.map((note) => ({ id: note.id, from: names.get(note.user_id) ?? 'Somebody', song: titles.get(note.song_id) ?? 'A song', body: note.body, at: note.created_at, read: note.read_at !== null }))
}

export async function markNoteRead(id: string, read: boolean): Promise<void> {
  if (!supabase) throw new Error(NO_SERVER)
  const { error } = await supabase.from('artist_notes').update({ read_at: read ? new Date().toISOString() : null }).eq('id', id)
  if (error) throw explain(error, 'mark the note')
}

export async function deleteNote(id: string): Promise<void> {
  if (!supabase) throw new Error(NO_SERVER)
  const { error } = await supabase.from('artist_notes').delete().eq('id', id)
  if (error) throw explain(error, 'delete the note')
}
