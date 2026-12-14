import { createStore, type StoreApi } from 'zustand/vanilla'
import type { ReleaseProgress } from '../lib/progressInfo.ts'

// What the app knows right now about the listener's progress through each
// release they opened: the server's last answer, kept so that the shuffle
// buttons and the player all read the same thing.
//
// The server decides (see the release_progress function). This only keeps
// its answers and asks again when something may have changed. Nothing here
// touches the server by itself, so the checks can run it with a stand-in.

export type ProgressByRelease = Readonly<Record<string, ReleaseProgress>>

export interface Locks {
  store: StoreApi<ProgressByRelease>
  // The last answer for a release, or null when there is none yet.
  known(releaseId: string): ReleaseProgress | null
  // Whether shuffle is locked for a release, as far as is known. A release
  // nothing is known of yet is not locked.
  locked(releaseId: string): boolean
  // Asks the server again. Several calls for one release at the same moment
  // share one question, and an answer never replaces a newer one.
  refresh(releaseId: string): Promise<void>
  // Asks only when nothing is known of the release yet.
  need(releaseId: string): void
  // Forgets everything (when the listener logs out).
  clear(): void
}

export function createLocks(load: (releaseId: string) => Promise<ReleaseProgress | null>): Locks {
  const store = createStore<ProgressByRelease>(() => ({}))
  // The question on its way for each release, and whether another is wanted
  // after it (something changed while it was out).
  const asking = new Map<string, { again: boolean }>()
  // Goes up when everything is forgotten, so answers from before are dropped.
  let era = 0

  const ask = (releaseId: string): Promise<void> => {
    const going = asking.get(releaseId)
    if (going) {
      going.again = true
      return Promise.resolve()
    }
    const mine = { again: false }
    const born = era
    asking.set(releaseId, mine)
    return load(releaseId)
      .then(
        (progress) => {
          if (born !== era) return
          const all = { ...store.getState() }
          if (progress) all[releaseId] = progress
          else delete all[releaseId]
          store.setState(all, true)
        },
        // No answer: what was known stays.
        () => undefined,
      )
      .then(() => {
        if (asking.get(releaseId) === mine) asking.delete(releaseId)
        if (mine.again && born === era) return ask(releaseId)
      })
  }

  return {
    store,
    known: (releaseId) => store.getState()[releaseId] ?? null,
    locked: (releaseId) => store.getState()[releaseId]?.locked === true,
    refresh: ask,
    need(releaseId) {
      if (!store.getState()[releaseId] && !asking.has(releaseId)) void ask(releaseId)
    },
    clear() {
      era += 1
      asking.clear()
      store.setState({}, true)
    },
  }
}
