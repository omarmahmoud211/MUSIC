import { cairoDateTime } from './time.ts'

// The small rules for extras, kept apart from the server so that they can be
// checked by themselves. An extra is something attached to a release or to a
// song, with one rule that says when it opens for a friend.

export type ExtraKind = 'audio' | 'note' | 'images' | 'video' | 'visualizer' | 'hidden_track'
export type ExtraRule = 'always' | 'song_listens' | 'release_complete' | 'date' | 'group_goal' | 'manual'

export const EXTRA_TITLE_MAX = 80
export const EXTRA_NOTE_MAX = 4000
// How many pictures one set of photos can hold.
export const EXTRA_IMAGES_MAX = 12
// The longer side of a saved photo, in pixels.
export const EXTRA_IMAGE_SIDE = 1600
export const EXTRA_AUDIO_MAX_BYTES = 20 * 1024 * 1024
// The most listens a rule can ask for. The database has the same limit.
export const THRESHOLD_MAX = 100000
// Offered when a rule asks for a number of listens.
export const LISTEN_IDEAS = [1, 3, 5] as const
export const LISTENS_DEFAULT = 3
export const GROUP_GOAL_DEFAULT = 25

// The kinds the admin can add. A hidden track is made on the Tracks step.
export const EXTRA_KINDS: readonly { value: ExtraKind; label: string; says: string; songOnly: boolean }[] = [
  { value: 'note', label: 'Note', says: 'Words to read: the story behind it, a memory, a thank-you.', songOnly: false },
  { value: 'audio', label: 'Audio', says: 'Something to hear: a demo, a voice memo, an early take.', songOnly: false },
  { value: 'images', label: 'Photos', says: 'Up to 12 pictures: the studio, the notebook, a cover that was not used.', songOnly: false },
  { value: 'video', label: 'Loop video', says: 'A short silent clip for the Now Playing screen of this song.', songOnly: true },
  { value: 'visualizer', label: 'Visualizer style', says: 'One of the visualizer styles, for this song.', songOnly: true },
]

export function kindLabel(kind: ExtraKind): string {
  return EXTRA_KINDS.find((entry) => entry.value === kind)?.label ?? 'Hidden track'
}

// The kinds that can be added to a release (false) or to a song (true).
export function kindsFor(song: boolean): ExtraKind[] {
  return EXTRA_KINDS.filter((entry) => song || !entry.songOnly).map((entry) => entry.value)
}

export const EXTRA_RULES: readonly { value: ExtraRule; label: string; says: string }[] = [
  { value: 'always', label: 'Always open', says: 'Friends have it from the start.' },
  { value: 'song_listens', label: 'After a number of listens', says: 'Opens for a friend once they have heard a song in full that many times.' },
  { value: 'release_complete', label: 'When the release is completed', says: 'Opens for a friend once they have heard every track of this release in full.' },
  { value: 'date', label: 'On a date', says: 'Opens for everyone at the day and time you set.' },
  { value: 'group_goal', label: 'Group goal', says: 'Opens for everyone once all friends together reach a number of full listens.' },
  { value: 'manual', label: 'Only by hand', says: 'Stays locked until you open it yourself, for one friend or for everyone.' },
]

export function isRule(value: unknown): value is ExtraRule {
  return EXTRA_RULES.some((entry) => entry.value === value)
}

// The rule of one extra, as the app holds it.
export interface RuleFields {
  type: ExtraRule
  // N, for song_listens and group_goal.
  threshold: number | null
  // The song or the release the rule looks at.
  songId: string | null
  releaseId: string | null
  // When a dated extra opens.
  unlockAt: string | null
}

const EMPTY: Omit<RuleFields, 'type'> = { threshold: null, songId: null, releaseId: null, unlockAt: null }

// What a rule becomes when the admin picks another kind of rule: only the
// fields that kind uses, with a sensible start. `home` is where the extra
// lives: its release, and its song when it belongs to one.
export function ruleOf(type: ExtraRule, before: RuleFields, home: { releaseId: string; songId: string | null }): RuleFields {
  if (type === before.type) return before
  if (type === 'song_listens') return { ...EMPTY, type, threshold: LISTENS_DEFAULT, songId: before.songId ?? home.songId }
  if (type === 'release_complete') return { ...EMPTY, type, releaseId: home.releaseId }
  if (type === 'date') return { ...EMPTY, type, unlockAt: before.unlockAt }
  if (type === 'group_goal') {
    // Of a song's extra the song, of a release's extra the whole release.
    return { ...EMPTY, type, threshold: GROUP_GOAL_DEFAULT, ...(home.songId ? { songId: home.songId } : { releaseId: home.releaseId }) }
  }
  return { ...EMPTY, type }
}

const wholeNumber = (value: number | null): value is number => value !== null && Number.isInteger(value) && value >= 1 && value <= THRESHOLD_MAX

// What is still missing from a rule, in words, or null when it can work.
export function ruleProblem(rule: RuleFields): string | null {
  if (rule.type === 'song_listens') {
    if (!rule.songId) return 'Pick the song whose listens count.'
    if (!wholeNumber(rule.threshold)) return 'Say how many listens it takes: a whole number from 1 up.'
  }
  if (rule.type === 'release_complete' && !rule.releaseId) return 'This rule has lost its release. Pick the rule again.'
  if (rule.type === 'date' && (!rule.unlockAt || Number.isNaN(Date.parse(rule.unlockAt)))) return 'Pick the day and the time it opens.'
  if (rule.type === 'group_goal') {
    if (!rule.songId && !rule.releaseId) return 'Pick what the listens are counted of: this release or one of its songs.'
    if (!wholeNumber(rule.threshold)) return 'Say how many listens the group needs: a whole number from 1 up.'
  }
  return null
}

