import { createStore, type StoreApi } from 'zustand/vanilla'
import type { Theme } from '../lib/theme.ts'
import type { VisualizerSetting } from '../lib/visualizer.ts'
import { following, nextRepeat, playOrder, preceding, type Repeat } from './queue.ts'

// The player: one for the whole app. It owns the queue and tells the one
// sound element what to do. Screens read its state and call its actions; none
// of them touches the sound element itself.
//
// The rules from the audio tests on real phones (step 0.3) live here:
//   - one sound element plays everything, for the whole life of the app
//   - its address is set right before each start, never ahead of time
//   - a song that ends starts the next one in the same breath, with no
//     waiting for the server in between, so it also works with the screen
//     locked. That is why the link of the next song is fetched early.
//
// This file needs no browser: the sound element and the links are handed in,
// so the checks can run it with stand-ins.

// A song as the player knows it.
export interface PlayerTrack {
  songId: string
  versionId: string
  // The name of the mix, when it is an older one and not the mix everybody
  // hears.
  mixName?: string | null
  title: string
  // Featured artists, shown in the title line.
  features: string[]
  durationMs: number
  // Where its sound lives in storage.
  audioPath: string
  releaseId: string
  releaseTitle: string
  coverPath: string | null
  // The colors of its release.
  theme: Theme
  // The five colors of its release's cover, when it has one.
  palette: string[] | null
  // Where its analysis file lives, and the visualizer picked for it.
  analysisPath: string | null
  // The song's loop video, when it has one.
  loopVideo: string | null
  visualizer: VisualizerSetting
}

//   idle     nothing is loaded
//   loading  a song is on its way (or the connection is catching up)
//   playing  sound is coming out
//   paused   stopped by the listener, by the phone, or at the end of the queue
//   failed   the song could not be played; `message` says why
export type PlayerStatus = 'idle' | 'loading' | 'playing' | 'paused' | 'failed'

export interface PlayerState {
  // The songs, in release order.
  queue: PlayerTrack[]
  // The place of the current song in the queue, or -1 when nothing is loaded.
  index: number
  // The order the queue plays in (places in the queue): see queue.ts.
  order: number[]
  status: PlayerStatus
  message: string | null
  repeat: Repeat
  shuffle: boolean
  // True while the release that is playing keeps shuffle locked (see
  // locks.ts). Shuffle is then off and cannot be switched on.
  shuffleLocked: boolean
  // Goes up each time the place in the song jumps (a seek, a restart), so a
  // time bar that stands still while paused knows to draw itself again.
  jumps: number
}

// What the player needs of a sound element. The browser's <audio> fits.
export interface Sound {
  src: string
  currentTime: number
  readonly duration: number
  readonly ended: boolean
  play(): Promise<void>
  pause(): void
  load(): void
  removeAttribute(name: string): void
  addEventListener(type: string, listener: () => void): void
}

// What the player tells the counter of listens (see listens.ts): which pass
// through which song is going on, and every move of the song's clock.
export interface ListenHooks {
  // A new pass through a song begins. Trying a song again after a dropped
  // connection is the same pass.
  begin(track: PlayerTrack): void
  time(seconds: number, playing: boolean): void
  // The place in the song jumped.
  jumped(): void
  paused(): void
  // The song played to its end.
  finished(): void
  stop(): void
}

// Signed links to files (see src/lib/media.ts).
export interface Links {
  // A link that is already at hand, without asking the server.
  known(path: string): string | null
  get(paths: string[]): Promise<Map<string, string>>
  // Drops a link that stopped working.
  forget(path: string): void
}

export interface PlayOptions {
  // The place in the list to start at. Left out: the first song, or with
  // shuffle any song.
  index?: number
  // Left out: shuffle stays as it is. A queue whose release keeps shuffle
  // locked plays in order whatever this says.
  shuffle?: boolean
}

export interface Player {
  store: StoreApi<PlayerState>
  // Replaces the queue and starts playing.
  playQueue(tracks: PlayerTrack[], options?: PlayOptions): void
  // Play when paused, pause when playing.
  toggle(): void
  play(): void
  pause(): void
  next(): void
  // Back to the start of the song, or to the song before when it has only just begun.
  previous(): void
  // Plays another song of the queue.
  jumpTo(index: number): void
  seek(seconds: number): void
  cycleRepeat(): void
  // Does nothing while shuffle is locked.
  toggleShuffle(): void
  // Looks again whether shuffle is locked for what is playing. Called when
  // what is known about the locks changed.
  checkShuffleLock(): void
  // Stops and forgets everything (when the listener logs out).
  stop(): void
  // Where the current song is, in seconds. Read this as often as needed (it
  // is not part of the state, so that a moving time bar redraws nothing else).
  position(): { time: number; duration: number }
}

