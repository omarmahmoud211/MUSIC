import { formatSize } from './loopVideo.ts'
import type { ReleaseType } from './releaseInfo.ts'

// The release tour: the few cards a friend taps through the first time they
// open a new release. Which cards there are, how long each stays, and the
// rules for the two files a tour can carry (a voice note, an intro video).
//
// This file needs no server and no browser, so the checks can run it.

// What the admin can add to a release's tour.
export interface TourContent {
  // The artist's note, in words.
  note: string | null
  // The same as a voice note.
  noteAudioPath: string | null
  // A video that plays in the place of the cover reveal.
  introVideoPath: string | null
  // The small blurred copy of the cover, which the reveal starts from.
  blurPath: string | null
}

export type TourCard = 'cover' | 'intro' | 'note' | 'tracks' | 'start'

export function hasNote(content: Pick<TourContent, 'note' | 'noteAudioPath'>): boolean {
  return Boolean(content.note?.trim()) || Boolean(content.noteAudioPath)
}

// The cards of a tour, in order. A single has the first card only. The note
// card is left out when there is no note, the tracklist when there are no
// tracks to list.
export function tourCards(type: ReleaseType, content: Pick<TourContent, 'note' | 'noteAudioPath' | 'introVideoPath'>, tracks: number): TourCard[] {
  const first: TourCard = content.introVideoPath ? 'intro' : 'cover'
  if (type === 'single') return [first]
  const cards: TourCard[] = [first]
  if (hasNote(content)) cards.push('note')
  if (tracks > 0) cards.push('tracks')
  cards.push('start')
  return cards
}

// The note is a few sentences, not a letter. The database holds the same line.
export const NOTE_MAX = 600

// How long the cover reveal stays, in milliseconds.
export const COVER_MS = 4200
// The tracks come in one by one, this far apart.
export const TRACK_STAGGER_MS = 120

// Long enough to read the note at an easy pace: between four and nine seconds.
export function noteTime(note: string | null): number {
  const letters = note?.trim().length ?? 0
  return Math.min(Math.max(2500 + letters * 55, 4000), 9000)
}

// Until the last track is in, and a moment to read the list.
export function tracksTime(tracks: number): number {
  return Math.min(1400 + Math.max(tracks, 0) * TRACK_STAGGER_MS + 2200, 7000)
}

// How long a card stays before the next one comes by itself. Null: it waits
// (the last card waits for a tap, the intro video for its own end).
export function cardTime(card: TourCard, note: string | null, tracks: number): number | null {
  if (card === 'cover') return COVER_MS
  if (card === 'note') return noteTime(note)
  if (card === 'tracks') return tracksTime(tracks)
  return null
}

// --- The voice note ---------------------------------------------------------------

export const NOTE_AUDIO_MAX_BYTES = 10 * 1024 * 1024
export const NOTE_AUDIO_MAX_SECONDS = 180

const megabytes = (bytes: number): string => (Math.ceil((bytes / (1024 * 1024)) * 10) / 10).toFixed(1)

// Which kind of sound file this is, when it is one the app takes: an MP3, or
// an M4A (what a phone's voice recorder makes).
export function noteAudioKind(file: { name: string; type: string }): 'mp3' | 'm4a' | null {
  const type = file.type.toLowerCase()
  if (type === 'audio/mpeg' || type === 'audio/mp3') return 'mp3'
  if (type === 'audio/mp4' || type === 'audio/x-m4a' || type === 'audio/m4a' || type === 'audio/aac') return 'm4a'
  if (type !== '') return null
  if (/\.mp3$/i.test(file.name)) return 'mp3'
  if (/\.m4a$/i.test(file.name)) return 'm4a'
  return null
}

