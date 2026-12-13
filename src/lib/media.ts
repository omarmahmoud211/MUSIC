import { explainStorage, NO_SERVER } from './errors.ts'
import { supabase } from './supabase.ts'

// Every file (covers, songs) lives in one private storage bucket. A file is
// shown through a signed link: an address that works for a few hours and for
// that one file only. The database decides who may get a link for which file,
// so asking for a link to a file you may not open simply gives nothing.

export const MEDIA_BUCKET = 'media'
// Signed links expire after 6 hours.
export const LINK_SECONDS = 6 * 60 * 60
// A link already handed out is reused only while it has this long left.
const SPARE_MS = 30 * 60 * 1000

const links = new Map<string, { url: string; until: number }>()

// Signed links for several files at once. A file that is missing, or that you
// may not open, is left out of the answer.
export async function mediaLinks(paths: string[]): Promise<Map<string, string>> {
  if (!supabase) throw new Error(NO_SERVER)
  const now = Date.now()
  const result = new Map<string, string>()
  const wanted: string[] = []
  for (const path of new Set(paths)) {
    const known = links.get(path)
    if (known && known.until - now > SPARE_MS) result.set(path, known.url)
    else wanted.push(path)
  }
  if (wanted.length === 0) return result

  const { data, error } = await supabase.storage.from(MEDIA_BUCKET).createSignedUrls(wanted, LINK_SECONDS)
  if (error) throw explainStorage(error, 'load the files')
  for (const entry of data) {
    if (entry.error || !entry.path || !entry.signedUrl) continue
    links.set(entry.path, { url: entry.signedUrl, until: now + LINK_SECONDS * 1000 })
    result.set(entry.path, entry.signedUrl)
  }
  return result
}

// Call this after a file was replaced or deleted, so its old link is not reused.
export function forgetMediaLink(path: string): void {
  links.delete(path)
}

// Every file under a folder, also those inside its folders. Two levels down is
// as deep as this app goes: songs/{song}/{version}/audio.mp3.
export async function listFiles(folder: string, deeper: number = 2): Promise<string[]> {
  if (!supabase) throw new Error(NO_SERVER)
  const { data, error } = await supabase.storage.from(MEDIA_BUCKET).list(folder, { limit: 1000 })
  if (error) throw explainStorage(error, 'look up the files')
  const files: string[] = []
  const folders: string[] = []
  // Storage lists a folder as an entry without an id.
  for (const entry of data) (entry.id === null ? folders : files).push(`${folder}/${entry.name}`)
  if (deeper > 0) {
    for (const inside of await Promise.all(folders.map((path) => listFiles(path, deeper - 1)))) files.push(...inside)
  }
  return files
}

// Deletes files for good. Files can only be deleted here, through the storage
// service: the database refuses to do it.
export async function removeFiles(paths: string[]): Promise<void> {
  if (!supabase) throw new Error(NO_SERVER)
  if (paths.length === 0) return
  const { data, error } = await supabase.storage.from(MEDIA_BUCKET).remove(paths)
  if (error) throw explainStorage(error, 'delete the files')
  // Storage answers "fine, nothing deleted" when it refuses, so count.
  if (data.length < paths.length) throw new Error('Could not delete the files. Only the admin may do this.')
  for (const path of paths) forgetMediaLink(path)
}
