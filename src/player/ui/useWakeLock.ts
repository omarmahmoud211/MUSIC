import { useEffect } from 'react'

// Keeps the screen from dimming and locking while `on`, where the browser
// can do that. The browser lets go by itself when the tab is hidden, so it is
// asked again each time the tab comes back.
export function useWakeLock(on: boolean): void {
  useEffect(() => {
    if (!on || !('wakeLock' in navigator)) return
    let lock: WakeLockSentinel | null = null
    let over = false
    const ask = () => {
      if (document.visibilityState !== 'visible') return
      navigator.wakeLock.request('screen').then(
        (granted) => {
          if (over) void granted.release().catch(() => undefined)
          else lock = granted
        },
        () => {
          // A laptop saving its battery says no. The screen dims as usual then.
        },
      )
    }
    ask()
    document.addEventListener('visibilitychange', ask)
    return () => {
      over = true
      document.removeEventListener('visibilitychange', ask)
      void lock?.release().catch(() => undefined)
    }
  }, [on])
}
