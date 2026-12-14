import { kindLabel, lockedLine, type ExtraKind, type ExtraRule } from './extraInfo.ts'
import { isSetting, type VisualizerStyle } from './visualizer.ts'

// Extras as a friend gets them, and what the listener screens make of the
// list. The database decides what is in it (see release_extras): an open
// extra comes whole, a locked one that may be shown comes with its title and
// how far along the friend is, a secret one does not come at all. Nothing
// here talks to the server, so it can be checked by itself.

export interface FriendExtra {
  id: string
  // It belongs to the release, or to one of its songs. A hidden track that is
  // still locked does not say which song it is.
  releaseId: string | null
  songId: string | null
  kind: ExtraKind
  title: string
  position: number
  unlocked: boolean
  // The words of a note or the name of a visualizer style; only when open.
  body: string | null
  // Its file, or the folder of its photos; only when open.
  mediaPath: string | null
  ruleType: ExtraRule
  ruleSongId: string | null
  ruleReleaseId: string | null
  // When a dated extra opens.
  unlockAt: string | null
  // How far along its rule is, when the rule counts something.
  have: number | null
  need: number | null
}

// The name a row carries: its title, or what kind of thing it is.
export function extraName(extra: Pick<FriendExtra, 'title' | 'kind'>): string {
  return extra.title.trim() || kindLabel(extra.kind)
}

// The kinds a person opens to read, hear or look at.
const TO_OPEN: readonly ExtraKind[] = ['note', 'audio', 'images']
export const opensInSheet = (kind: ExtraKind): boolean => TO_OPEN.includes(kind)

export interface ExtraGroups {
  // Of the release itself, in order.
  release: FriendExtra[]
  // Of each song, in order: what its "behind the song" page shows.
  songs: Record<string, FriendExtra[]>
  // Hidden tracks that are still locked, and may be shown so.
  hidden: FriendExtra[]
  // The songs that were hidden tracks and are open for this person.
  found: string[]
}

export function groupExtras(extras: readonly FriendExtra[]): ExtraGroups {
  const groups: ExtraGroups = { release: [], songs: {}, hidden: [], found: [] }
  for (const extra of extras) {
    if (extra.kind === 'hidden_track') {
      if (!extra.unlocked) groups.hidden.push(extra)
      else if (extra.songId) groups.found.push(extra.songId)
    } else if (extra.songId) (groups.songs[extra.songId] ??= []).push(extra)
    else groups.release.push(extra)
  }
  return groups
}

// How many of a song's extras are open, and how many there are to see.
export function behindCount(extras: readonly FriendExtra[] | undefined): { open: number; all: number } {
  const all = extras?.length ?? 0
  return { open: extras?.filter((extra) => extra.unlocked).length ?? 0, all }
}

// --- The group goal bar ---------------------------------------------------------

export interface Goal {
  key: string
  have: number
  need: number
  // The song whose listens count, or null for the whole release.
  songId: string | null
  done: boolean
  // What reaching it opens, by name.
  opens: string[]
}

// One bar per goal. Extras that wait for the same number of listens of the
// same thing share one. Goals still under way come first, the nearest first.
export function goalsOf(extras: readonly FriendExtra[]): Goal[] {
  const goals = new Map<string, Goal>()
  for (const extra of extras) {
    if (extra.ruleType !== 'group_goal' || extra.have === null || extra.need === null || extra.need <= 0) continue
    const key = `${extra.ruleSongId ?? 'release'}:${extra.need}`
    const goal = goals.get(key) ?? { key, have: Math.min(extra.have, extra.need), need: extra.need, songId: extra.ruleSongId, done: extra.have >= extra.need, opens: [] }
    goal.opens.push(extraName(extra))
    goals.set(key, goal)
  }
  return [...goals.values()].sort((a, b) => Number(a.done) - Number(b.done) || (a.need - a.have) / a.need - (b.need - b.have) / b.need || a.need - b.need)
}

// "Crew listens 18 / 25"
export const goalLine = (goal: Pick<Goal, 'have' | 'need'>): string => `Crew listens ${goal.have} / ${goal.need}`

// "First demo", "First demo and In the studio", "First demo, In the studio and 2 more"
export function namesLine(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? ''
  if (names.length === 2) return `${names[0]} and ${names[1]}`
  return `${names[0]}, ${names[1]} and ${names.length - 2} more`
}

// --- A locked row ---------------------------------------------------------------

// The line under a locked extra: how far along its rule is, and of which song.
// `when` puts a moment into words.
export function lockedDetail(extra: FriendExtra, nameOf: (songId: string) => string | null, when: (iso: string) => string): string {
  const line = lockedLine(extra, when)
  const name = extra.ruleSongId ? nameOf(extra.ruleSongId) : null
  if (!name || line === 'Locked') return line
  return extra.ruleType === 'song_listens' || extra.ruleType === 'group_goal' ? `${line} of “${name}”` : line
}

// --- What an open extra changes on Now Playing ----------------------------------

export interface Looks {
  loopVideo?: string
  visualizer?: VisualizerStyle
}

// The loop video and the visualizer style each song plays with once its
// extras of those kinds are open. Of several open ones, the last in order wins.
export function looksOf(extras: readonly FriendExtra[]): Record<string, Looks> {
  const looks: Record<string, Looks> = {}
  for (const extra of extras) {
    if (!extra.unlocked || !extra.songId) continue
    if (extra.kind === 'video' && extra.mediaPath) (looks[extra.songId] ??= {}).loopVideo = extra.mediaPath
    if (extra.kind === 'visualizer' && isSetting(extra.body) && extra.body !== 'auto') (looks[extra.songId] ??= {}).visualizer = extra.body
  }
  return looks
}

// --- The unlock reveal ----------------------------------------------------------

// The extras that opened since this person last looked: open now, not of the
// kind that was never locked, and not yet shown to them as open.
export function newlyOpen(extras: readonly FriendExtra[], seen: ReadonlySet<string>): FriendExtra[] {
  return extras.filter((extra) => extra.unlocked && extra.ruleType !== 'always' && !seen.has(extra.id))
}

// What the reveal says an opened extra is.
export function revealKind(kind: ExtraKind): string {
  switch (kind) {
    case 'note':
      return 'A note'
    case 'audio':
      return 'Something to hear'
    case 'images':
      return 'Photos'
    case 'video':
      return 'A new loop video'
    case 'visualizer':
      return 'A new visualizer style'
    case 'hidden_track':
      return 'A hidden track'
  }
}

// "Unlocked", "2 unlocked"
export const revealTitle = (count: number): string => (count === 1 ? 'Unlocked' : `${count} unlocked`)