export function noteAudioProblem(file: { name: string; type: string; size: number }): string | null {
  if (!noteAudioKind(file)) return 'A voice note has to be an MP3 or M4A file (what a phone voice recorder saves). Pick another file.'
  if (file.size === 0) return 'This file is empty.'
  if (file.size > NOTE_AUDIO_MAX_BYTES) return `This recording is ${megabytes(file.size)} MB. A voice note can be 10 MB at most: make it shorter and pick it again.`
  return null
}

const minutes = (seconds: number): string => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`

export function noteAudioLengthProblem(seconds: number): string | null {
  if (!Number.isFinite(seconds) || seconds <= 0) return 'This recording could not be read. Save it as MP3 or M4A once more and pick it again.'
  if (seconds > NOTE_AUDIO_MAX_SECONDS + 1) return `This recording is ${minutes(seconds)} long. A voice note can be 3 minutes at most: make it shorter and pick it again.`
  return null
}

// --- The intro video --------------------------------------------------------------

export const INTRO_MAX_BYTES = 20 * 1024 * 1024
export const INTRO_MAX_SECONDS = 30

export function introFileProblem(file: { name: string; type: string; size: number }): string | null {
  const mp4 = file.type === 'video/mp4' || (file.type === '' && /\.(mp4|m4v)$/i.test(file.name))
  if (!mp4) return 'An intro video has to be an MP4 file. Export or convert the video as MP4 and pick it again.'
  if (file.size === 0) return 'This file is empty.'
  if (file.size > INTRO_MAX_BYTES) return `This video is ${megabytes(file.size)} MB. An intro video can be 20 MB at most: make it shorter, smaller or lower in quality and pick it again.`
  return null
}

export function introLengthProblem(seconds: number): string | null {
  if (!Number.isFinite(seconds) || seconds <= 0) return 'This video could not be read. Export it as MP4 once more and pick it again.'
  if (seconds > INTRO_MAX_SECONDS + 0.5) return `This video is ${seconds.toFixed(1)} seconds long. An intro video can be 30 seconds at most: cut it shorter and pick it again.`
  return null
}

// Where the two files are kept: in the release's own folder, under a new
// name for every upload, so that nobody is shown an old one.
export const noteAudioPath = (releaseId: string, token: string, kind: 'mp3' | 'm4a'): string => `releases/${releaseId}/note-${token}.${kind}`
export const introVideoPath = (releaseId: string, token: string): string => `releases/${releaseId}/intro-${token}.mp4`

// "0:42, 640 KB"
export function soundFacts(seconds: number, bytes: number): string {
  return `${minutes(seconds)}, ${formatSize(bytes)}`
}

// --- End credits ------------------------------------------------------------------

// Credits roll for EPs and albums that have any credits to show.
export function rollsCredits(type: ReleaseType, releaseCredits: number, songCredits: number): boolean {
  return type !== 'single' && releaseCredits + songCredits > 0
}

// The releases completed since the last look. `before` remembers, for each
// release, when it was completed as last heard from the server (null: not
// yet), and is brought up to date here. A release that was already completed
// when it was first heard of is not new: its credits rolled another day.
export function newlyCompleted(before: Map<string, string | null>, now: Readonly<Record<string, { completedAt: string | null }>>): string[] {
  const fresh: string[] = []
  for (const [id, progress] of Object.entries(now)) {
    if (before.get(id) === null && progress.completedAt !== null) fresh.push(id)
    before.set(id, progress.completedAt)
  }
  for (const id of [...before.keys()]) if (!(id in now)) before.delete(id)
  return fresh
}

// How fast the credits climb, in pixels a second, and the shortest a roll lasts.
export const ROLL_SPEED = 46
export const ROLL_SHORTEST_SECONDS = 9

// How long the roll takes: from just under the screen until the last line
// has left at the top.
export function rollSeconds(screenHeight: number, creditsHeight: number): number {
  const size = (pixels: number): number => (Number.isFinite(pixels) && pixels > 0 ? pixels : 0)
  return Math.max((size(screenHeight) + size(creditsHeight)) / ROLL_SPEED, ROLL_SHORTEST_SECONDS)
}
