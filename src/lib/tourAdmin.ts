import { explain, NO_SERVER } from './errors.ts'
import { removeFiles } from './media.ts'
import type { Release } from './releaseInfo.ts'
import { supabase } from './supabase.ts'
import { introVideoPath, noteAudioPath } from './tourInfo.ts'
import { uploadLarge } from './upload.ts'

// What the admin adds to a release's tour: a note in words, the same as a
// voice note, and an intro video. The database lets only the admin do any of
// this, and keeps each file inside the release's own folder.

// Every upload gets a new name, so a browser may keep its copy for a year.
const KEEP_FOR_A_YEAR = '31536000'

type Options = { onProgress?: (done: number) => void; signal?: AbortSignal }

// The note on the tour's second card. Empty takes it away.
export async function saveNote(id: string, text: string): Promise<Release> {
  if (!supabase) throw new Error(NO_SERVER)
  const { data, error } = await supabase
    .from('releases')
    .update({ note_text: text.trim() === '' ? null : text.trim() })
    .eq('id', id)
    .select()
    .single()
  if (error) throw explain(error, 'save the note')
  return data
}

// Uploads a file, points the release at it, and deletes the one it replaces.
async function putFile(
  releaseId: string,
  column: 'note_audio_path' | 'intro_video_path',
  path: string,
  file: Blob,
  contentType: string,
  what: string,
  previous: string | null,
  options: Options,
): Promise<string> {
  if (!supabase) throw new Error(NO_SERVER)
  await uploadLarge(path, file, { contentType, cacheControl: KEEP_FOR_A_YEAR, what, ...options })
  const change = column === 'note_audio_path' ? { note_audio_path: path } : { intro_video_path: path }
  const { error } = await supabase.from('releases').update(change).eq('id', releaseId).select('id').single()
  if (error) {
    await removeFiles([path]).catch(() => undefined)
    throw explain(error, `save ${what}`)
  }
  // The release already points at the new file. An old one that will not go
  // away only takes up room.
  if (previous && previous !== path) await removeFiles([previous]).catch(() => undefined)
  return path
}

async function dropFile(releaseId: string, column: 'note_audio_path' | 'intro_video_path', path: string, what: string): Promise<void> {
  if (!supabase) throw new Error(NO_SERVER)
  const change = column === 'note_audio_path' ? { note_audio_path: null } : { intro_video_path: null }
  const { error } = await supabase.from('releases').update(change).eq('id', releaseId).select('id').single()
  if (error) throw explain(error, `remove ${what}`)
  await removeFiles([path]).catch(() => undefined)
}

export function saveNoteAudio(releaseId: string, file: Blob, kind: 'mp3' | 'm4a', previous: string | null, options: Options = {}): Promise<string> {
  const path = noteAudioPath(releaseId, crypto.randomUUID().slice(0, 8), kind)
  return putFile(releaseId, 'note_audio_path', path, file, kind === 'mp3' ? 'audio/mpeg' : 'audio/mp4', 'the voice note', previous, options)
}

export function removeNoteAudio(releaseId: string, path: string): Promise<void> {
  return dropFile(releaseId, 'note_audio_path', path, 'the voice note')
}

export function saveIntroVideo(releaseId: string, file: Blob, previous: string | null, options: Options = {}): Promise<string> {
  const path = introVideoPath(releaseId, crypto.randomUUID().slice(0, 8))
  return putFile(releaseId, 'intro_video_path', path, file, 'video/mp4', 'the video', previous, options)
}

export function removeIntroVideo(releaseId: string, path: string): Promise<void> {
  return dropFile(releaseId, 'intro_video_path', path, 'the video')
}
