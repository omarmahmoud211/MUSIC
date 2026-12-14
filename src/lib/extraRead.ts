import { explain, NO_SERVER } from './errors.ts'
import { extraFolder, photosIn } from './extraInfo.ts'
import type { FriendExtra } from './extraView.ts'
import { listFiles } from './media.ts'
import { supabase } from './supabase.ts'

// Reading extras as a listener. Kept apart from extras.ts (the admin's
// changes and uploads), so that friends do not download the admin's code.

// The extras of a release and of its songs, as the database hands them to the
// person who asks: open ones whole, locked ones that may be shown without
// their content, secret ones not at all.
//
// asNewFriend: for the admin's preview, the list as a friend who has not
// listened to anything gets it. For anyone else it changes nothing.
export async function loadReleaseExtras(releaseId: string, asNewFriend: boolean = false): Promise<FriendExtra[]> {
  if (!supabase) throw new Error(NO_SERVER)
  const { data, error } = await supabase.rpc('release_extras', { p_release_id: releaseId, p_as_friend: asNewFriend })
  if (error) throw explain(error, 'load the extras')
  return data.map((row) => ({
    id: row.id,
    releaseId: row.release_id,
    songId: row.song_id,
    kind: row.kind,
    title: row.title,
    position: row.position,
    unlocked: row.unlocked,
    body: row.body,
    mediaPath: row.media_path,
    ruleType: row.rule_type,
    ruleSongId: row.rule_song_id,
    ruleReleaseId: row.rule_release_id,
    unlockAt: row.unlock_at,
    have: row.have,
    need: row.need,
  }))
}

// The pictures of an open set of photos, in order.
export async function loadPhotoPaths(extraId: string): Promise<string[]> {
  return photosIn(await listFiles(extraFolder(extraId), 0))
}
