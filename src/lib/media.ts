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

// Links are also kept in the browser's storage, so that opening the app again
// asks for the same addresses and the browser can show covers and play songs
// it already downloaded, instead of fetching them again. They are kept for
// one account only and dropped when that account logs out.
const STORE_KEY = 'music.links.v1'
// Whose links are in `links` right now. undefined: not looked yet.
let holder: string | null | undefined

function restore(userId: string | null): void {
  if (holder === userId) return
  holder = userId
  links.clear()
  if (!userId) return
  try {
    const saved = JSON.parse(localStorage.getItem(STORE_KEY) ?? 'null') as { owner?: unknown; links?: unknown } | null
    if (saved?.owner !== userId || !Array.isArray(saved.links)) return
    const now = Date.now()
    for (const entry of saved.links as [unknown, { url?: unknown; until?: unknown } | null][]) {
      const [path, link] = entry
      if (typeof path === 'string' && typeof link?.url === 'string' && typeof link.until === 'number' && link.until - now > SPARE_MS) {
        links.set(path, { url: link.url, until: link.until })
      }
    }
  } catch {
    // Storage that is full, switched off or holds something else: start empty.
  }
}

function keep(): void {
  if (!holder) return
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify({ owner: holder, links: [...links] }))
  } catch {
    // The links still work for as long as this tab is open.
  }
}

// A link that is at hand right now, without asking the server.
export function knownMediaLink(path: string): string | null {
  const known = links.get(path)
  return known && known.until - Date.now() > SPARE_MS ? known.url : null
}

// Call this when the person logs out: the next one starts with no links.
export function forgetAllMediaLinks(): void {
  holder = undefined
  links.clear()
  try {
    localStorage.removeItem(STORE_KEY)
  } catch {
    // Nothing was kept then.
  }
}

// Signed links for several files at once. A file that is missing, or that you
// may not open, is left out of the answer.
export async function mediaLinks(paths: string[]): Promise<Map<string, string>> {
  if (!supabase) throw new Error(NO_SERVER)
  const { data: who } = await supabase.auth.getSession()
  restore(who.session?.user.id ?? null)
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
  keep()
  return result
}

// Call this after a file was replaced or deleted, so its old link is not reused.
export function forgetMediaLink(path: string): void {
  links.delete(path)
  keep()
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
