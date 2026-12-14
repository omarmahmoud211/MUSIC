import { messageOf } from './errors.ts'
import { moved } from './songs.ts'
import type { Track } from './tracks.ts'

// The tracklist of one release while the admin works on it.
//
// The screen shows a change at once, and the server hears about changes one
// at a time, in the order they were made. That matters: a new order names
// every track, so it must never reach the server before a track that was
// added a moment earlier, or after one that was just removed.
//
// It talks to the server only through the three functions it is given, so the
// checks can run it without a server.

export interface TracklistServer {
  load(): Promise<Track[]>
  // songIds is the whole tracklist, first track first.
  reorder(songIds: string[]): Promise<void>
  remove(songId: string): Promise<void>
}

export interface TracklistState {
  status: 'loading' | 'ready' | 'failed'
  // Why loading failed.
  message: string | null
  tracks: readonly Track[]
  // A new order is on its way to the server.
  savingOrder: boolean
  // The last change the server refused, in words.
  problem: string | null
}

export interface Tracklist {
  state(): TracklistState
  subscribe(listener: () => void): () => void
  load(): Promise<void>
  // Runs `register`, which tells the server about a new last track, after
  // every change made before it, and then shows the track. A track that is
  // already listed is not listed twice.
  add(register: () => Promise<Track>): Promise<Track>
  // Moves the track at one place to another. Shown at once, saved right after.
  move(from: number, to: number): void
  // Fails with the server's reason when the track could not be removed.
  remove(songId: string): Promise<void>
  // Notes a title, features or a visualizer that a screen saved by itself.
  patch(songId: string, changes: Partial<Pick<Track, 'title' | 'features' | 'visualizer' | 'loopVideoPath' | 'versionId' | 'durationMs' | 'audioPath' | 'analysisPath' | 'availableAt' | 'isHidden'>>): void
  // Done when no change is waiting or on its way any more.
  settled(): Promise<void>
}

export function createTracklist(server: TracklistServer): Tracklist {
  let state: TracklistState = { status: 'loading', message: null, tracks: [], savingOrder: false, problem: null }
  const listeners = new Set<() => void>()
  const set = (changes: Partial<TracklistState>) => {
    state = { ...state, ...changes }
    for (const listener of [...listeners]) listener()
  }

  // The line every change waits in.
  let line: Promise<unknown> = Promise.resolve()
  const inLine = <T>(work: () => Promise<T>): Promise<T> => {
    const mine = line.then(work)
    line = mine.catch(() => undefined)
    return mine
  }
  // True while a new order is in the line but has not been sent yet. Moves
  // made in the meantime ride along with it.
  let orderWaiting = false

  return {
    state: () => state,
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    load() {
      // Trying again shows "loading" at once.
      if (state.status === 'failed') set({ status: 'loading', message: null })
      return inLine(async () => {
        try {
          set({ status: 'ready', message: null, tracks: await server.load() })
        } catch (error) {
          set({ status: 'failed', message: messageOf(error) })
        }
      })
    },
    add: (register) =>
      inLine(async () => {
        const track = await register()
        if (!state.tracks.some((other) => other.songId === track.songId)) set({ tracks: [...state.tracks, track] })
        return track
      }),
    move(from, to) {
      const count = state.tracks.length
      if (from === to || from < 0 || to < 0 || from >= count || to >= count) return
      set({ tracks: moved(state.tracks, from, to), savingOrder: true, problem: null })
      if (orderWaiting) return
      orderWaiting = true
      void inLine(async () => {
        orderWaiting = false
        try {
          await server.reorder(state.tracks.map((track) => track.songId))
        } catch (error) {
          set({ problem: messageOf(error) })
          // Show the order the server really has.
          try {
            set({ tracks: await server.load() })
          } catch {
            // The list on screen stays; the message says the order was not saved.
          }
        }
        if (!orderWaiting) set({ savingOrder: false })
      })
    },
    remove: (songId) =>
      inLine(async () => {
        await server.remove(songId)
        set({ tracks: state.tracks.filter((track) => track.songId !== songId) })
      }),
    patch(songId, changes) {
      set({ tracks: state.tracks.map((track) => (track.songId === songId ? { ...track, ...changes } : track)) })
    },
    settled: () => line.then(() => undefined),
  }
}
