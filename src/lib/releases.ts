import type { PreparedCover } from './cover.ts'
import { explain, explainStorage, NO_SERVER } from './errors.ts'
import { extraFoldersOf } from './extras.ts'
import { forgetMediaLink, listFiles, MEDIA_BUCKET, removeFiles } from './media.ts'
import type { Release } from './releaseInfo.ts'
import { allSaved } from './saver.ts'
import { supabase } from './supabase.ts'
import { THEME_PICKS, type ThemePicks } from './theme.ts'
import { songsOnlyOn } from './tracks.ts'

// What the admin's Releases screens read and change. The database decides who
// may do each of these: for anyone but the admin they return nothing or fail.

// The parts friends' screens use too live in releaseInfo.ts.
export { paletteOf, RELEASE_TYPES, STATUS_LABELS, themeOf, typeLabel, type Release, type ReleaseStatus, type ReleaseType } from './releaseInfo.ts'

// A release as the lists show it: with the number of its tracks.
export type ReleaseSummary = Release & { tracks: number }

export const TITLE_MAX = 100

// Where a release's two cover files live in storage.
export const coverPath = (id: string) => `releases/${id}/cover.jpg`
export const coverBlurPath = (id: string) => `releases/${id}/cover_blur.jpg`

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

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

// Deletes a release for good, with its cover, its extras and with every song
// that is on no other release. The files go first: if that fails the release is still
// there and the delete can simply be tried again.
export async function deleteRelease(id: string): Promise<void> {
  if (!supabase) throw new Error(NO_SERVER)
  const songs = await songsOnlyOn(id)
  const folders = [`releases/${id}`, ...songs.map((songId) => `songs/${songId}`), ...(await extraFoldersOf(id, songs))]
  const files = (await Promise.all(folders.map((folder) => listFiles(folder)))).flat()
  await removeFiles(files)

  const { error } = await supabase.rpc('delete_release', { p_release_id: id })
  if (error) throw explain(error, 'delete the release')
}

// Saves the admin's own color picks for a release. A color that is not picked
// follows the cover.
export async function saveLook(id: string, picks: ThemePicks): Promise<Release> {
  if (!supabase) throw new Error(NO_SERVER)
  const theme: ThemePicks = {}
  for (const key of THEME_PICKS) if (picks[key]) theme[key] = picks[key]
  const { data, error } = await supabase
    .from('releases')
    .update({ theme: Object.keys(theme).length > 0 ? theme : null })
    .eq('id', id)
    .select()
    .single()
  if (error) throw explain(error, 'save the colors')
  return data
}

// Puts a release out: friends see it from this moment. The database refuses
// while the release has no title, no cover or no track.
export async function publishRelease(id: string): Promise<Release> {
  if (!supabase) throw new Error(NO_SERVER)
  // A title typed a second ago must be there before the database looks.
  await allSaved()
  const { error } = await supabase.rpc('publish_release', { p_release_id: id })
  if (error) throw explain(error, 'publish the release')
  const release = await loadRelease(id)
  if (!release) throw new Error('Could not publish the release. It no longer exists.')
  return release
}

// Takes a release back: it is a draft again and friends lose it.
export async function unpublishRelease(id: string): Promise<Release> {
  if (!supabase) throw new Error(NO_SERVER)
  const { error } = await supabase.rpc('unpublish_release', { p_release_id: id })
  if (error) throw explain(error, 'take the release back')
  const release = await loadRelease(id)
  if (!release) throw new Error('Could not take the release back. It no longer exists.')
  return release
}

// --- Audience and schedule (step 1.9) -------------------------------------------

// Sets the time a draft is planned for, or takes it away (null). Nothing
// changes for friends: a draft stays invisible until it is scheduled or
// published.
export async function savePlan(id: string, releaseAt: string | null): Promise<Release> {
  if (!supabase) throw new Error(NO_SERVER)
  const { data, error } = await supabase.from('releases').update({ release_at: releaseAt }).eq('id', id).eq('status', 'draft').select().maybeSingle()
  if (error) throw explain(error, 'save the time')
  if (!data) throw new Error('Could not save the time. This release is not a draft any more.')
  return data
}

// Schedules a release for a time, or moves the time of one that is already
// scheduled. From this moment friends in its audience see the countdown. The
// database refuses while the release has no title, no cover or no track.
export async function scheduleRelease(id: string, releaseAt: string): Promise<Release> {
  if (!supabase) throw new Error(NO_SERVER)
  await allSaved()
  const { error } = await supabase.rpc('schedule_release', { p_release_id: id, p_release_at: releaseAt })
  if (error) throw explain(error, 'schedule the release')
  const release = await loadRelease(id)
  if (!release) throw new Error('Could not schedule the release. It no longer exists.')
  return release
}

// Whether this release locks shuffle (null: as the Rules screen says), and
// what opens it. The database reads both each time a friend asks how far
// they are, so a change counts at once.
export async function saveShuffle(id: string, changes: Partial<Pick<Release, 'shuffle_lock' | 'shuffle_lock_mode'>>): Promise<Release> {
  if (!supabase) throw new Error(NO_SERVER)
  const { data, error } = await supabase.from('releases').update(changes).eq('id', id).select().single()
  if (error) throw explain(error, 'save the shuffle lock')
  return data
}

// Whether friends can also hear the older mixes of this release's songs. The
// database applies it each time a friend asks for a mix.
export async function saveShowVersions(id: string, on: boolean): Promise<Release> {
  if (!supabase) throw new Error(NO_SERVER)
  const { data, error } = await supabase.from('releases').update({ show_versions: on }).eq('id', id).select().single()
  if (error) throw explain(error, 'save the choice')
  return data
}

// Whether friends can make lyric cards from this release's songs.
export async function saveLyricCards(id: string, on: boolean): Promise<Release> {
  if (!supabase) throw new Error(NO_SERVER)
  const { data, error } = await supabase.from('releases').update({ allow_lyric_cards: on }).eq('id', id).select().single()
  if (error) throw explain(error, 'save the choice')
  return data
}

// The line friends read on the countdown page. Empty takes it away.
export async function saveTeaser(id: string, text: string): Promise<Release> {
  if (!supabase) throw new Error(NO_SERVER)
  const { data, error } = await supabase
    .from('releases')
    .update({ teaser_text: text.trim() === '' ? null : text.trim() })
    .eq('id', id)
    .select()
    .single()
  if (error) throw explain(error, 'save the teaser')
  return data
}

// The friends picked for a release (their ids). They count only while the
// release is for selected friends.
export async function loadAudience(id: string): Promise<string[]> {
  if (!supabase) throw new Error(NO_SERVER)
  const { data, error } = await supabase.from('release_audience').select('user_id').eq('release_id', id)
  if (error) throw explain(error, 'load who gets this release')
  return data.map((row) => row.user_id)
}

// Sets who gets a release: everyone, or the picked friends. One step in the
// database, so the release is never half-way between two audiences.
export async function saveAudience(id: string, mode: Release['audience_mode'], userIds: string[]): Promise<void> {
  if (!supabase) throw new Error(NO_SERVER)
  const { error } = await supabase.rpc('set_audience', { p_release_id: id, p_mode: mode, p_user_ids: userIds })
  if (error) throw explain(error, 'save who gets this release')
}