export const CANNOT_PLAY = 'Could not play this song. Check your connection, then tap play.'
export const NOT_AVAILABLE = 'This song is not available any more.'
// Previous restarts the song once it has played this long.
export const RESTART_AFTER_SECONDS = 3
// How often one song is tried again with a fresh link before giving up.
const RETRIES = 2

const EMPTY: Pick<PlayerState, 'queue' | 'index' | 'order' | 'status' | 'message'> = { queue: [], index: -1, order: [], status: 'idle', message: null }

export function createPlayer(parts: {
  sound: Sound
  links: Links
  random?: () => number
  listens?: ListenHooks
  // Whether the release of a song keeps shuffle locked right now.
  shuffleLocked?: (track: PlayerTrack) => boolean
}): Player {
  const { sound, links, listens } = parts
  const random = parts.random ?? Math.random
  const store = createStore<PlayerState>(() => ({ ...EMPTY, repeat: 'off', shuffle: false, shuffleLocked: false, jumps: 0 }))
  const get = store.getState
  const set = store.setState

  // Counts the songs asked for, so an answer that arrives for an earlier one is dropped.
  let asked = 0
  // What the listener wants right now: sound or silence.
  let wanted = false
  // True from the moment a song is asked for until it sounds (or fails).
  // What the sound element reports about the song before is ignored meanwhile.
  let switching = false
  // True when the sound element has the current song's address.
  let loaded = false
  let retries = 0
  // The last place in the song that was heard, to carry on from after a retry.
  let heard = 0

  const current = (): PlayerTrack | null => get().queue[get().index] ?? null
  // A queue with a song of a locked release in it cannot be shuffled.
  const lockedFor = (tracks: readonly PlayerTrack[]): boolean => (parts.shuffleLocked ? tracks.some(parts.shuffleLocked) : false)

  const fail = (message: string) => {
    switching = false
    wanted = false
    set({ status: 'failed', message })
  }

  // Asks the sound element to play. A refusal is sorted out here; everything
  // else comes back through the element's own events.
  const start = () => {
    const mine = asked
    sound.play().catch((error: unknown) => {
      if (mine !== asked) return
      const name = error instanceof Error ? error.name : ''
      // Another song was asked for, or pause came first: nothing to do.
      if (name === 'AbortError') return
      if (name === 'NotAllowedError') {
        // The browser wants a tap before any sound. The song is ready; the
        // play button starts it.
        switching = false
        wanted = false
        set({ status: 'paused' })
      }
      // Anything else also arrives as an "error" event, handled below.
    })
  }

  // Gets the link of the song after this one ahead of time.
  const warmNext = () => {
    const { queue, order, index, repeat } = get()
    const next = following(order, index, repeat, false)
    const track = next === null ? null : queue[next]
    if (track && !links.known(track.audioPath)) void links.get([track.audioPath]).catch(() => undefined)
  }

  // Loads the song at a place in the queue and plays it (from `from` seconds in).
  const load = (index: number, from: number = 0) => {
    const track = get().queue[index]
    if (!track) return
    const mine = ++asked
    wanted = true
    switching = true
    loaded = false
    heard = from
    set({ index, status: 'loading', message: null })

    const begin = (link: string) => {
      sound.src = link
      loaded = true
      if (from > 0) sound.currentTime = from
      if (wanted) start()
      else {
        // Paused while the link was on its way.
        switching = false
        set({ status: 'paused' })
      }
      warmNext()
    }

    const known = links.known(track.audioPath)
    if (known) {
      begin(known)
      return
    }
    links.get([track.audioPath]).then(
      (found) => {
        if (mine !== asked) return
        const link = found.get(track.audioPath)
        if (link) begin(link)
        else fail(NOT_AVAILABLE)
      },
      (error: unknown) => {
        if (mine === asked) fail(error instanceof Error ? error.message : CANNOT_PLAY)
      },
    )
  }

  // A new song by the listener's choice: it gets its full number of tries.
  const choose = (index: number) => {
    const track = get().queue[index]
    if (!track) return
    retries = 0
    listens?.begin(track)
    load(index)
  }

  sound.addEventListener('playing', () => {
    if (!current()) return
    switching = false
    set({ status: 'playing', message: null })
  })
  sound.addEventListener('waiting', () => {
    if (current() && wanted && !switching) set({ status: 'loading' })
  })
  sound.addEventListener('timeupdate', () => {
    if (switching || !loaded) return
    heard = sound.currentTime
    listens?.time(sound.currentTime, get().status === 'playing')
  })
  sound.addEventListener('seeking', () => {
    listens?.jumped()
  })
  sound.addEventListener('seeked', () => {
    if (current()) set({ jumps: get().jumps + 1 })
  })
  sound.addEventListener('pause', () => {
    // A song that reached its end reports a pause first; "ended" deals with it.
    if (switching || sound.ended || !current()) return
    // The listener, or the phone (a call, headphones pulled out).
    wanted = false
    set({ status: 'paused' })
    listens?.paused()
  })
  sound.addEventListener('ended', () => {
    if (switching || !current()) return
    listens?.finished()
    const { queue, order, index, repeat } = get()
    const next = following(order, index, repeat, true)
    const track = next === null ? null : queue[next]
    if (next === null || !track) {
      // The end of the queue.
      wanted = false
      set({ status: 'paused' })
      return
    }
    retries = 0
    // Also when it is the same song again (repeat): a replay is a new pass.
    listens?.begin(track)
    load(next)
  })
  sound.addEventListener('error', () => {
    const track = current()
    if (!track || !loaded) return
    // Most likely the link ran out (they last six hours) or the connection
    // dropped: try again with a fresh link, from where the song was.
    links.forget(track.audioPath)
    if (wanted && retries < RETRIES) {
      retries += 1
      load(get().index, heard)
      return
    }
    loaded = false
    fail(CANNOT_PLAY)
  })

  const play = () => {
    const state = get()
    if (!current() || state.status === 'playing' || (state.status === 'loading' && wanted)) return
    if (state.status === 'loading') {
      // Paused while a song was on its way, and now wanted after all.
      wanted = true
      return
    }
    retries = 0
    if (!loaded || state.status === 'failed') load(state.index, state.status === 'failed' ? heard : 0)
    else if (sound.ended) {
      // The song had played to its end: this is a new pass through it.
      const track = current()
      if (track) listens?.begin(track)
      load(state.index)
    }
    else {
      wanted = true
      set({ status: 'loading', message: null })
      start()
    }
  }

  const pause = () => {
    if (!current()) return
    wanted = false
    if (switching && !loaded) {
      // The link is still on its way: load() sees `wanted` and stays quiet.
      return
    }
    switching = false
    sound.pause()
    set({ status: 'paused' })
  }

  return {
    store,
    playQueue(tracks, options = {}) {
      if (tracks.length === 0) return
      const shuffleLocked = lockedFor(tracks)
      const shuffle = !shuffleLocked && (options.shuffle ?? get().shuffle)
      const index = Math.min(Math.max(options.index ?? (shuffle ? Math.floor(random() * tracks.length) : 0), 0), tracks.length - 1)
      set({ queue: tracks, shuffle, shuffleLocked, order: playOrder(tracks.length, shuffle, index, random) })
      choose(index)
    },
    toggle() {
      const { status } = get()
      if (status === 'playing' || (status === 'loading' && wanted)) pause()
      else play()
    },
    play,
    pause,
    next() {
      const { order, index, repeat } = get()
      const next = following(order, index, repeat, false)
      if (next !== null && current()) choose(next)
    },
    previous() {
      if (!current()) return
      const { order, index, repeat } = get()
      const before = loaded && sound.currentTime > RESTART_AFTER_SECONDS ? null : preceding(order, index, repeat)
      if (before === null || before === index) {
        if (loaded) {
          listens?.jumped()
          sound.currentTime = 0
          heard = 0
        }
      } else choose(before)
    },
    jumpTo(index) {
      if (get().queue[index]) choose(index)
    },
    seek(seconds) {
      if (!current() || !loaded) return
      const length = Number.isFinite(sound.duration) && sound.duration > 0 ? sound.duration : (current()?.durationMs ?? 0) / 1000
      const to = Math.min(Math.max(seconds, 0), Math.max(length - 0.25, 0))
      listens?.jumped()
      sound.currentTime = to
      heard = to
    },
    cycleRepeat() {
      set({ repeat: nextRepeat(get().repeat) })
      warmNext()
    },
    toggleShuffle() {
      const { queue, index, shuffle, shuffleLocked } = get()
      if (shuffleLocked) return
      set({ shuffle: !shuffle, order: playOrder(queue.length, !shuffle, index, random) })
      warmNext()
    },
    checkShuffleLock() {
      const { queue, index, shuffle, shuffleLocked } = get()
      const locked = lockedFor(queue)
      if (locked === shuffleLocked && !(locked && shuffle)) return
      if (locked && shuffle) {
        // The songs go back into the release's order, from the one playing.
        set({ shuffleLocked: true, shuffle: false, order: playOrder(queue.length, false, index, random) })
        warmNext()
      } else set({ shuffleLocked: locked })
    },
    stop() {
      listens?.stop()
      asked += 1
      wanted = false
      switching = false
      loaded = false
      heard = 0
      sound.pause()
      sound.removeAttribute('src')
      sound.load()
      set({ ...EMPTY, shuffleLocked: false })
    },
    position() {
      const track = current()
      if (!track) return { time: 0, duration: 0 }
      const length = loaded && Number.isFinite(sound.duration) && sound.duration > 0 ? sound.duration : track.durationMs / 1000
      return { time: loaded ? Math.min(sound.currentTime, length) : heard, duration: length }
    },
  }
}
