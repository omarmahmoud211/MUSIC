import type { Database } from './database.types.ts'
import { explain, NO_SERVER } from './errors.ts'
import { EXTRA_NOTE_MAX, extraAudioPath, extraFolder, extraImagePath, extraVideoPath, photosIn, tidyTitle, type ExtraKind, type RuleFields } from './extraInfo.ts'
import { listFiles, removeFiles } from './media.ts'
import { supabase } from './supabase.ts'
import { uploadLarge } from './upload.ts'

// Extras as the admin works with them: the rows, their files, and what was
// opened by hand. The database lets only the admin do any of this, and keeps
// every file inside its extra's own folder. What a friend gets of an extra is
// decided by the database each time they ask.

export type Extra = Database['public']['Tables']['extras']['Row']
// An extra belongs to a release or to a song, never both.
export type ExtraOwner = { releaseId: string } | { songId: string }

// Every upload gets a new name, so a browser may keep its copy for a year.
const KEEP_FOR_A_YEAR = '31536000'

type Options = { onProgress?: (done: number) => void; signal?: AbortSignal }

export const ruleFieldsOf = (extra: Extra): RuleFields => ({
  type: extra.rule_type,
  threshold: extra.rule_threshold,
  songId: extra.rule_song_id,
  releaseId: extra.rule_release_id,
  unlockAt: extra.rule_unlock_at,
})

// The extras of a release or of a song, in their order. The rule of a hidden
// track is not among them: that is edited where the track is hidden.
export async function loadExtras(owner: ExtraOwner): Promise<Extra[]> {
  if (!supabase) throw new Error(NO_SERVER)
  const query = supabase.from('extras').select('*').neq('kind', 'hidden_track')
  const { data, error } = await ('releaseId' in owner ? query.eq('release_id', owner.releaseId) : query.eq('song_id', owner.songId))
    .order('position')
    .order('created_at')
    .order('id')
  if (error) throw explain(error, 'load the extras')
  return data
}

// How many extras each of these songs has.
export async function countSongExtras(songIds: readonly string[]): Promise<Map<string, number>> {
  if (!supabase) throw new Error(NO_SERVER)
  const counts = new Map<string, number>()
  if (songIds.length === 0) return counts
  const { data, error } = await supabase.from('extras').select('song_id').in('song_id', [...songIds]).neq('kind', 'hidden_track')
  if (error) throw explain(error, 'load the extras')
  for (const row of data) if (row.song_id) counts.set(row.song_id, (counts.get(row.song_id) ?? 0) + 1)
  return counts
}

// Adds an empty extra after the ones that are there. `after` is the position
// of the last of those (0 when there are none). It starts out locked and
// secret, so that friends see nothing of it while it is being filled in.
export async function addExtra(owner: ExtraOwner, kind: ExtraKind, after: number): Promise<Extra> {
  if (!supabase) throw new Error(NO_SERVER)
  const { data, error } = await supabase
    .from('extras')
    .insert({
      ...('releaseId' in owner ? { release_id: owner.releaseId } : { song_id: owner.songId }),
      kind,
      position: after + 1,
      rule_type: 'manual',
      show_when_locked: false,
    })
    .select()
    .single()
  if (error) throw explain(error, 'add the extra')
  return data
}

export interface ExtraChanges {
  title?: string
  body?: string
  showWhenLocked?: boolean
  rule?: RuleFields
}

export async function saveExtra(id: string, changes: ExtraChanges): Promise<Extra> {
  if (!supabase) throw new Error(NO_SERVER)
  const row: Database['public']['Tables']['extras']['Update'] = {}
  if (changes.title !== undefined) row.title = tidyTitle(changes.title)
  if (changes.body !== undefined) row.body = changes.body.slice(0, EXTRA_NOTE_MAX)
  if (changes.showWhenLocked !== undefined) row.show_when_locked = changes.showWhenLocked
  if (changes.rule) {
    row.rule_type = changes.rule.type
    row.rule_threshold = changes.rule.threshold
    row.rule_song_id = changes.rule.songId
    row.rule_release_id = changes.rule.releaseId
    row.rule_unlock_at = changes.rule.unlockAt
  }
  const { data, error } = await supabase.from('extras').update(row).eq('id', id).select().single()
  if (error) throw explain(error, 'save the extra')
  return data
}

