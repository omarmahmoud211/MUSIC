import { isHex } from './color.ts'
import type { PreparedCover } from './cover.ts'
import type { Database } from './database.types.ts'
import { explain, explainStorage, NO_SERVER } from './errors.ts'
import { forgetMediaLink, listFiles, MEDIA_BUCKET, removeFiles } from './media.ts'
import { PALETTE_SIZE } from './palette.ts'
import { allSaved } from './saver.ts'
import { supabase } from './supabase.ts'
import { songsOnlyOn } from './tracks.ts'

// What the admin's Releases screens read and change. The database decides who
// may do each of these: for anyone but the admin they return nothing or fail.

export type Release = Database['public']['Tables']['releases']['Row']
export type ReleaseType = Database['public']['Enums']['release_type']
export type ReleaseStatus = Database['public']['Enums']['release_status']
// A release as the lists show it: with the number of its tracks.
export type ReleaseSummary = Release & { tracks: number }

export const TITLE_MAX = 100

export const RELEASE_TYPES: { value: ReleaseType; label: string; hint: string }[] = [
  { value: 'single', label: 'Single', hint: '1 track' },
  { value: 'ep', label: 'EP', hint: '2 to 6 tracks' },
  { value: 'album', label: 'Album', hint: '7 or more' },
]

export const STATUS_LABELS: Record<ReleaseStatus, string> = { draft: 'Draft', scheduled: 'Scheduled', live: 'Live' }

export function typeLabel(type: ReleaseType): string {
  return RELEASE_TYPES.find((entry) => entry.value === type)?.label ?? type
}

// Where a release's two cover files live in storage.
export const coverPath = (id: string) => `releases/${id}/cover.jpg`
export const coverBlurPath = (id: string) => `releases/${id}/cover_blur.jpg`

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// The five cover colors of a release, or null when it has none (or they were
// saved in a shape this app does not know).
export function paletteOf(release: Pick<Release, 'palette'>): string[] | null {
  const value = release.palette
  return Array.isArray(value) && value.length === PALETTE_SIZE && value.every(isHex) ? (value as string[]) : null
}

// Every release, newest first. Friends get only the ones they may see; the admin gets all.
export async function loadReleases(): Promise<ReleaseSummary[]> {
  if (!supabase) throw new Error(NO_SERVER)
  // A title typed a second ago may still be on its way to the server.
  await allSaved()
  const { data, error } = await supabase.from('releases').select('*, release_tracks(count)').order('created_at', { ascending: false })
  if (error) throw explain(error, 'load the releases')
  return data.map(({ release_tracks: counted, ...release }) => ({ ...release, tracks: counted[0]?.count ?? 0 }))
}

// One release, or null when there is none with this id.
export async function loadRelease(id: string): Promise<Release | null> {
  if (!supabase) throw new Error(NO_SERVER)
  if (!UUID.test(id)) return null
  const { data, error } = await supabase.from('releases').select('*').eq('id', id).maybeSingle()
  if (error) throw explain(error, 'load the release')
  return data
}

// Starts a new release. It is a draft: no friend can see it.
export async function createDraft(): Promise<Release> {
  if (!supabase) throw new Error(NO_SERVER)
  const { data, error } = await supabase.from('releases').insert({}).select().single()
  if (error) throw explain(error, 'start a new release')
  return data
}

export type ReleaseBasics = Partial<Pick<Release, 'title' | 'type'>>

export async function saveRelease(id: string, changes: ReleaseBasics): Promise<Release> {
  if (!supabase) throw new Error(NO_SERVER)
  const { data, error } = await supabase.from('releases').update(changes).eq('id', id).select().single()
  if (error) {
    // The database keeps a published release from losing its title.
    if (error.message.includes('releases_published_complete')) throw new Error('A published release needs a title.')
    throw explain(error, 'save the release')
  }
  return data
}

// Uploads a prepared cover (and its blurred copy) and saves its colors. A
// cover that is already there is replaced.
export async function saveCover(id: string, prepared: PreparedCover): Promise<Release> {
  if (!supabase) throw new Error(NO_SERVER)
  const bucket = supabase.storage.from(MEDIA_BUCKET)
  // Browsers may keep a copy for an hour. After a cover is replaced, a friend
  // who looked at the old one can therefore see it for up to an hour more.
  const options = { contentType: 'image/jpeg', cacheControl: '3600', upsert: true }
  const [blur, cover] = await Promise.all([
    bucket.upload(coverBlurPath(id), prepared.blur, options),
    bucket.upload(coverPath(id), prepared.cover, options),
  ])
  forgetMediaLink(coverPath(id))
  forgetMediaLink(coverBlurPath(id))
  const failed = blur.error ?? cover.error
  if (failed) throw explainStorage(failed, 'upload the cover')

  const { data, error } = await supabase
    .from('releases')
    .update({ cover_path: coverPath(id), cover_blur_path: coverBlurPath(id), palette: prepared.palette })
    .eq('id', id)
    .select()
    .single()
  if (error) throw explain(error, 'save the cover')
  return data
}

// Deletes a release for good, with its cover and with every song that is on
// no other release. The files go first: if that fails the release is still
// there and the delete can simply be tried again.
export async function deleteRelease(id: string): Promise<void> {
  if (!supabase) throw new Error(NO_SERVER)
  const songs = await songsOnlyOn(id)
  const folders = [`releases/${id}`, ...songs.map((songId) => `songs/${songId}`)]
  const files = (await Promise.all(folders.map((folder) => listFiles(folder)))).flat()
  await removeFiles(files)

  const { error } = await supabase.rpc('delete_release', { p_release_id: id })
  if (error) throw explain(error, 'delete the release')
}