// A number of listens typed into a box: a whole number from 1 up, or null.
export function parseThreshold(text: string): number | null {
  const tidy = text.trim()
  if (!/^\d{1,6}$/.test(tidy)) return null
  const value = Number(tidy)
  return wholeNumber(value) ? value : null
}

const times = (count: number) => (count === 1 ? '1 full listen' : `${count} full listens`)

// A rule in one sentence, for the admin. `nameOf` gives the title of a song.
export function ruleSentence(rule: RuleFields, nameOf: (songId: string) => string | null, now: number): string {
  if (ruleProblem(rule)) return 'Not finished: this rule still needs something.'
  const song = rule.songId ? `“${nameOf(rule.songId) ?? 'a song that is not on this release'}”` : 'this release'
  switch (rule.type) {
    case 'always':
      return 'Open for every friend from the start.'
    case 'song_listens':
      return `Opens for a friend after ${times(rule.threshold ?? 0)} of ${song}.`
    case 'release_complete':
      return 'Opens for a friend once they have heard every track of this release in full.'
    case 'date': {
      const at = rule.unlockAt ?? ''
      return Date.parse(at) <= now ? `Open for everyone since ${cairoDateTime(at)} (Cairo time).` : `Opens for everyone ${cairoDateTime(at)} (Cairo time).`
    }
    case 'group_goal':
      return `Opens for everyone once all friends together have ${times(rule.threshold ?? 0)} of ${song}.`
    case 'manual':
      return 'Stays locked until you open it by hand.'
  }
}

// What a title typed by the admin becomes.
export function tidyTitle(text: string): string {
  return text.replace(/\s+/g, ' ').trim().slice(0, EXTRA_TITLE_MAX).trim()
}

// --- What a friend is shown of a locked extra -----------------------------------

export interface LockedFacts {
  ruleType: ExtraRule
  have: number | null
  need: number | null
  unlockAt: string | null
}

// The line under a locked extra: how far along its rule is. `when` puts a
// moment into words (on Cairo's clock, unless told otherwise).
export function lockedLine(extra: LockedFacts, when: (iso: string) => string = cairoDateTime): string {
  const { have, need } = extra
  const counted = have !== null && need !== null && need > 0
  if (extra.ruleType === 'song_listens' && counted) return `${Math.min(have, need)} of ${need} ${need === 1 ? 'listen' : 'listens'}`
  if (extra.ruleType === 'release_complete' && counted) return `${Math.min(have, need)} of ${need} tracks heard`
  if (extra.ruleType === 'group_goal' && counted) return `Crew listens ${Math.min(have, need)} / ${need}`
  if (extra.ruleType === 'date' && extra.unlockAt) return `Opens ${when(extra.unlockAt)}`
  return 'Locked'
}

// How much of a rule is done, from 0 to 1, for a progress line. Null when
// the rule has nothing to count.
export function lockedShare(extra: LockedFacts): number | null {
  if (extra.have === null || extra.need === null || extra.need <= 0) return null
  return Math.min(Math.max(extra.have / extra.need, 0), 1)
}

// --- Files ----------------------------------------------------------------------

// Every extra keeps its files in a folder of its own. The database lets a
// friend read that folder only once the extra is open for them.
export const extraFolder = (extraId: string): string => `extras/${extraId}`

// Every upload gets a new name (`token` is a few random letters), so a phone
// never plays the old file in place of a new one.
export const extraAudioPath = (extraId: string, token: string, kind: 'mp3' | 'm4a'): string => `extras/${extraId}/audio-${token}.${kind}`
export const extraVideoPath = (extraId: string, token: string): string => `extras/${extraId}/loop-${token}.mp4`

// Photos are numbered, so that a list of the folder by name is their order.
export const extraImagePath = (extraId: string, number: number, token: string): string => `extras/${extraId}/photo-${String(number).padStart(3, '0')}-${token}.jpg`

// The photos among the files of an extra's folder, in order.
export function photosIn(paths: readonly string[]): string[] {
  return paths.filter((path) => /\/photo-\d{3}-[^/]+\.jpg$/.test(path)).sort()
}

// The number the next photo gets: one more than the highest there is.
export function nextPhotoNumber(paths: readonly string[]): number {
  let highest = 0
  for (const path of photosIn(paths)) highest = Math.max(highest, Number(/\/photo-(\d{3})-/.exec(path)?.[1] ?? 0))
  return highest + 1
}

// What is wrong with an audio file before it is opened, in words, or null.
export function extraAudioProblem(file: { name: string; type: string; size: number }, kind: 'mp3' | 'm4a' | null): string | null {
  if (!kind) return 'The audio has to be an MP3 or M4A file (what a phone voice recorder saves). Pick another file.'
  if (file.size === 0) return 'This file is empty.'
  if (file.size > EXTRA_AUDIO_MAX_BYTES) {
    const megabytes = (Math.ceil((file.size / (1024 * 1024)) * 10) / 10).toFixed(1)
    return `This file is ${megabytes} MB. The audio of an extra can be 20 MB at most: export it smaller and pick it again.`
  }
  return null
}

// The size a picture is saved at: its longer side at most EXTRA_IMAGE_SIDE,
// never made bigger than it is.
export function photoSize(width: number, height: number): { width: number; height: number } {
  const scale = Math.min(1, EXTRA_IMAGE_SIDE / Math.max(width, height, 1))
  return { width: Math.max(Math.round(width * scale), 1), height: Math.max(Math.round(height * scale), 1) }
}