// Swaps the places of two extras that stand next to each other.
export async function swapExtras(first: Extra, second: Extra): Promise<void> {
  if (!supabase) throw new Error(NO_SERVER)
  // Two extras can hold the same position (both made at the same moment on
  // two devices): the swap then gives them two that differ.
  const low = Math.min(first.position, second.position)
  const high = Math.max(first.position, second.position, low + 1)
  const one = await supabase.from('extras').update({ position: high }).eq('id', first.id).select('id').single()
  if (one.error) throw explain(one.error, 'save the new order')
  const two = await supabase.from('extras').update({ position: low }).eq('id', second.id).select('id').single()
  if (two.error) throw explain(two.error, 'save the new order')
}

// Deletes an extra for good. The row goes first, so that friends lose it at
// once; its files then only take up room, and go right after.
export async function removeExtra(id: string): Promise<void> {
  if (!supabase) throw new Error(NO_SERVER)
  const { data, error } = await supabase.from('extras').delete().eq('id', id).select('id')
  if (error) throw explain(error, 'delete the extra')
  if (data.length === 0) throw new Error('Could not delete the extra. It no longer exists, or only the admin may do this.')
  await removeFiles(await listFiles(extraFolder(id), 0)).catch(() => undefined)
}

// --- Files ----------------------------------------------------------------------

// Uploads the one file of an audio or video extra, points the extra at it,
// and deletes the file it replaces.
async function putFile(extra: Extra, path: string, file: Blob, contentType: string, what: string, options: Options): Promise<Extra> {
  if (!supabase) throw new Error(NO_SERVER)
  await uploadLarge(path, file, { contentType, cacheControl: KEEP_FOR_A_YEAR, what, ...options })
  const { data, error } = await supabase.from('extras').update({ media_path: path }).eq('id', extra.id).select().single()
  if (error) {
    await removeFiles([path]).catch(() => undefined)
    throw explain(error, `save ${what}`)
  }
  const previous = extra.media_path
  if (previous && previous !== path) await removeFiles([previous]).catch(() => undefined)
  return data
}

export function saveExtraAudio(extra: Extra, file: Blob, kind: 'mp3' | 'm4a', options: Options = {}): Promise<Extra> {
  const path = extraAudioPath(extra.id, crypto.randomUUID().slice(0, 8), kind)
  return putFile(extra, path, file, kind === 'mp3' ? 'audio/mpeg' : 'audio/mp4', 'the audio', options)
}

export function saveExtraVideo(extra: Extra, file: Blob, options: Options = {}): Promise<Extra> {
  return putFile(extra, extraVideoPath(extra.id, crypto.randomUUID().slice(0, 8)), file, 'video/mp4', 'the video', options)
}

export async function removeExtraFile(extra: Extra): Promise<Extra> {
  if (!supabase) throw new Error(NO_SERVER)
  const { data, error } = await supabase.from('extras').update({ media_path: null }).eq('id', extra.id).select().single()
  if (error) throw explain(error, 'remove the file')
  if (extra.media_path) await removeFiles([extra.media_path]).catch(() => undefined)
  return data
}

// The photos of an extra, in order.
export async function loadPhotos(extraId: string): Promise<string[]> {
  return photosIn(await listFiles(extraFolder(extraId), 0))
}

// Adds one photo (already made small) as number `number` of the set. An extra
// with photos points at its folder.
export async function addPhoto(extra: Extra, photo: Blob, number: number, options: Options = {}): Promise<string> {
  if (!supabase) throw new Error(NO_SERVER)
  const path = extraImagePath(extra.id, number, crypto.randomUUID().slice(0, 8))
  await uploadLarge(path, photo, { contentType: 'image/jpeg', cacheControl: KEEP_FOR_A_YEAR, what: 'the photo', ...options })
  if (extra.media_path !== extraFolder(extra.id)) {
    const { error } = await supabase.from('extras').update({ media_path: extraFolder(extra.id) }).eq('id', extra.id).select('id').single()
    if (error) {
      await removeFiles([path]).catch(() => undefined)
      throw explain(error, 'save the photo')
    }
  }
  return path
}

export async function removePhoto(path: string): Promise<void> {
  await removeFiles([path])
}

