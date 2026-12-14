// Adding up listens for the Stats screens. The database hands over one row
// per release, song and friend (see the listen_stats function); everything
// the screens show is worked out from those rows here.
//
// This file needs no server, so the checks can run it.

export interface ListenRow {
  releaseId: string
  songId: string
  userId: string
  // Passes through the song that began to sound.
  starts: number
  plays: number
  // Full listens that count (the daily limit applies).
  fulls: number
  // Passes heard in full, counted or not.
  through: number
  // Passes that ended because the friend moved on to another song.
  skips: number
  heardMs: number
  firstAt: string
  lastAt: string
}

export interface Totals {
  starts: number
  plays: number
  fulls: number
  through: number
  skips: number
  heardMs: number
  // Friends with at least one play.
  listeners: number
  // The last time anyone listened, or null when nobody has.
  lastAt: string | null
}

export function totalsOf(rows: readonly ListenRow[]): Totals {
  const totals: Totals = { starts: 0, plays: 0, fulls: 0, through: 0, skips: 0, heardMs: 0, listeners: 0, lastAt: null }
  const listeners = new Set<string>()
  for (const row of rows) {
    totals.starts += row.starts
    totals.plays += row.plays
    totals.fulls += row.fulls
    totals.through += row.through
    totals.skips += row.skips
    totals.heardMs += row.heardMs
    if (row.plays > 0) listeners.add(row.userId)
    if (row.starts > 0 && (totals.lastAt === null || row.lastAt > totals.lastAt)) totals.lastAt = row.lastAt
  }
  totals.listeners = listeners.size
  return totals
}

// Of the times the song was started, how often it was heard in full: a whole
// number of percent, or null when it was never started.
export function finishRate(totals: Pick<Totals, 'starts' | 'through'>): number | null {
  if (totals.starts <= 0) return null
  return Math.round((Math.min(totals.through, totals.starts) / totals.starts) * 100)
}

export const rateText = (totals: Pick<Totals, 'starts' | 'through'>): string => {
  const rate = finishRate(totals)
  return rate === null ? '–' : `${rate}%`
}

// The rows sorted into piles by one of their ids.
export function pilesBy(rows: readonly ListenRow[], key: 'releaseId' | 'songId' | 'userId'): Map<string, ListenRow[]> {
  const piles = new Map<string, ListenRow[]>()
  for (const row of rows) {
    const pile = piles.get(row[key])
    if (pile) pile.push(row)
    else piles.set(row[key], [row])
  }
  return piles
}

// Listening time in words: "45 sec", "12 min", "1 h 5 min".
export function listenedFor(ms: number): string {
  const seconds = Math.floor(Math.max(ms, 0) / 1000)
  if (seconds < 60) return `${seconds} sec`
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes} min`
  const rest = minutes % 60
  return rest === 0 ? `${Math.floor(minutes / 60)} h` : `${Math.floor(minutes / 60)} h ${rest} min`
}

// What one friend did with a release or a song.
export interface PersonLine extends Totals {
  userId: string
  // How many different songs they played, and how many they heard in full.
  songsPlayed: number
  songsFull: number
}

// One line per person, for everyone in `people` (their ids), the keenest
// first: most songs heard in full, then most full listens, then most plays.
// People with the same numbers keep the order they came in. Someone who has
// not listened gets a line of zeros.
export function peopleOf(rows: readonly ListenRow[], people: readonly string[]): PersonLine[] {
  const piles = pilesBy(rows, 'userId')
  const ids = [...new Set([...people, ...piles.keys()])]
  const lines = ids.map((userId): PersonLine => {
    const own = piles.get(userId) ?? []
    return {
      ...totalsOf(own),
      userId,
      songsPlayed: new Set(own.filter((row) => row.plays > 0).map((row) => row.songId)).size,
      songsFull: new Set(own.filter((row) => row.fulls > 0).map((row) => row.songId)).size,
    }
  })
  const place = new Map(ids.map((id, index) => [id, index]))
  return lines.sort(
    (a, b) => b.songsFull - a.songsFull || b.fulls - a.fulls || b.plays - a.plays || b.starts - a.starts || (place.get(a.userId) ?? 0) - (place.get(b.userId) ?? 0),
  )
}

// How long a bar is, as a share of the longest one on the screen: 0 to 100.
// Anything above zero stays wide enough to see.
export function barShare(value: number, longest: number): number {
  if (value <= 0 || longest <= 0) return 0
  return Math.max(Math.min((value / longest) * 100, 100), 2)
}

// How long ago something was, in words, or null when it is more than 30 days
// back (the caller then shows the date).
export function timeAgo(iso: string, now: number): string | null {
  const minutes = Math.floor((now - new Date(iso).getTime()) / 60_000)
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return hours === 1 ? '1 hour ago' : `${hours} hours ago`
  const days = Math.floor(hours / 24)
  if (days <= 30) return days === 1 ? 'yesterday' : `${days} days ago`
  return null
}
