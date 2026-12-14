import type { Credit } from './credits.ts'
import { explain, NO_SERVER } from './errors.ts'
import { loadReleaseExtras } from './extraRead.ts'
import type { FriendExtra } from './extraView.ts'
import { paletteOf, themeOf, type Release, type ReleaseType } from './releaseInfo.ts'
import { supabase } from './supabase.ts'
import type { Theme } from './theme.ts'
import type { TourContent } from './tourInfo.ts'
import { loadTracks, loadVersions, type SongVersion, type Track } from './trackRead.ts'
import { upcomingFrom, type Upcoming } from './upcoming.ts'

// What the listener screens (Home, the release page) read. The database
// decides what each person gets: a friend receives only releases that are out
// and that they are in the audience of.

export interface LibraryRelease {
  id: string
  title: string
  type: ReleaseType
  // When it came out.
  releaseAt: string
  coverPath: string | null
  theme: Theme
  // The five colors of the cover, when it has one.
  palette: string[] | null
  tracks: number
  // May friends make lyric cards from its songs?
  lyricCards: boolean
}

const RELEASE_FIELDS = 'id, title, type, status, release_at, cover_path, palette, theme, allow_lyric_cards, release_tracks(count)'

interface ReleaseRow {
  id: string
  title: string
  type: ReleaseType
  release_at: string | null
  cover_path: string | null
  palette: Release['palette']
  theme: Release['theme']
  allow_lyric_cards: boolean
  release_tracks: { count: number }[]
}

// The releases this browser tab has loaded, so that opening one from Home
// shows its name, cover and colors at once instead of an empty page.
const known = new Map<string, LibraryRelease>()

export function knownRelease(id: string): LibraryRelease | null {
  return known.get(id) ?? null
}

// Called when the person logs out, so the next one starts with nothing.
export function forgetLibrary(): void {
  known.clear()
}

function toLibrary(row: ReleaseRow): LibraryRelease {
  const release: LibraryRelease = {
    id: row.id,
    title: row.title,
    type: row.type,
    releaseAt: row.release_at ?? '',
    coverPath: row.cover_path,
    theme: themeOf(row),
    palette: paletteOf(row),
    tracks: row.release_tracks[0]?.count ?? 0,
    lyricCards: row.allow_lyric_cards,
  }
  known.set(release.id, release)
  return release
}

// Every release that is out, newest first.
//
// asAdmin: the admin may read every release, drafts and coming ones too. On
// the listener screens he gets what friends get: only what is out.
export async function loadLibrary(asAdmin: boolean): Promise<LibraryRelease[]> {
  if (!supabase) throw new Error(NO_SERVER)
  let query = supabase.from('releases').select(RELEASE_FIELDS)
  if (asAdmin) query = query.neq('status', 'draft').lte('release_at', new Date().toISOString())
  const { data, error } = await query.order('release_at', { ascending: false }).order('created_at', { ascending: false })
  if (error) throw explain(error, 'load the releases')
  return data.map(toLibrary)
}

// The credits of one song of a release.
export interface SongCredits {
  songId: string
  title: string
  credits: Credit[]
}

export interface ReleaseView {
  release: LibraryRelease
  tracks: Track[]
  // What the release's tour carries besides the cover and the tracks.
  tour: TourContent
  // Credits for the release as a whole, then song by song (songs without
  // credits are left out).
  credits: Credit[]
  songCredits: SongCredits[]
  // The mixes of each song that has more than one to hear, by song, the
  // oldest first. Empty unless the release shows older mixes.
  mixes: Record<string, SongVersion[]>
  // What comes with the release and its songs besides the music, as this
  // person gets it: open, or locked with how far along they are.
  extras: FriendExtra[]
}