// --- Opened by hand ---------------------------------------------------------------

export interface ManualUnlocks {
  // Opened for every friend.
  everyone: boolean
  // The friends it was opened for one by one.
  users: string[]
}

export async function loadManualUnlocks(extraId: string): Promise<ManualUnlocks> {
  if (!supabase) throw new Error(NO_SERVER)
  const { data, error } = await supabase.from('manual_unlocks').select('user_id').eq('extra_id', extraId)
  if (error) throw explain(error, 'load who it was opened for')
  return { everyone: data.some((row) => row.user_id === null), users: data.flatMap((row) => (row.user_id ? [row.user_id] : [])) }
}

// Opens an extra by hand for one friend (or for everyone: userId null), or
// takes that back. The friend's own progress with the rule is not touched.
export async function setManualUnlock(extraId: string, userId: string | null, open: boolean): Promise<void> {
  if (!supabase) throw new Error(NO_SERVER)
  if (open) {
    const { error } = await supabase.from('manual_unlocks').insert({ extra_id: extraId, user_id: userId })
    // Already open for them: nothing to do.
    if (error && error.code !== '23505') throw explain(error, 'open the extra')
    return
  }
  const query = supabase.from('manual_unlocks').delete().eq('extra_id', extraId)
  const { error } = await (userId === null ? query.is('user_id', null) : query.eq('user_id', userId))
  if (error) throw explain(error, 'lock the extra again')
}

// --- Deleting what extras belong to --------------------------------------------------

// The folders of the extras of a release and of these songs. Deleting a
// release or a song deletes its extras' rows; their files go through here.
export async function extraFoldersOf(releaseId: string | null, songIds: readonly string[]): Promise<string[]> {
  if (!supabase) throw new Error(NO_SERVER)
  const ids: string[] = []
  if (releaseId) {
    const { data, error } = await supabase.from('extras').select('id').eq('release_id', releaseId)
    if (error) throw explain(error, 'look up the extras')
    ids.push(...data.map((row) => row.id))
  }
  if (songIds.length > 0) {
    const { data, error } = await supabase.from('extras').select('id').in('song_id', [...songIds])
    if (error) throw explain(error, 'look up the extras')
    ids.push(...data.map((row) => row.id))
  }
  return ids.map(extraFolder)
}

// --- The friends an extra can be opened for ------------------------------------------

export interface Listener {
  id: string
  name: string
}

// Every friend (not the admin), oldest account first.
export async function loadListeners(): Promise<Listener[]> {
  if (!supabase) throw new Error(NO_SERVER)
  const { data, error } = await supabase.from('profiles').select('id, display_name, username').eq('role', 'listener').order('created_at')
  if (error) throw explain(error, 'load your friends')
  return data.map((row) => ({ id: row.id, name: row.display_name.trim() || row.username }))
}

// --- Hidden tracks --------------------------------------------------------------

// The rule that opens a hidden track, or null when the song is not hidden.
export async function loadHiddenRule(songId: string): Promise<Extra | null> {
  if (!supabase) throw new Error(NO_SERVER)
  const { data, error } = await supabase.from('extras').select('*').eq('song_id', songId).eq('kind', 'hidden_track').maybeSingle()
  if (error) throw explain(error, 'load the rule of the hidden track')
  return data
}

// Hides a track of a release from friends and answers with the rule that
// opens it. A new rule starts as "only by hand" and secret.
export async function hideTrack(releaseId: string, songId: string): Promise<Extra> {
  if (!supabase) throw new Error(NO_SERVER)
  const hidden = await supabase.rpc('hide_track', { p_release_id: releaseId, p_song_id: songId })
  if (hidden.error) throw explain(hidden.error, 'hide the track')
  const { data, error } = await supabase.from('extras').select('*').eq('id', hidden.data).single()
  if (error) throw explain(error, 'load the rule of the hidden track')
  return data
}

// Makes a hidden track an ordinary one again. Its rule is deleted.
export async function showTrack(releaseId: string, songId: string): Promise<void> {
  if (!supabase) throw new Error(NO_SERVER)
  const { error } = await supabase.rpc('show_track', { p_release_id: releaseId, p_song_id: songId })
  if (error) throw explain(error, 'show the track')
}
