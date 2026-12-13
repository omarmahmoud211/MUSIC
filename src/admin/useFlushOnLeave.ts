import { useEffect } from 'react'

// Sends whatever a saver still holds the moment its screen is left, or the app
// goes to the background, so that the last thing typed is never lost.
export function useFlushOnLeave(saver: { flush(): Promise<void> }): void {
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === 'hidden') void saver.flush()
    }
    const onLeave = () => void saver.flush()
    document.addEventListener('visibilitychange', onHide)
    window.addEventListener('pagehide', onLeave)
    return () => {
      document.removeEventListener('visibilitychange', onHide)
      window.removeEventListener('pagehide', onLeave)
      void saver.flush()
    }
  }, [saver])
}
