import { useEffect, useRef } from 'react'

// Calls `draw` before every repaint of the screen (about sixty times a second)
// while `running`, and once whenever anything in `again` changes. This is how
// the time bars move smoothly: they write straight to the page, and React
// draws nothing again.
export function useFrames(draw: () => void, running: boolean, again: readonly unknown[] = []): void {
  const latest = useRef(draw)
  useEffect(() => {
    latest.current = draw
  })

  useEffect(() => {
    latest.current()
    if (!running) return
    let frame = requestAnimationFrame(function next() {
      latest.current()
      frame = requestAnimationFrame(next)
    })
    return () => cancelAnimationFrame(frame)
    // The list is the caller's to give.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running, ...again])
}
