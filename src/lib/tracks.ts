import type { PreparedSong } from './audio.ts'
import { explain, explainStorage, NO_SERVER } from './errors.ts'
import { listFiles, MEDIA_BUCKET, removeFiles } from './media.ts'
import { SONG_TITLE_MAX } from './songs.ts'
import { supabase } from './supabase.ts'
import { uploadLarge } from './upload.ts'

// The tracks of a release, and the songs behind them. The database decides who
// may do each of these: for anyone but the admin the changes fail, and reading
// gives only the tracks that person may play.

export interface Track {
  songId: string
  title: string
  // Featured artists, shown in the title line.
  features: string[]
  // The mix friends hear. Empty only if that mix was deleted.
  versionId: string | null
  durationMs: number
}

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

// One request brings each track with its song and the song's current mix.
const SONG_FIELDS = 'id, title, features, version:song_versions!songs_current_version_fkey(id, duration_ms)'

interface SongRow {
  id: string
  title: string
  features: string[]
  version: { id: string; duration_ms: number } | null
}

function toTrack(song: SongRow): Track {
  return {
    songId: song.id,
    title: song.title,
    features: song.features,
    versionId: song.version?.id ?? null,
    durationMs: song.version?.duration_ms ?? 0,
  }
}

// The tracks of a release, in order.
export async function loadTracks(releaseId: string): Promise<Track[]> {
  if (!supabase) throw new Error(NO_SERVER)
  const { data, error } = await supabase
    .from('release_tracks')
    .select(`position, song:songs!inner(${SONG_FIELDS})`)
    .eq('release_id', releaseId)
    .order('position')
  if (error) throw explain(error, 'load the tracks')
  return data.map((row) => toTrack(row.song))
}

// One song, or null when there is none with this id.
export async function loadSong(songId: string): Promise<Track | null> {
  if (!supabase) throw new Error(NO_SERVER)
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(songId)) return null
  const { data, error } = await supabase.from('songs').select(SONG_FIELDS).eq('id', songId).maybeSingle()
  if (error) throw explain(error, 'load the song')
  return data && toTrack(data)
}

export type SongChanges = Partial<Pick<Track, 'title' | 'features'>>

export async function saveSong(songId: string, changes: SongChanges): Promise<Pick<Track, 'title' | 'features'>> {
  if (!supabase) throw new Error(NO_SERVER)
  const { data, error } = await supabase.from('songs').update(changes).eq('id', songId).select('title, features').single()
  if (error) throw explain(error, 'save the song')
  return data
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
  return { songId: place.songId, title: cut, features: [], versionId: place.versionId, durationMs }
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
