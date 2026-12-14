// The small rules for the activity feed, kept apart from the server so that
// they can be checked by themselves. The feed says what happened among the
// friends. It never says anything about plays, skips or counts.

export type FeedType = 'release_dropped' | 'release_completed' | 'badge_earned' | 'release_ranked' | 'goal_reached'

export interface FeedRow {
  id: string
  type: FeedType
  userId: string | null
  releaseId: string | null
  data: Record<string, unknown>
  at: string
}

// What the feed needs to know of the world to put a row into words.
export interface FeedWorld {
  // The display name of a person, or null.
  nameOf(userId: string): string | null
  // The title of a release the reader has, or null.
  titleOf(releaseId: string): string | null
  // The name and emoji of a badge, or null.
  badgeOf(badgeId: string): { name: string; icon: string } | null
  me: string | null
}

export interface FeedLine {
  id: string
  // A small picture at the start of the line.
  icon: string
  text: string
  // Where a tap goes, if anywhere.
  to: string | null
  at: string
}

const text = (value: unknown): string => (typeof value === 'string' ? value : '')

// One row in words, or null when the reader lacks what it is about.
export function feedLine(row: FeedRow, world: FeedWorld): FeedLine | null {
  const title = row.releaseId ? world.titleOf(row.releaseId) : null
  const who = row.userId ? (row.userId === world.me ? 'You' : world.nameOf(row.userId)) : null
  const line = (icon: string, words: string, to: string | null): FeedLine => ({ id: `${row.type}:${row.id}`, icon, text: words, to, at: row.at })
  const profile = row.userId === world.me ? '/profile' : null

  if (row.type === 'release_dropped') return title ? line('💿', `“${title}” dropped`, `/release/${row.releaseId}`) : null
  if (row.type === 'release_completed') return who && title ? line('🎟️', `${who} finished “${title}”`, `/release/${row.releaseId}`) : null
  if (row.type === 'release_ranked') return who && title ? line('📊', `${who} ranked “${title}”`, `/release/${row.releaseId}`) : null
  if (row.type === 'badge_earned') {
    const badge = world.badgeOf(text(row.data.badge_id))
    if (!who || !badge) return null
    return line(badge.icon, `${who} earned ${badge.name}${title ? ` on “${title}”` : ''}`, profile)
  }
  if (row.type === 'goal_reached') {
    const opened = text(row.data.title)
    return line('🔓', opened ? `The crew reached a goal: “${opened}” is open` : 'The crew reached a goal', row.releaseId && title ? `/release/${row.releaseId}` : null)
  }
  return null
}

export function feedLines(rows: readonly FeedRow[], world: FeedWorld): FeedLine[] {
  return rows.flatMap((row) => feedLine(row, world) ?? [])
}

// How long ago, in a few letters: "now", "5 min", "3 h", "2 d", then the day.
export function ago(at: string, now: number, day: (iso: string) => string): string {
  const minutes = Math.floor((now - Date.parse(at)) / 60000)
  if (minutes < 1) return 'now'
  if (minutes < 60) return `${minutes} min`
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)} h`
  if (minutes < 7 * 24 * 60) return `${Math.floor(minutes / (24 * 60))} d`
  return day(at)
}

// --- Listening now ---------------------------------------------------------------

// What one person says they are playing. Only ids travel.
export interface Listening {
  userId: string
  releaseId: string
  songId: string
}

// Who is listening, from what everybody on the channel says: one line per
// person (a person with two devices counts once), without the reader.
export function listeners(state: Readonly<Record<string, readonly unknown[]>>, me: string | null): Listening[] {
  const found = new Map<string, Listening>()
  for (const said of Object.values(state).flat()) {
    const one = said as Partial<Listening> | null
    if (!one || typeof one.userId !== 'string' || typeof one.releaseId !== 'string' || typeof one.songId !== 'string') continue
    if (one.userId === me || found.has(one.userId)) continue
    found.set(one.userId, { userId: one.userId, releaseId: one.releaseId, songId: one.songId })
  }
  return [...found.values()].sort((one, other) => one.userId.localeCompare(other.userId))
}
