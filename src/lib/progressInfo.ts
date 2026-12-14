// How far someone is with a release, and what the shuffle lock says about
// it. The server works it out (see the release_progress function); this file
// tidies its answer and turns it into the words on the shuffle button.
//
// This file needs no server and no browser, so the checks can run it.

export interface ReleaseProgress {
  // The tracks of the release that are out.
  tracks: number
  // How many of them count toward opening shuffle.
  heard: number
  // Whether this release locks shuffle at all.
  lockOn: boolean
  // Whether shuffle is locked for this person right now.
  locked: boolean
  // Whether the release wants its tracks heard in order.
  strict: boolean
  // When this person completed the release, and as which listener.
  completedAt: string | null
  listenerNumber: number | null
}

const count = (value: unknown): number => {
  const number = Number(value)
  return Number.isFinite(number) && number > 0 ? Math.floor(number) : 0
}

// The server's answer as the app uses it, or null when there is none.
export function progressOf(rows: unknown): ReleaseProgress | null {
  const row = (Array.isArray(rows) ? rows[0] : rows) as Record<string, unknown> | null | undefined
  if (!row || typeof row !== 'object') return null
  const tracks = count(row.tracks)
  const number = count(row.listener_number)
  return {
    tracks,
    heard: Math.min(count(row.heard), tracks),
    lockOn: row.lock_on === true,
    locked: row.shuffle_locked === true,
    strict: row.strict === true,
    completedAt: typeof row.completed_at === 'string' ? row.completed_at : null,
    listenerNumber: number > 0 ? number : null,
  }
}

// "4 of 7 heard": what the locked shuffle button shows.
export function lockLabel(progress: Pick<ReleaseProgress, 'tracks' | 'heard' | 'strict'>): string {
  return `${progress.heard} of ${progress.tracks} heard${progress.strict ? ' in order' : ''}`
}

// What opens shuffle, in a sentence.
export function lockHint(progress: Pick<ReleaseProgress, 'tracks' | 'heard' | 'strict'>): string {
  const left = Math.max(progress.tracks - progress.heard, 0)
  const togo = left === 1 ? '1 track to go' : `${left} tracks to go`
  return progress.strict
    ? `Shuffle opens once you have heard every track in full, one after the other in order: ${togo}.`
    : `Shuffle opens once you have heard every track in full: ${togo}.`
}

// How much of the way is done, from 0 to 1.
export function lockShare(progress: Pick<ReleaseProgress, 'tracks' | 'heard'>): number {
  return progress.tracks > 0 ? Math.min(Math.max(progress.heard / progress.tracks, 0), 1) : 0
}

// --- The admin's choice for one release --------------------------------------------

// Where a release's lock comes from: the Rules screen, or its own choice.
export type LockChoice = 'rules' | 'on' | 'off'

export function lockChoiceOf(shuffleLock: boolean | null): LockChoice {
  return shuffleLock === null ? 'rules' : shuffleLock ? 'on' : 'off'
}

export function shuffleLockOf(choice: LockChoice): boolean | null {
  return choice === 'rules' ? null : choice === 'on'
}

// Whether a release locks shuffle, given its own choice and the Rules screen.
// A single never does: it has nothing to shuffle.
export function locksShuffle(type: string, shuffleLock: boolean | null, rulesDefault: boolean): boolean {
  return type !== 'single' && (shuffleLock ?? rulesDefault)
}
