import { explain, NO_SERVER } from './errors.ts'
import { supabase } from './supabase.ts'
import type { Edition } from './versionInfo.ts'
import { isSetting, type VisualizerSetting } from './visualizer.ts'

// Reading the tracks of a release. Kept apart from tracks.ts (the admin's
// changes and uploads), so that friends do not download the admin's code.
// The database decides what each person gets: only the tracks they may play.

export interface Track {
  songId: string
  title: string
  // Featured artists, shown in the title line.
  features: string[]
  // The mix friends hear. Empty only if that mix was deleted.
  versionId: string | null
  durationMs: number
  // Where the sound of that mix lives in storage.
  audioPath: string | null
  // Where its analysis file lives: the waveform and what the visualizers move to.
  analysisPath: string | null
  // The song's loop video, when it has one.
  loopVideoPath: string | null
  // The visualizer the admin picked for the song, or "auto".
  visualizer: VisualizerSetting
  // Part of the release as it came out, or added to it afterwards.
  edition: Edition
  // When a deluxe track came (or comes) out.
  availableAt: string | null
  // A hidden track: friends get it only once its rule has passed for them.
  isHidden: boolean
}

// One mix of a song.
export interface SongVersion {
  id: string
  songId: string
  // The name the admin gave it, or nothing.
  label: string
  durationMs: number
  audioPath: string
  analysisPath: string | null
  // When it was uploaded.
  createdAt: string
}

// One request brings each track with its song and the song's current mix.
const SONG_FIELDS = 'id, title, features, visualizer_style, loop_video_path, version:song_versions!songs_current_version_fkey(id, duration_ms, audio_path, analysis_path)'

interface SongRow {
  id: string
  title: string
  features: string[]
  visualizer_style: string
  loop_video_path: string | null
  version: { id: string; duration_ms: number; audio_path: string; analysis_path: string | null } | null
}

function toTrack(song: SongRow, edition: Edition = 'standard', availableAt: string | null = null, isHidden: boolean = false): Track {
  return {
    edition,
    availableAt,
    isHidden,
    songId: song.id,
    title: song.title,
    features: song.features,
    versionId: song.version?.id ?? null,
    durationMs: song.version?.duration_ms ?? 0,
    audioPath: song.version?.audio_path ?? null,
    analysisPath: song.version?.analysis_path ?? null,
    loopVideoPath: song.loop_video_path,
    visualizer: isSetting(song.visualizer_style) ? song.visualizer_style : 'auto',
  }
}

// The tracks of a release, in order: the release as it came out first, then
// the deluxe tracks.
//
// onlyOut: friends never receive a track that comes later; the admin does.
// With onlyOut the admin gets what is out. (A hidden track comes to a friend
// only once its rule has passed for them; the admin always gets it, marked.)
export async function loadTracks(releaseId: string, onlyOut: boolean = false): Promise<Track[]> {
  if (!supabase) throw new Error(NO_SERVER)
  let query = supabase.from('release_tracks').select(`position, edition, available_at, is_hidden, song:songs!inner(${SONG_FIELDS})`).eq('release_id', releaseId)
  if (onlyOut) query = query.or(`available_at.is.null,available_at.lte."${new Date().toISOString()}"`)
  const { data, error } = await query.order('edition').order('position')
  if (error) throw explain(error, 'load the tracks')
  return data.map((row) => toTrack(row.song, row.edition, row.available_at, row.is_hidden))
}

// Every mix of these songs that this person may hear, the oldest first. A
// friend gets the mix that is current, and the older ones only where a
// release shows them. The admin gets them all.
export async function loadVersions(songIds: readonly string[]): Promise<SongVersion[]> {
  if (!supabase) throw new Error(NO_SERVER)
  if (songIds.length === 0) return []
  const { data, error } = await supabase
    .from('song_versions')
    .select('id, song_id, label, duration_ms, audio_path, analysis_path, created_at')
    .in('song_id', [...songIds])
    .order('created_at')
    .order('id')
  if (error) throw explain(error, 'load the mixes')
  return data.map((row) => ({ id: row.id, songId: row.song_id, label: row.label, durationMs: row.duration_ms, audioPath: row.audio_path, analysisPath: row.analysis_path, createdAt: row.created_at }))
}

// One song, or null when there is none with this id.
export async function loadSong(songId: string): Promise<Track | null> {
  if (!supabase) throw new Error(NO_SERVER)
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(songId)) return null
  const { data, error } = await supabase.from('songs').select(SONG_FIELDS).eq('id', songId).maybeSingle()
  if (error) throw explain(error, 'load the song')
  return data && toTrack(data)
}
