import type { ReleaseType } from './releaseInfo.ts'
import type { Theme } from './theme.ts'

// The small rules for ticket stubs, kept apart from the server so that they
// can be checked by themselves. A friend who completes a release gets its
// stub: a card with the cover, the title, their name, which listener they
// were ("#2 of 6") and the day.

// A stub as the server hands it out (see the stub_shelf function).
export interface StubRow {
  releaseId: string
  completedAt: string
  // 1 for the first friend who completed the release.
  listenerNumber: number
  // How many friends the release is out for.
  listeners: number
}

// What a stub shows of its release.
export interface StubRelease {
  id: string
  title: string
  type: ReleaseType
  coverPath: string | null
  theme: Theme
}

export interface Stub extends StubRow {
  title: string
  type: ReleaseType
  coverPath: string | null
  theme: Theme
}

const text = (value: unknown): string | null => (typeof value === 'string' && value !== '' ? value : null)
const whole = (value: unknown): number | null => (typeof value === 'number' && Number.isInteger(value) && value >= 1 ? value : null)

// The server's answer as stubs. Rows that make no sense are left out.
export function stubRows(data: unknown): StubRow[] {
  if (!Array.isArray(data)) return []
  const rows: StubRow[] = []
  for (const entry of data) {
    if (typeof entry !== 'object' || entry === null) continue
    const row = entry as Record<string, unknown>
    const releaseId = text(row.release_id)
    const completedAt = text(row.completed_at)
    const listenerNumber = whole(row.listener_number)
    if (!releaseId || !completedAt || Number.isNaN(Date.parse(completedAt)) || listenerNumber === null) continue
    // Never fewer listeners than the number on the stub.
    rows.push({ releaseId, completedAt, listenerNumber, listeners: Math.max(whole(row.listeners) ?? 1, listenerNumber) })
  }
  return rows
}

// The stubs of a shelf, the newest first. A stub whose release the viewer
// does not have is left out (the server leaves those out too).
export function stubsOf(rows: readonly StubRow[], releases: readonly StubRelease[]): Stub[] {
  const byId = new Map(releases.map((release) => [release.id, release]))
  const stubs: Stub[] = []
  for (const row of rows) {
    const release = byId.get(row.releaseId)
    if (release) stubs.push({ ...row, title: release.title, type: release.type, coverPath: release.coverPath, theme: release.theme })
  }
  return stubs.sort((one, other) => Date.parse(other.completedAt) - Date.parse(one.completedAt) || one.title.localeCompare(other.title))
}

// "#2"
export const stubNumber = (stub: Pick<StubRow, 'listenerNumber'>): string => `#${stub.listenerNumber}`

// "of 6"
export const stubOutOf = (stub: Pick<StubRow, 'listeners'>): string => `of ${stub.listeners}`

// "Listener #2 of 6"
export const stubLine = (stub: Pick<StubRow, 'listenerNumber' | 'listeners'>): string => `Listener ${stubNumber(stub)} ${stubOutOf(stub)}`

// What the first to finish is told, and everybody else.
export function stubPraise(stub: Pick<StubRow, 'listenerNumber'>): string {
  return stub.listenerNumber === 1 ? 'You were the first to hear all of it.' : 'You heard all of it.'
}

// The heading of a shelf: "No stubs yet", "1 stub", "4 stubs".
export function shelfCount(count: number): string {
  if (count <= 0) return 'No stubs yet'
  return count === 1 ? '1 stub' : `${count} stubs`
}

// What an empty shelf says. `who`: whose shelf it is, as the viewer sees it.
export function emptyShelf(who: { mine: boolean; admin: boolean; name: string }): string {
  if (who.admin) return who.mine ? 'Ticket stubs are for your friends: each one gets a stub when they finish a release. You see them on their profiles.' : 'The artist does not collect stubs.'
  if (who.mine) return 'Hear every track of a release in full and its ticket stub prints here.'
  return `${who.name} has not finished a release yet.`
}