// The page of one release also needs what its tour shows.
const VIEW_FIELDS = `${RELEASE_FIELDS}, cover_blur_path, note_text, note_audio_path, intro_video_path, show_versions` as const

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// One release with its tracks and credits, or null when there is none with
// this id that this person may see.
//
// preview: for the admin, any release at all (a draft, a scheduled one), with
// the tracks and extras a friend who has not listened to anything will get.
export async function loadReleaseView(id: string, asAdmin: boolean, preview: boolean = false): Promise<ReleaseView | null> {
  if (!supabase) throw new Error(NO_SERVER)
  if (!UUID.test(id)) return null
  let query = supabase.from('releases').select(VIEW_FIELDS).eq('id', id)
  if (asAdmin && !preview) query = query.neq('status', 'draft').lte('release_at', new Date().toISOString())
  const [found, every, extras] = await Promise.all([
    query.maybeSingle(),
    loadTracks(id, asAdmin),
    // Extras are a nicety: without them the release still plays.
    loadReleaseExtras(id, asAdmin && preview).catch((): FriendExtra[] => []),
  ])
  if (found.error) throw explain(found.error, 'load the release')
  if (!found.data) {
    known.delete(id)
    return null
  }
  // The database gives a friend a hidden track only once its rule has
  // passed. The admin gets every track, so here he is shown the ones whose
  // rule counts as passed for him: all of them, or in a preview those a new
  // friend would have.
  const openHidden = new Set(extras.filter((extra) => extra.kind === 'hidden_track' && extra.unlocked).map((extra) => extra.songId))
  const tracks = asAdmin ? every.filter((track) => !track.isHidden || openHidden.has(track.songId)) : every

  const songIds = tracks.map((track) => track.songId)
  const owners = [`release_id.eq.${id}`, ...(songIds.length > 0 ? [`song_id.in.(${songIds.join(',')})`] : [])]
  const [{ data, error }, versions] = await Promise.all([
    supabase.from('credits').select('*').or(owners.join(',')).order('position').order('id'),
    // Older mixes are a nicety: without them the release still plays.
    found.data.show_versions ? loadVersions(songIds).catch(() => []) : [],
  ])
  if (error) throw explain(error, 'load the credits')
  const mixes: Record<string, SongVersion[]> = {}
  for (const track of tracks) {
    const ofSong = versions.filter((version) => version.songId === track.songId)
    // The current mix must be among them, or there is nothing to choose between.
    if (ofSong.length > 1 && ofSong.some((version) => version.id === track.versionId)) mixes[track.songId] = ofSong
  }

  return {
    // Counted from the tracks themselves, which leaves out what is hidden.
    release: { ...toLibrary(found.data), tracks: tracks.length },
    tracks,
    tour: {
      note: found.data.note_text?.trim() || null,
      noteAudioPath: found.data.note_audio_path,
      introVideoPath: found.data.intro_video_path,
      blurPath: found.data.cover_blur_path,
    },
    credits: data.filter((credit) => credit.release_id === id),
    songCredits: tracks
      .map((track) => ({ songId: track.songId, title: track.title, credits: data.filter((credit) => credit.song_id === track.songId) }))
      .filter((song) => song.credits.length > 0),
    mixes,
    extras,
  }
}

// Which of these songs the person who is logged in has played at least once.
export async function playedSongs(songIds: readonly string[]): Promise<Set<string>> {
  if (!supabase) throw new Error(NO_SERVER)
  if (songIds.length === 0) return new Set()
  const { data: found } = await supabase.auth.getSession()
  const me = found.session?.user.id
  if (!me) return new Set()
  const { data, error } = await supabase.from('song_totals').select('song_id').eq('user_id', me).in('song_id', [...songIds]).gt('plays', 0)
  if (error) throw explain(error, 'load your listens')
  return new Set(data.map((row) => row.song_id))
}

// The credits of one song and of the release it is played from, for the
// Credits sheet of the player.
export async function loadPlayingCredits(songId: string, releaseId: string): Promise<{ song: Credit[]; release: Credit[] }> {
  if (!supabase) throw new Error(NO_SERVER)
  const { data, error } = await supabase.from('credits').select('*').or(`song_id.eq.${songId},release_id.eq.${releaseId}`).order('position').order('id')
  if (error) throw explain(error, 'load the credits')
  return { song: data.filter((credit) => credit.song_id === songId), release: data.filter((credit) => credit.release_id === releaseId) }
}

// "5-track EP", "Single", "12-track album"
export function describeRelease(type: ReleaseType, tracks: number): string {
  if (type === 'single') return tracks > 1 ? `${tracks}-track single` : 'Single'
  return `${tracks}-track ${type === 'ep' ? 'EP' : 'album'}`
}

// What the admin's preview of a release shows: the release page as friends
// will get it, and the waiting page they see before the drop. Null when there
// is no such release (or this person is not the admin: the database gives
// drafts to nobody else).
export async function loadPreview(id: string): Promise<{ view: ReleaseView; coming: Upcoming } | null> {
  if (!supabase) throw new Error(NO_SERVER)
  if (!UUID.test(id)) return null
  const [view, raw] = await Promise.all([
    loadReleaseView(id, true, true),
    supabase.from('releases').select('id, release_at, teaser_text, palette, theme').eq('id', id).maybeSingle(),
  ])
  if (raw.error) throw explain(raw.error, 'load the release')
  if (!view || !raw.data) return null
  return { view, coming: upcomingFrom(raw.data, view.tracks.length) }
}
