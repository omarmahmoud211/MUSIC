import { messageOf } from './errors.ts'

// Saves changes by itself, a moment after the last one, so that typing a
// title does not send one request per letter.
//
// Changes that arrive while a save is running are sent right after it, in
// order, so the newest value always wins. A change that could not be saved is
// kept and sent again with the next try.

export type SaveState = { status: 'idle' | 'saving' | 'saved' } | { status: 'error'; message: string }

// Saves that are on their way right now, from every saver.
const onTheirWay = new Set<Promise<void>>()

// Done when every save that has been started has been answered. A screen that
// loads a list waits for this first, so it never shows the value from just
// before a save.
export function allSaved(): Promise<void> {
  return Promise.all([...onTheirWay]).then(() => undefined)
}

export interface Saver<T> {
  // Notes a change. `now` sends it right away instead of a moment later.
  change(changes: Partial<T>, now?: boolean): void
  // Sends whatever is still waiting. Done when nothing is waiting or on its
  // way any more (or when a save failed).
  flush(): Promise<void>
}

export function createSaver<T extends object>(
  send: (changes: Partial<T>) => Promise<unknown>,
  report: (state: SaveState) => void,
  delay: number = 700,
): Saver<T> {
  let waiting: Partial<T> | null = null
  let timer: ReturnType<typeof setTimeout> | undefined
  let running: Promise<void> | null = null

  const run = async () => {
    try {
      while (waiting) {
        const changes = waiting
        waiting = null
        report({ status: 'saving' })
        try {
          await send(changes)
        } catch (error) {
          // Put them back, under anything newer.
          waiting = { ...changes, ...(waiting ?? {}) }
          report({ status: 'error', message: messageOf(error) })
          return
        }
      }
      report({ status: 'saved' })
    } finally {
      running = null
    }
  }

  const flush = () => {
    clearTimeout(timer)
    if (running) return running
    if (!waiting) return Promise.resolve()
    // run() cannot finish before its first save has been answered, so
    // `running` is always set before run() clears it.
    const mine = run()
    running = mine
    onTheirWay.add(mine)
    void mine.then(() => onTheirWay.delete(mine))
    return mine
  }

  return {
    change(changes, now = false) {
      waiting = { ...(waiting ?? {}), ...changes }
      clearTimeout(timer)
      if (now) void flush()
      else timer = setTimeout(() => void flush(), delay)
    },
    flush,
  }
}
