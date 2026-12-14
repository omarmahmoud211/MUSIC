import { useEffect, useState } from 'react'
import { mediaLinks } from '../../lib/media.ts'
import { useReducedMotion } from './useReducedMotion.ts'

// A song's loop video, ready to show.
//   wanted  the screen should make room for the video (it is on its way or
//           playing). False when the song has none, when the device asks for
//           less motion, and when the video turned out not to play.
//   src     the address to play it from, once known.
//   fail    call it when the video cannot be played: the screen then falls
//           back to the visualizer and the cover.
export interface LoopVideo {
  wanted: boolean
  src: string | null
  fail: () => void
}

type Found = { path: string; src: string | null }

export function useLoopVideo(path: string | null | undefined): LoopVideo {
  const calm = useReducedMotion()
  const [found, setFound] = useState<Found | null>(null)
  const wants = Boolean(path) && !calm

  useEffect(() => {
    if (!path || !wants) return
    let cancelled = false
    mediaLinks([path]).then(
      (links) => {
        if (!cancelled) setFound({ path, src: links.get(path) ?? null })
      },
      () => {
        if (!cancelled) setFound({ path, src: null })
      },
    )
    return () => {
      cancelled = true
    }
  }, [path, wants])

  const mine = found && found.path === path ? found : null
  return {
    // Still asking counts as wanted, so the screen does not jump twice.
    wanted: wants && (mine === null || mine.src !== null),
    src: wants ? (mine?.src ?? null) : null,
    fail: () => {
      if (path) setFound({ path, src: null })
    },
  }
}
