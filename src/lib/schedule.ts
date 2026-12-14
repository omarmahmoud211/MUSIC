// Drop times: where a release stands, Cairo clock times for the admin panel,
// and the numbers of a countdown. Nothing here touches the screen or the
// server, so it can be checked on its own.

// Where a release stands, for the admin's screens. The database goes by the
// drop time, not by the word in `status`: a scheduled release whose time has
// come is out.
//
// A release marked live was published by hand, and the database gave it a
// drop time of that moment or earlier. It counts as out without looking at
// the clock: this device's clock may run a little behind the server's, and
// the release must not read "Scheduled" for those seconds.
export type ReleaseState = 'draft' | 'scheduled' | 'live'

interface Timed {
  status: 'draft' | 'scheduled' | 'live'
  release_at: string | null
}

export function releaseState(release: Timed, now: number): ReleaseState {
  if (release.status === 'draft') return 'draft'
  if (release.status === 'live') return 'live'
  return release.release_at !== null && new Date(release.release_at).getTime() <= now ? 'live' : 'scheduled'
}

// The time a draft is planned for: its drop time, when that is still ahead.
// (A drop time in the past on a draft is the day it first came out.)
export function plannedAt(release: Timed, now: number): string | null {
  return release.status === 'draft' && release.release_at !== null && new Date(release.release_at).getTime() > now ? release.release_at : null
}

export const TEASER_MAX = 280
// The database wants a drop time at least a minute ahead; the screens ask for
// a little more, so a slow connection does not turn a yes into a no.
export const SCHEDULE_AHEAD_MS = 2 * 60_000

// --- Cairo time ----------------------------------------------------------------
//
// The admin picks drop times on Cairo's clock, whatever the device is set to.
// Egypt moves its clock in summer, so the difference to world time is looked
// up for the day in question, never assumed.

const cairoClock = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Africa/Cairo',
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
})

// What Cairo's clock shows at a moment, as numbers.
function cairoWall(ms: number): { year: number; month: number; day: number; hour: number; minute: number; second: number } {
  const parts: Record<string, number> = {}
  for (const part of cairoClock.formatToParts(new Date(ms))) if (part.type !== 'literal') parts[part.type] = Number(part.value)
  return { year: parts.year, month: parts.month, day: parts.day, hour: parts.hour, minute: parts.minute, second: parts.second }
}

const two = (value: number) => String(value).padStart(2, '0')

// A moment as the date box and the time box want it: "2026-12-20", "21:00".
export function cairoFields(ms: number): { date: string; time: string } {
  const wall = cairoWall(ms)
  return { date: `${wall.year}-${two(wall.month)}-${two(wall.day)}`, time: `${two(wall.hour)}:${two(wall.minute)}` }
}

// The moment Cairo's clock shows this date and time. Null when they are not a
// real date and time.
export function cairoInstant(date: string, time: string): number | null {
  const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date)
  const clock = /^(\d{2}):(\d{2})$/.exec(time)
  if (!day || !clock) return null
  const [year, month, dayOfMonth, hour, minute] = [day[1], day[2], day[3], clock[1], clock[2]].map(Number)
  // The wanted clock reading, written as if Cairo were on world time.
  const wanted = Date.UTC(year, month - 1, dayOfMonth, hour, minute)
  const check = new Date(wanted)
  if (Number.isNaN(wanted) || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== dayOfMonth || hour > 23 || minute > 59) return null
  // Take Cairo's lead over world time away. Around a clock change the lead
  // depends on the answer, so it is looked up again for the answer.
  let guess = wanted
  for (let round = 0; round < 3; round++) {
    const wall = cairoWall(guess)
    const lead = Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute, wall.second) - Math.floor(guess / 1000) * 1000
    guess = wanted - lead
  }
  return guess
}

// --- Counting down ---------------------------------------------------------------

export interface Countdown {
  days: number
  hours: number
  minutes: number
  seconds: number
  // True once the time has come.
  over: boolean
}

// The numbers of a countdown with this much time left. Counted in whole
// seconds, rounded up, so it shows 0 exactly when the time has come.
export function countdown(msLeft: number): Countdown {
  const total = Math.max(0, Math.ceil(msLeft / 1000))
  return {
    days: Math.floor(total / 86_400),
    hours: Math.floor((total % 86_400) / 3600),
    minutes: Math.floor((total % 3600) / 60),
    seconds: total % 60,
    over: total === 0,
  }
}
