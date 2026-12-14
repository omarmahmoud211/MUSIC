import type { PreparedSong } from './audio.ts'
import { explain, explainStorage, NO_SERVER } from './errors.ts'
import { loopPath } from './loopVideo.ts'
import { listFiles, MEDIA_BUCKET, removeFiles } from './media.ts'
import { SONG_TITLE_MAX } from './songs.ts'
import { supabase } from './supabase.ts'
import type { Track } from './trackRead.ts'
import { uploadLarge } from './upload.ts'
import type { VisualizerSetting } from './visualizer.ts'

// The tracks of a release, and the songs behind them. The database decides who
// may do each of these: for anyone but the admin the changes fail, and reading
// gives only the tracks that person may play.

// Reading tracks is in trackRead.ts, which friends' screens use too.
export { loadSong, loadTracks, type Track } from './trackRead.ts'

// Where the two files of one mix of a song live.
export interface SongPlace {
  songId: string
  versionId: string
}

export const audioPath = (place: SongPlace) => `songs/${place.songId}/${place.versionId}/audio.mp3`
export const analysisPath = (place: SongPlace) => `songs/${place.songId}/${place.versionId}/analysis.json`

// A song's files never change once they are uploaded (a new mix gets a new
// place), so a browser may keep its copy for a year.
const KEEP_FOR_A_YEAR = '31536000'

export type SongChanges = Partial<Pick<Track, 'title' | 'features'>>

export async function saveSong(songId: string, changes: SongChanges): Promise<Pick<Track, 'title' | 'features'>> {
  if (!supabase) throw new Error(NO_SERVER)
  const { data, error } = await supabase.from('songs').update(changes).eq('id', songId).select('title, features').single()
  if (error) throw explain(error, 'save the song')
  return data
}

// The visualizer of a song: one of the styles, or "auto" (the app picks).
export async function saveVisualizer(songId: string, style: VisualizerSetting): Promise<VisualizerSetting> {
  if (!supabase) throw new Error(NO_SERVER)
  const { data, error } = await supabase.from('songs').update({ visualizer_style: style }).eq('id', songId).select('visualizer_style').single()
  if (error) throw explain(error, 'save the visualizer')
  return data.visualizer_style
}

// Uploads a loop video for a song and makes it the song's. The clip the song
// had before, if any, is deleted. Answers with where the new one is kept.
export async function saveLoopVideo(
  songId: string,
  file: Blob,
  previous: string | null,
  options: { onProgress?: (done: number) => void; signal?: AbortSignal } = {},
): Promise<string> {
  if (!supabase) throw new Error(NO_SERVER)
  const path = loopPath(songId, crypto.randomUUID().slice(0, 8))
  await uploadLarge(path, file, { contentType: 'video/mp4', cacheControl: KEEP_FOR_A_YEAR, what: 'the video', ...options })
  const { error } = await supabase.from('songs').update({ loop_video_path: path }).eq('id', songId).select('id').single()
  if (error) {
    await removeFiles([path]).catch(() => undefined)
    throw explain(error, 'save the video')
  }
  // The song already shows the new clip. An old file that will not go away
  // only takes up room.
  if (previous && previous !== path) await removeFiles([previous]).catch(() => undefined)
  return path
}

// Takes a song's loop video away and deletes its file.
export async function removeLoopVideo(songId: string, path: string): Promise<void> {
  if (!supabase) throw new Error(NO_SERVER)
  const { error } = await supabase.from('songs').update({ loop_video_path: null }).eq('id', songId).select('id').single()
  if (error) throw explain(error, 'remove the video')
  await removeFiles([path]).catch(() => undefined)
}

// Uploads a song and its analysis file to a new place and answers with that
// place. The song is not on any release yet: registerTrack does that.
export async function uploadSong(
  file: Blob,
  prepared: PreparedSong,
  options: { onProgress?: (done: number) => void; signal?: AbortSignal } = {},
): Promise<SongPlace> {
  if (!supabase) throw new Error(NO_SERVER)
  const place = { songId: crypto.randomUUID(), versionId: crypto.randomUUID() }
  try {
    await uploadLarge(audioPath(place), file, { contentType: 'audio/mpeg', cacheControl: KEEP_FOR_A_YEAR, ...options })
    const { error } = await supabase.storage
      .from(MEDIA_BUCKET)
      .upload(analysisPath(place), prepared.analysis, { contentType: 'application/json', cacheControl: KEEP_FOR_A_YEAR })
    if (error) throw explainStorage(error, 'upload the song')
    return place
  } catch (error) {
    await discardSong(place)
    throw error
  }
}

// Deletes the files of a song that never became a track, so that nothing is
// left taking up room. If even this fails there is nothing more to do.
export async function discardSong(place: SongPlace): Promise<void> {
  try {
    await supabase?.storage.from(MEDIA_BUCKET).remove([audioPath(place), analysisPath(place)])
  } catch {
    // Nothing more to do.
  }
}

// Makes an uploaded song the last track of a release. The database refuses
// when the two files are not there.
export async function registerTrack(releaseId: string, place: SongPlace, title: string, durationMs: number): Promise<Track> {
  if (!supabase) throw new Error(NO_SERVER)
  const cut = title.slice(0, SONG_TITLE_MAX)
  const { error } = await supabase.rpc('add_track', {
    p_release_id: releaseId,
    p_song_id: place.songId,
    p_version_id: place.versionId,
    p_title: cut,
    p_duration_ms: durationMs,
  })
  if (error) throw explain(error, 'add the track')
  return { songId: place.songId, title: cut, features: [], versionId: place.versionId, durationMs, audioPath: audioPath(place), analysisPath: analysisPath(place), loopVideoPath: null, visualizer: 'auto' }
}

// Saves a new order. songIds is the whole tracklist, first track first.
export async function reorderTracks(releaseId: string, songIds: string[]): Promise<void> {
  if (!supabase) throw new Error(NO_SERVER)
  const { error } = await supabase.rpc('reorder_tracks', { p_release_id: releaseId, p_song_ids: songIds })
  if (error) throw explain(error, 'save the new order')
}

// The songs of a release that are on no other release. Deleting the release,
// or taking such a track off it, deletes the song and its files too.
export async function songsOnlyOn(releaseId: string): Promise<string[]> {
  if (!supabase) throw new Error(NO_SERVER)
  const mine = await supabase.from('release_tracks').select('song_id').eq('release_id', releaseId)
  if (mine.error) throw explain(mine.error, 'look up the tracks')
  const ids = mine.data.map((row) => row.song_id)
  if (ids.length === 0) return []
  const elsewhere = await supabase.from('release_tracks').select('song_id').in('song_id', ids).neq('release_id', releaseId)
  if (elsewhere.error) throw explain(elsewhere.error, 'look up the tracks')
  const shared = new Set(elsewhere.data.map((row) => row.song_id))
  return ids.filter((id) => !shared.has(id))
}

// Takes a track off a release. A song that is then on no release is deleted
// for good, with its files. The files go first: if that fails the track is
// still listed and can simply be removed again.
export async function removeTrack(releaseId: string, songId: string): Promise<void> {
  if (!supabase) throw new Error(NO_SERVER)
  const elsewhere = await supabase.from('release_tracks').select('release_id').eq('song_id', songId).neq('release_id', releaseId).limit(1)
  if (elsewhere.error) throw explain(elsewhere.error, 'remove the track')
  if (elsewhere.data.length === 0) await removeFiles(await listFiles(`songs/${songId}`))
  const { error } = await supabase.rpc('remove_track', { p_release_id: releaseId, p_song_id: songId })
  if (error) throw explain(error, 'remove the track')
}
