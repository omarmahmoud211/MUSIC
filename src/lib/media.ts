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
