import { useEffect, useState } from 'react'
import { loadReleaseView, type ReleaseView } from '../lib/library.ts'
import { newlyCompleted, rollsCredits } from '../lib/tourInfo.ts'
import { locks } from '../player/app.ts'
import EndCredits from './EndCredits.tsx'

// Rolls the end credits of an EP or album the moment the listener completes
// it for the first time, on whichever screen they are. The server says when
// a release is completed (see locks.ts); this watches for that news.

// Waits until the app is on screen: credits do not roll in a pocket.
const onScreen = (): Promise<void> =>
  new Promise((resolve) => {
    if (!document.hidden) {
      resolve()
      return
    }
    const look = () => {
      if (document.hidden) return
      document.removeEventListener('visibilitychange', look)
      resolve()
    }
    document.addEventListener('visibilitychange', look)
  })

export default function EndCreditsHost() {
  const [rolling, setRolling] = useState<ReleaseView | null>(null)

  useEffect(() => {
    let over = false
    const before = new Map<string, string | null>()
    newlyCompleted(before, locks.store.getState())

    const prepare = async (releaseId: string) => {
      const view = await loadReleaseView(releaseId, false).catch(() => null)
      if (over || !view) return
      const songLines = view.songCredits.reduce((sum, song) => sum + song.credits.length, 0)
      if (!rollsCredits(view.release.type, view.credits.length, songLines)) return
      await onScreen()
      if (!over) setRolling((now) => now ?? view)
    }
    const unsubscribe = locks.store.subscribe((state) => {
      for (const releaseId of newlyCompleted(before, state)) void prepare(releaseId)
    })
    return () => {
      over = true
      unsubscribe()
    }
  }, [])

  if (!rolling) return null
  return <EndCredits release={rolling.release} credits={rolling.credits} songCredits={rolling.songCredits} onClose={() => setRolling(null)} />
}
