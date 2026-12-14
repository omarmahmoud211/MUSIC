import { useStore } from 'zustand'
import { createStore } from 'zustand/vanilla'
import { countVisit, installWay, readVisits, shouldRemind, type InstallWay, type Visits } from './installRules.ts'

// What this device and this browser can do about installing the app, kept in
// one place for the install guide, the reminder and the account menu.

// Chrome and Edge hand the app this event when it can be installed. It is not
// in TypeScript's list of browser events.
interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

interface InstallState {
  way: InstallWay
  // The small reminder is on show.
  reminding: boolean
}

const STORAGE_KEY = 'music.install'

let offer: InstallPromptEvent | null = null
// Installed a moment ago, from this page: the browser tab itself does not change.
let justInstalled = false

function standalone(): boolean {
  if (typeof window === 'undefined') return false
  const apple = (navigator as Navigator & { standalone?: boolean }).standalone === true
  return apple || window.matchMedia('(display-mode: standalone)').matches
}

function wayNow(): InstallWay {
  if (typeof window === 'undefined') return 'tab'
  return installWay({
    userAgent: navigator.userAgent,
    touchPoints: navigator.maxTouchPoints,
    standalone: justInstalled || standalone(),
    canPrompt: offer !== null,
  })
}

// A phone in private mode may refuse to save anything; the app goes on without.
function loadVisits(): Visits {
  try {
    return readVisits(localStorage.getItem(STORAGE_KEY))
  } catch {
    return readVisits(null)
  }
}

function saveVisits(visits: Visits) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(visits))
  } catch {
    // Nothing to do.
  }
}

export const installStore = createStore<InstallState>(() => ({ way: 'tab', reminding: false }))

const refresh = () => installStore.setState({ way: wayNow() })

// Called once when the app starts, before anything is drawn, so the
// browser's offer to install is not missed.
export function startInstall() {
  if (typeof window === 'undefined') return
  window.addEventListener('beforeinstallprompt', (event) => {
    // The browser's own little banner stays away; the guide's button asks instead.
    event.preventDefault()
    offer = event as InstallPromptEvent
    refresh()
  })
  window.addEventListener('appinstalled', () => {
    offer = null
    justInstalled = true
    saveVisits({ ...loadVisits(), reminded: true })
    installStore.setState({ way: wayNow(), reminding: false })
  })
  window.matchMedia('(display-mode: standalone)').addEventListener('change', refresh)

  const visits = countVisit(loadVisits(), Date.now())
  const way = wayNow()
  const reminding = shouldRemind(visits, way)
  // Shown once: from now on this device has had its reminder.
  saveVisits(reminding ? { ...visits, reminded: true } : visits)
  installStore.setState({ way, reminding })
}

// Shows the browser's install prompt. Answers whether the person said yes.
export async function askInstall(): Promise<boolean> {
  const event = offer
  if (!event) return false
  // An offer can be used once.
  offer = null
  try {
    await event.prompt()
    const { outcome } = await event.userChoice
    if (outcome === 'accepted') justInstalled = true
    return outcome === 'accepted'
  } catch {
    return false
  } finally {
    refresh()
  }
}

export function dismissReminder() {
  installStore.setState({ reminding: false })
}

export function useInstall<T>(pick: (state: InstallState) => T): T {
  return useStore(installStore, pick)
}
