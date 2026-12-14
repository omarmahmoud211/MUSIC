import { useStore } from 'zustand'
import { createStore } from 'zustand/vanilla'
import { registerSW } from 'virtual:pwa-register'

// Keeps the installed copy of the app fresh.
//
// The app's own files (its "shell": pages, styles, fonts, icons) are kept on
// the device by a service worker, so MUSIC opens at once. Songs are never
// kept there. When a newer copy of the app has been fetched, it waits: an
// update never reloads the page by itself, because that would stop the music.
// A small note offers the update, and it is also taken the next time the app
// is opened from scratch.

const CHECK_EVERY_MS = 60 * 60_000

interface UpdateState {
  // A newer copy of the app is waiting.
  ready: boolean
}

export const updateStore = createStore<UpdateState>(() => ({ ready: false }))

let apply: ((reloadPage?: boolean) => Promise<void>) | null = null

// Called once when the app starts.
export function startAppUpdate() {
  apply = registerSW({
    onNeedRefresh() {
      updateStore.setState({ ready: true })
    },
    onRegisteredSW(_url, registration) {
      // An installed app can stay open for days: look for a newer copy every hour.
      if (!registration) return
      setInterval(() => {
        if (navigator.onLine) void registration.update().catch(() => undefined)
      }, CHECK_EVERY_MS)
    },
  })
}

// Switches to the newer copy. The page loads again.
export function applyUpdate() {
  updateStore.setState({ ready: false })
  void apply?.(true)
}

export function dismissUpdate() {
  updateStore.setState({ ready: false })
}

export function useUpdateReady(): boolean {
  return useStore(updateStore, (state) => state.ready)
}
