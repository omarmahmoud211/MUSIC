import { createStore, type StoreApi } from 'zustand/vanilla'
import { newlyOpen, type FriendExtra } from '../lib/extraView.ts'

// What the app knows right now about the extras of each release the listener
// opened or played from: the server's last list, kept so that every screen
// reads the same thing, and what has opened since the listener last looked
// (the unlock reveal).
//
// The server decides what is open (see the release_extras function). This
// only keeps its answers, asks again when something may have changed, and
// remembers on this device which open extras the person was already shown.
// Nothing here touches the server or the device by itself, so the checks can
// run it with stand-ins.

export interface Reveal {
  releaseId: string
  extras: FriendExtra[]
}

export interface UnlockState {
  // The last list for each release.
  lists: Readonly<Record<string, readonly FriendExtra[]>>
  // What opened and waits to be shown.
  reveal: Reveal | null
}

export interface Unlocks {
  store: StoreApi<UnlockState>
  // Whose unlocks these are. With nobody (logged out, or the admin, for whom
  // nothing is ever locked) nothing is revealed.
  setPerson(userId: string | null): void
  // Takes a list that a screen has just loaded.
  put(releaseId: string, extras: readonly FriendExtra[]): void
  // Asks the server again. Calls for one release at the same moment share
  // one question.
  refresh(releaseId: string): Promise<void>
  // The reveal is on screen: from now on this device remembers it, so it
  // never plays twice. (Not before: one that opened while the phone was in
  // a pocket, and was lost with the app, comes up the next time.)
  shown(): void
  // The reveal was closed.
  closeReveal(): void
  // Forgets everything (when the listener logs out).
  clear(): void
}

export interface UnlockParts {
  load(releaseId: string): Promise<FriendExtra[]>
  // The open extras a person was already shown, as this device remembers.
  seen: { read(userId: string): Set<string>; add(userId: string, ids: readonly string[]): void }
}

export function createUnlocks(parts: UnlockParts): Unlocks {
  const store = createStore<UnlockState>(() => ({ lists: {}, reveal: null }))
  const asking = new Map<string, { again: boolean }>()
  let person: string | null = null
  // Goes up when everything is forgotten, so answers from before are dropped.
  let era = 0

  // Looks through one list for what has opened. One reveal at a time: what
  // opens while one is on waits for the next look.
  const look = (releaseId: string): void => {
    if (!person || store.getState().reveal) return
    const fresh = newlyOpen(store.getState().lists[releaseId] ?? [], parts.seen.read(person))
    if (fresh.length === 0) return
    store.setState({ reveal: { releaseId, extras: fresh } })
  }
  const note = (): void => {
    const reveal = store.getState().reveal
    if (person && reveal) parts.seen.add(person, reveal.extras.map((extra) => extra.id))
  }

  const put = (releaseId: string, extras: readonly FriendExtra[]): void => {
    store.setState({ lists: { ...store.getState().lists, [releaseId]: extras } })
    look(releaseId)
  }

  const ask = (releaseId: string): Promise<void> => {
    const going = asking.get(releaseId)
    if (going) {
      going.again = true
      return Promise.resolve()
    }
    const mine = { again: false }
    const born = era
    asking.set(releaseId, mine)
    return parts
      .load(releaseId)
      .then(
        (extras) => {
          if (born === era) put(releaseId, extras)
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
    setPerson(userId) {
      person = userId
      // Lists that came in before the app knew who is there are looked through now.
      for (const releaseId of Object.keys(store.getState().lists)) look(releaseId)
    },
    put,
    refresh: ask,
    shown: note,
    closeReveal() {
      note()
      store.setState({ reveal: null })
      for (const releaseId of Object.keys(store.getState().lists)) look(releaseId)
    },
    clear() {
      era += 1
      asking.clear()
      store.setState({ lists: {}, reveal: null }, true)
    },
  }
}
