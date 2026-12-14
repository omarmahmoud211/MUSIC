import { createStore, type StoreApi } from 'zustand/vanilla'
import { awardKey, newAwards, type Award } from '../lib/badgeInfo.ts'

// Watches for badges the listener has just been given, so that each can pop
// once. The server hands out badges (see the badges migration); this asks
// for the listener's own, and remembers on this device which ones were
// already shown. Nothing here touches the server or the device by itself, so
// the checks can run it with stand-ins.

export interface BadgeWatchState {
  // The badges that wait to be shown, or are on screen.
  fresh: readonly Award[] | null
}

export interface BadgeWatch {
  store: StoreApi<BadgeWatchState>
  // Whose badges these are. With nobody (logged out, or the admin, who
  // earns none) nothing is announced.
  setPerson(userId: string | null): void
  // Asks the server again. Calls at the same moment share one question.
  refresh(): Promise<void>
  // The pop is on screen: from now on this device remembers those badges.
  shown(): void
  // The pop was closed.
  close(): void
  // The pop could not be shown: the badges are announced at the next look.
  drop(): void
  // Forgets everything (when the listener logs out).
  clear(): void
}

export interface BadgeWatchParts {
  load(userId: string): Promise<Award[]>
  seen: { read(userId: string): Set<string>; add(userId: string, ids: readonly string[]): void }
  now(): number
}

export function createBadgeWatch(parts: BadgeWatchParts): BadgeWatch {
  const store = createStore<BadgeWatchState>(() => ({ fresh: null }))
  let person: string | null = null
  let asking: Promise<void> | null = null
  // Goes up when the person changes, so answers from before are dropped.
  let era = 0

  const note = (): void => {
    const { fresh } = store.getState()
    if (person && fresh) parts.seen.add(person, fresh.map(awardKey))
  }

  return {
    store,
    setPerson(userId) {
      if (userId === person) return
      person = userId
      era += 1
      asking = null
      store.setState({ fresh: null })
    },
    refresh() {
      if (!person) return Promise.resolve()
      if (asking) return asking
      const who = person
      const born = era
      const mine = parts
        .load(who)
        .then(
          (awards) => {
            // One pop at a time: what comes while one is on waits for the next look.
            if (born !== era || store.getState().fresh) return
            const fresh = newAwards(awards, parts.seen.read(who), parts.now())
            if (fresh.length > 0) store.setState({ fresh })
          },
          // No answer: nothing to announce for now.
          () => undefined,
        )
        .then(() => {
          if (asking === mine) asking = null
        })
      asking = mine
      return mine
    },
    shown: note,
    close() {
      note()
      store.setState({ fresh: null })
    },
    drop() {
      store.setState({ fresh: null })
    },
    clear() {
      person = null
      era += 1
      asking = null
      store.setState({ fresh: null })
    },
  }
}
