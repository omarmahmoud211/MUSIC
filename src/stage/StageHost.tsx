import { useEffect, useState } from 'react'
import { useStore } from 'zustand'
import { useAuth } from '../auth/AuthContext.ts'
import { setListener } from '../friends/listening.ts'
import BadgeReveal from '../badges/BadgeReveal.tsx'
import { badgeWatch } from '../badges/watch.ts'
import UnlockReveal from '../extras/UnlockReveal.tsx'
import { unlocks } from '../extras/unlocks.ts'
import { awardKey } from '../lib/badgeInfo.ts'
import { loadBadges } from '../lib/badges.ts'
import { loadReleaseView } from '../lib/library.ts'
import { loadShelf } from '../lib/shelf.ts'
import { newlyCompleted, rollsCredits } from '../lib/tourInfo.ts'
import { locks } from '../player/app.ts'
import StubReveal from '../stubs/StubReveal.tsx'
import EndCredits from '../tour/EndCredits.tsx'
import { overlays } from '../tour/useOverlay.ts'
import { stage } from './app.ts'

// Plays what a listen has earned, on whichever screen the listener is: the
// end credits of a release the moment it is completed for the first time,
// then its ticket stub, then the badges it earned, then what the listen
// unlocked. One at a time (see stage.ts), never over the release tour, and
// not while the app is in a pocket.
//
// The server says when a release is completed (see locks.ts), which badges
// somebody has (see badgeWatch.ts) and what has opened (see unlockStore.ts);
// this watches for that news.
export default function StageHost() {
  const { state } = useAuth()
  // Nothing is ever locked for the admin and he completes nothing: the
  // numbers are the friends'.
  const friend = state.status === 'signed-in' && state.profile.role !== 'admin' ? state.profile : null
  const person = friend?.id ?? null
  // Everybody, the artist too, says what they are playing (see listening.ts).
  const member = state.status === 'signed-in' ? state.profile.id : null
  useEffect(() => {
    setListener(member)
    return () => setListener(null)
  }, [member])
  const current = useStore(stage.store, (all) => all.current)
  const up = useStore(overlays, (count) => count)
  const [hidden, setHidden] = useState(() => document.hidden)

  useEffect(() => {
    const look = () => setHidden(document.hidden)
    document.addEventListener('visibilitychange', look)
    return () => document.removeEventListener('visibilitychange', look)
  }, [])

  // Anything else that fills the screen (the release tour) goes first.
  const others = up - (current ? 1 : 0)
  useEffect(() => {
    stage.setOpen(!hidden && others <= 0)
  }, [hidden, others])

  // What has opened.
  useEffect(() => {
    unlocks.setPerson(person)
    const offer = () => {
      const { reveal } = unlocks.store.getState()
      if (reveal) stage.offer({ kind: 'unlock', key: `unlock:${reveal.extras.map((extra) => extra.id).join(',')}`, reveal })
    }
    offer()
    return unlocks.store.subscribe(offer)
  }, [person])

  // Badges that were just earned, or given by hand.
  useEffect(() => {
    badgeWatch.setPerson(person)
    let over = false
    const offer = () => {
      const { fresh } = badgeWatch.store.getState()
      if (!fresh) return
      // Held while the badges themselves are fetched, so that what the same
      // listen unlocked does not come up first.
      const letGo = stage.hold()
      loadBadges()
        .then(
          (badges) => {
            if (!over) stage.offer({ kind: 'badge', key: `badge:${fresh.map(awardKey).join(',')}`, awards: fresh, badges })
          },
          // Not now: they are announced at the next look.
          () => badgeWatch.drop(),
        )
        .finally(letGo)
    }
    const unsubscribe = badgeWatch.store.subscribe(offer)
    void badgeWatch.refresh()
    return () => {
      over = true
      unsubscribe()
    }
  }, [person])

  // A release that was just completed.
  useEffect(() => {
    let over = false
    const before = new Map<string, string | null>()
    newlyCompleted(before, locks.store.getState())

    const prepare = async (releaseId: string) => {
      // Held until all of it is known, so that what the same listen unlocked
      // does not come up first.
      const letGo = stage.hold()
      try {
        const [view, stubs] = await Promise.all([loadReleaseView(releaseId, false).catch(() => null), person ? loadShelf(person, false).catch(() => []) : [], badgeWatch.refresh()])
        if (over) return
        if (view) {
          const songLines = view.songCredits.reduce((sum, song) => sum + song.credits.length, 0)
          if (rollsCredits(view.release.type, view.credits.length, songLines)) stage.offer({ kind: 'credits', key: `credits:${releaseId}`, view })
        }
        const stub = stubs.find((one) => one.releaseId === releaseId)
        if (stub) stage.offer({ kind: 'stub', key: `stub:${releaseId}`, stub })
      } finally {
        letGo()
      }
    }
    const unsubscribe = locks.store.subscribe((all) => {
      for (const releaseId of newlyCompleted(before, all)) void prepare(releaseId)
    })
    return () => {
      over = true
      unsubscribe()
    }
  }, [person])

  // From the moment a reveal or a pop is on screen this device remembers it.
  const showing = current?.kind
  useEffect(() => {
    if (showing === 'unlock') unlocks.shown()
    if (showing === 'badge') badgeWatch.shown()
  }, [showing, current])

  if (!current) return null
  if (current.kind === 'credits') {
    return <EndCredits key={current.key} release={current.view.release} credits={current.view.credits} songCredits={current.view.songCredits} onClose={() => stage.done()} />
  }
  if (current.kind === 'stub') return <StubReveal key={current.key} stub={current.stub} name={friend?.display_name ?? ''} onClose={() => stage.done()} />
  if (current.kind === 'badge') {
    return (
      <BadgeReveal
        key={current.key}
        awards={current.awards}
        badges={current.badges}
        onClose={() => {
          stage.done()
          badgeWatch.close()
        }}
      />
    )
  }
  return (
    <UnlockReveal
      key={current.key}
      reveal={current.reveal}
      onClose={() => {
        stage.done()
        unlocks.closeReveal()
      }}
    />
  )
}
