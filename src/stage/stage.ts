import { createStore, type StoreApi } from 'zustand/vanilla'

// What plays over the app after a listen, one thing at a time and always in
// this order: the end credits of a release that was just completed, the
// ticket stub it earned, the badges it earned, then whatever the listen
// unlocked.
//
// Each of these learns its news from the server at its own pace. So that a
// quick answer does not overtake one that belongs before it, whoever is
// still asking holds the stage: nothing starts while a hold is on. Nothing
// here touches the server or the screen, so the checks can run it alone.

export const STAGE_ORDER = ['credits', 'stub', 'badge', 'unlock'] as const
export type StageKind = (typeof STAGE_ORDER)[number]

export interface StageItem {
  kind: StageKind
  // Tells one item from another: the same thing offered twice plays once.
  key: string
}

export interface StageState<Item extends StageItem> {
  // What is on screen now.
  current: Item | null
  // What waits its turn, in the order it came.
  waiting: readonly Item[]
}

export interface Stage<Item extends StageItem> {
  store: StoreApi<StageState<Item>>
  // Holds the stage while something is being found out. Call what it
  // returns to let go (calling it twice does nothing more).
  hold(): () => void
  // Puts something in line. It starts at once when the stage is free.
  offer(item: Item): void
  // What is on screen was closed: the next in line comes up.
  done(): void
  // Whether anything may start right now. (Not over a release tour, and not
  // while the app is in a pocket.) What is already on stays on.
  setOpen(open: boolean): void
  // Forgets everything (when the listener logs out).
  clear(): void
}

export function createStage<Item extends StageItem>(): Stage<Item> {
  const store = createStore<StageState<Item>>(() => ({ current: null, waiting: [] }))
  let holds = 0
  let open = true
  // Everything that was ever on or in line, so that nothing plays twice.
  const known = new Set<string>()

  const advance = (): void => {
    const { current, waiting } = store.getState()
    if (current || holds > 0 || !open || waiting.length === 0) return
    let next = waiting[0]
    for (const item of waiting) {
      if (STAGE_ORDER.indexOf(item.kind) < STAGE_ORDER.indexOf(next.kind)) next = item
    }
    store.setState({ current: next, waiting: waiting.filter((item) => item !== next) })
  }

  return {
    store,
    hold() {
      let held = true
      holds += 1
      return () => {
        if (!held) return
        held = false
        holds -= 1
        advance()
      }
    },
    offer(item) {
      if (known.has(item.key)) return
      known.add(item.key)
      store.setState({ waiting: [...store.getState().waiting, item] })
      advance()
    },
    done() {
      if (!store.getState().current) return
      store.setState({ current: null })
      advance()
    },
    setOpen(next) {
      open = next
      advance()
    },
    clear() {
      known.clear()
      store.setState({ current: null, waiting: [] }, true)
    },
  }
}
