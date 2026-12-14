import { useEffect, useState } from 'react'
import { useStore } from 'zustand'
import { useAuth } from '../auth/AuthContext.ts'
import { overlays } from '../tour/useOverlay.ts'
import { unlocks } from './unlocks.ts'
import UnlockReveal from './UnlockReveal.tsx'
import type { Reveal } from './unlockStore.ts'

// Shows the unlock reveal on whichever screen the listener is, the moment
// the server says something has opened for them: after a full listen, or
// when a release page finds something open that was not before.
//
// It waits its turn: never over the release tour or the end credits, and not
// while the app is in a pocket.
export default function UnlockHost() {
  const { state } = useAuth()
  // Nothing is ever locked for the admin, so nothing is revealed to him.
  const person = state.status === 'signed-in' && state.profile.role !== 'admin' ? state.profile.id : null
  const waiting = useStore(unlocks.store, (all) => all.reveal)
  const busy = useStore(overlays, (count) => count > 0)
  const [hidden, setHidden] = useState(() => document.hidden)
  // The reveal that is on screen. Once on, it stays until it is closed.
  const [showing, setShowing] = useState<Reveal | null>(null)

  useEffect(() => {
    unlocks.setPerson(person)
  }, [person])
  useEffect(() => {
    const look = () => setHidden(document.hidden)
    document.addEventListener('visibilitychange', look)
    return () => document.removeEventListener('visibilitychange', look)
  }, [])
  useEffect(() => {
    if (showing) unlocks.shown()
  }, [showing])

  // Closed, or replaced by the next one: the old one goes first, and the next
  // comes up once it has gone.
  if (showing && waiting !== showing) setShowing(null)
  else if (waiting && !showing && !busy && !hidden) setShowing(waiting)

  if (!showing) return null
  return <UnlockReveal reveal={showing} onClose={() => unlocks.closeReveal()} />
}
