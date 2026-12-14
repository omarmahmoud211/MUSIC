import { cairoInstant } from './schedule.ts'

// The small rules for the mixes of a song and for deluxe tracks, kept apart
// from the server so that they can be checked by themselves.

// --- Mixes -----------------------------------------------------------------

// A mix has a short name of its own, or none.
export const MIX_NAME_MAX = 60

export interface MixLike {
  id: string
  label: string
  // When it was uploaded.
  createdAt: string
}

const uploaded = (mix: MixLike) => Date.parse(mix.createdAt) || 0

// The mixes of a song in the order they were uploaded.
export function oldestFirst<T extends MixLike>(mixes: readonly T[]): T[] {
  return [...mixes].sort((a, b) => uploaded(a) - uploaded(b) || a.id.localeCompare(b.id))
}

// What a name typed by the admin becomes: no spaces at the ends, no rows of
// spaces, not too long.
export function tidyMixName(text: string): string {
  return text.replace(/\s+/g, ' ').trim().slice(0, MIX_NAME_MAX).trim()
}

export interface NamedMix<T> {
  mix: T
  // Its own name, or "Mix 1", "Mix 2" … counted from the first one uploaded.
  name: string
  // The mix friends hear.
  current: boolean
}

// The mixes of a song for a list: the newest first, each with what it is
// called.
export function listMixes<T extends MixLike>(mixes: readonly T[], currentId: string | null): NamedMix<T>[] {
  return oldestFirst(mixes)
    .map((mix, index) => ({ mix, name: tidyMixName(mix.label) || `Mix ${index + 1}`, current: mix.id === currentId }))
    .reverse()
}

// What the player needs to know of a song to play it in one of its mixes.
interface Playable {
  songId: string
  versionId: string
  durationMs: number
  audioPath: string
  analysisPath: string | null
  mixName?: string | null
}

// A queue with one song in another of its mixes: the same song, with that
// mix's sound, length and analysis. `name` is what the mix is called.
export function withMix<T extends Playable>(
  queue: readonly T[],
  mix: { id: string; songId: string; durationMs: number; audioPath: string; analysisPath: string | null },
  name: string,
): T[] {
  return queue.map((track) =>
    track.songId === mix.songId ? { ...track, versionId: mix.id, durationMs: mix.durationMs, audioPath: mix.audioPath, analysisPath: mix.analysisPath, mixName: name } : track,
  )
}

// "2 mixes" on a track that has more than one to hear.
export function mixCount(count: number): string {
  return `${count} mixes`
}

// --- Deluxe tracks ----------------------------------------------------------

export type Edition = 'standard' | 'deluxe'

export interface Placed {
  edition: Edition
  // When a deluxe track came (or comes) out. Empty for a standard track.
  availableAt: string | null
}

// The tracks of a release in the two groups friends see: the release as it
// came out, and what was added to it afterwards. Each keeps its order.
export function byEdition<T extends Placed>(tracks: readonly T[]): { standard: T[]; deluxe: T[] } {
  return { standard: tracks.filter((track) => track.edition !== 'deluxe'), deluxe: tracks.filter((track) => track.edition === 'deluxe') }
}

// Whether a track is out at this moment.
export function isOut(track: Placed, now: number): boolean {
  return track.availableAt === null || Date.parse(track.availableAt) <= now
}

// A deluxe track wears a NEW tag for this many days after it came out…
export const NEW_DAYS = 30

// …or until the person has played it, whichever comes first.
export function isNew(track: Placed, played: boolean, now: number): boolean {
  if (track.edition !== 'deluxe' || track.availableAt === null || played) return false
  const since = now - Date.parse(track.availableAt)
  return since >= 0 && since < NEW_DAYS * 86_400_000
}

// When the admin wants the deluxe tracks he is adding to come out: right
// away, or at a day and time on Cairo's clock. Answers with the moment (null
// for right away), or with what is wrong with the day and time.
export function deluxeDrop(when: 'now' | 'later', date: string, time: string, now: number): { at: string | null } | { problem: string } {
  if (when === 'now') return { at: null }
  const instant = cairoInstant(date, time)
  if (instant === null) return { problem: 'Pick a day and a time for the drop.' }
  if (instant <= now) return { problem: 'That time has passed. Pick a later one, or choose Right away.' }
  return { at: new Date(instant).toISOString() }
}
