import { useEffect, type RefObject } from 'react'

// What every full-screen overlay needs: the page under it does not scroll,
// the keyboard stays inside it, and when it goes the focus returns to where
// it was.
export function useOverlay(root: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const element = root.current
    if (!element) return
    const page = document.documentElement
    const scroll = page.style.overflow
    page.style.overflow = 'hidden'
    const cameFrom = document.activeElement instanceof HTMLElement ? document.activeElement : null
    element.focus({ preventScroll: true })

    // Tab goes round inside the overlay.
    const key = (event: KeyboardEvent) => {
      if (event.key !== 'Tab') return
      const stops = [...element.querySelectorAll<HTMLElement>('button:not([disabled]), a[href], video[controls]')]
      if (stops.length === 0) {
        event.preventDefault()
        return
      }
      const first = stops[0]
      const last = stops[stops.length - 1]
      const at = document.activeElement
      if (!element.contains(at) || at === element) {
        event.preventDefault()
        ;(event.shiftKey ? last : first).focus()
      } else if (event.shiftKey && at === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && at === last) {
        event.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('keydown', key)
      page.style.overflow = scroll
      if (cameFrom?.isConnected) cameFrom.focus({ preventScroll: true })
    }
  }, [root])
}
