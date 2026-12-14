// The admin panel shows every time in Cairo time, whatever the device is set to.
const CAIRO = 'Africa/Cairo'

const dateTimeFormat = new Intl.DateTimeFormat('en-GB', {
  timeZone: CAIRO,
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
})

const dateFormat = new Intl.DateTimeFormat('en-GB', {
  timeZone: CAIRO,
  day: 'numeric',
  month: 'short',
  year: 'numeric',
})

// "Sun 20 Dec, 22:35"
export function cairoDateTime(iso: string): string {
  return dateTimeFormat.format(new Date(iso))
}

// "13 Dec 2026"
export function cairoDate(iso: string): string {
  return dateFormat.format(new Date(iso))
}

// How long from now until a time: "6 days", "5 hours", "12 minutes".
// Returns null when the time has passed.
export function timeLeft(iso: string, now: number = Date.now()): string | null {
  const ms = new Date(iso).getTime() - now
  if (ms <= 0) return null
  const minutes = Math.ceil(ms / 60_000)
  if (minutes < 60) return minutes === 1 ? '1 minute' : `${minutes} minutes`
  const hours = Math.round(minutes / 60)
  if (hours < 48) return hours === 1 ? '1 hour' : `${hours} hours`
  return `${Math.round(hours / 24)} days`
}

const ownDateFormat = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })

// For friends: a day as it is where they are. "14 Dec 2026"
export function ownDate(iso: string): string {
  return ownDateFormat.format(new Date(iso))
}

const ownDateTimeFormat = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', hour12: false })

// For friends: a day and time as it is where they are. "Sunday 20 December at 21:00"
export function ownDateTime(iso: string): string {
  return ownDateTimeFormat.format(new Date(iso))
}
