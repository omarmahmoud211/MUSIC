import type { Database } from './database.types.ts'

// Small rules about songs that need no server: titles, featured artists,
// lengths, and the release type that fits a number of tracks.

type ReleaseType = Database['public']['Enums']['release_type']

export const SONG_TITLE_MAX = 100
export const FEATURE_MAX = 60
export const FEATURES_MAX = 10
// The storage plan takes files up to 50 MB.
export const SONG_BYTES_MAX = 50 * 1024 * 1024

// A first title for a song, from the name of its file:
// "01 - My_Song (final).mp3" becomes "My Song (final)".
export function titleFromFileName(name: string): string {
  return name
    .replace(/\.[a-z0-9]{2,5}$/i, '')
    .replace(/_/g, ' ')
    // A track number in front counts only with a dash, dot or bracket after
    // it, so that "7 Rings" keeps its 7.
    .replace(/^\s*\d{1,3}\s*(?:[-–—)]|\.(?=\s))\s*/, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, SONG_TITLE_MAX)
    .trim()
}

// Turns "Name One, Name Two" into a list of names. Arabic commas, semicolons
// and new lines separate names too. A name typed twice is kept once.
export function parseFeatures(text: string): string[] {
  const names: string[] = []
  for (const part of text.split(/[,،;؛\n]+/)) {
    const name = part.replace(/\s+/g, ' ').trim().slice(0, FEATURE_MAX).trim()
    if (name && !names.some((known) => known.toLowerCase() === name.toLowerCase())) names.push(name)
    if (names.length === FEATURES_MAX) break
  }
  return names
}

export function formatFeatures(features: string[]): string {
  return features.join(', ')
}

// "3:07", or "1:02:07" from an hour up.
export function formatDuration(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000))
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const seconds = String(total % 60).padStart(2, '0')
  return hours > 0 ? `${hours}:${String(minutes).padStart(2, '0')}:${seconds}` : `${minutes}:${seconds}`
}

// The length of a whole release, in words: "42 sec", "17 min", "1 hr 5 min".
export function formatTotal(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000))
  if (total < 60) return `${total} sec`
  const minutes = Math.round(total / 60)
  if (minutes < 60) return `${minutes} min`
  const rest = minutes % 60
  return rest === 0 ? `${minutes / 60} hr` : `${Math.floor(minutes / 60)} hr ${rest} min`
}

// "7.5 MB", "50 MB"
export function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} kB`
  return `${Number((bytes / (1024 * 1024)).toFixed(1))} MB`
}

// The type a release with this many tracks usually is.
export function suggestType(tracks: number): ReleaseType {
  if (tracks >= 7) return 'album'
  if (tracks >= 2) return 'ep'
  return 'single'
}

// The type to switch to when the number of tracks went from `before` to
// `after`, or null to leave the type alone. The type follows the number of
// tracks only for as long as it was following it: a type the admin picked by
// hand stays.
export function typeAfterCountChange(type: ReleaseType, before: number, after: number): ReleaseType | null {
  const next = suggestType(after)
  return type === suggestType(before) && type !== next ? next : null
}

// Moves one item of a list to another place and gives the new list.
export function moved<T>(list: readonly T[], from: number, to: number): T[] {
  const next = list.slice()
  if (from < 0 || from >= next.length) return next
  const [item] = next.splice(from, 1)
  next.splice(Math.min(Math.max(to, 0), next.length), 0, item)
  return next
}

// Credits as the release page lists them: one line per role, with every name
// that has it, in the order the roles first appear. "Producer: A, B".
export function creditLines(credits: readonly { role: string; name: string }[]): { role: string; names: string[] }[] {
  const lines: { role: string; names: string[] }[] = []
  for (const credit of credits) {
    const line = lines.find((known) => known.role.toLowerCase() === credit.role.toLowerCase())
    if (!line) lines.push({ role: credit.role, names: [credit.name] })
    else if (!line.names.includes(credit.name)) line.names.push(credit.name)
  }
  return lines
}
