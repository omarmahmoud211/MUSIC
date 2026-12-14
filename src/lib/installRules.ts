// The rules of the install guide: how this device installs the app, and when
// the small reminder shows. Nothing here touches the screen or the browser,
// so it can be checked on its own.

// How the app gets onto this device.
//   installed     it runs as an installed app right now
//   button        the browser offers its own install prompt (Chrome and Edge, on Android and Windows)
//   iphone        Share, Add to Home Screen, Add
//   android-menu  the browser's menu has Install app / Add to Home screen
//   desktop-menu  Chrome or Edge on a computer, before the prompt is on offer
//   mac-safari    File, Add to Dock
//   tab           this browser cannot install apps; the app works in a tab
export type InstallWay = 'installed' | 'button' | 'iphone' | 'android-menu' | 'desktop-menu' | 'mac-safari' | 'tab'

export interface DeviceFacts {
  userAgent: string
  // How many fingers the screen can feel. An iPad says it is a Mac, but a Mac has no touch screen.
  touchPoints: number
  // The app runs in its own window, without the browser around it.
  standalone: boolean
  // The browser has offered its install prompt.
  canPrompt: boolean
}

export function installWay(facts: DeviceFacts): InstallWay {
  if (facts.standalone) return 'installed'
  if (facts.canPrompt) return 'button'
  const agent = facts.userAgent
  if (/iPhone|iPad|iPod/.test(agent) || (/Macintosh/.test(agent) && facts.touchPoints > 1)) return 'iphone'
  if (/Android/.test(agent)) return 'android-menu'
  // Chrome, Edge and their relatives all carry "Chrome/" in their name.
  if (/Chrome\/|Chromium\//.test(agent)) return 'desktop-menu'
  if (/Macintosh/.test(agent) && /Safari\//.test(agent)) return 'mac-safari'
  return 'tab'
}

// --- Visits, for the reminder ---------------------------------------------------------
//
// The reminder shows once, on the third visit. Opening the app again within
// half an hour is the same visit.

export interface Visits {
  count: number
  // When the last visit was counted, in milliseconds.
  last: number
  // The reminder has been shown.
  reminded: boolean
}

export const VISIT_GAP_MS = 30 * 60_000
export const REMIND_ON_VISIT = 3
export const NO_VISITS: Visits = { count: 0, last: 0, reminded: false }

// What was saved on this device. Anything unreadable counts as no visits yet.
export function readVisits(saved: string | null): Visits {
  if (!saved) return NO_VISITS
  try {
    const value: unknown = JSON.parse(saved)
    if (typeof value !== 'object' || value === null) return NO_VISITS
    const { count, last, reminded } = value as Record<string, unknown>
    if (typeof count !== 'number' || typeof last !== 'number' || !Number.isFinite(count) || !Number.isFinite(last)) return NO_VISITS
    return { count: Math.max(0, Math.floor(count)), last, reminded: reminded === true }
  } catch {
    return NO_VISITS
  }
}

// The app was opened at this moment.
export function countVisit(visits: Visits, now: number): Visits {
  // A clock that was set back must not freeze the count for ever.
  if (visits.count > 0 && now >= visits.last && now - visits.last < VISIT_GAP_MS) return visits
  return { ...visits, count: visits.count + 1, last: now }
}

// Whether the reminder shows now. Never where the app is already installed,
// and never where it cannot be.
export function shouldRemind(visits: Visits, way: InstallWay): boolean {
  return visits.count >= REMIND_ON_VISIT && !visits.reminded && way !== 'installed' && way !== 'tab'
}
