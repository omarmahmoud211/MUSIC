import { useStore } from 'zustand'
import { badgeWatch } from '../badges/watch.ts'
import { unlocks } from '../extras/unlocks.ts'
import type { Looks } from '../lib/extraView.ts'
import type { LibraryRelease } from '../lib/library.ts'
import { sendListen } from '../lib/listens.ts'
import { forgetMediaLink, knownMediaLink, mediaLinks } from '../lib/media.ts'
import { loadProgress } from '../lib/progress.ts'
import type { ReleaseProgress } from '../lib/progressInfo.ts'
import type { Track } from '../lib/trackRead.ts'
import { createListens } from './listens.ts'
import { createLocks } from './locks.ts'
import { connectLockScreen } from './lockScreen.ts'
import { createPlayer, type PlayerState, type PlayerTrack } from './player.ts'

// The app's one player, with the one sound element that plays everything for
// as long as the app is open. Screens use `player` for actions and
// `usePlayer` to read its state.

const sound = new Audio()
sound.preload = 'auto'

// An id nobody else will make. Older phones lack the ready-made one.
function newId(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

// How far the listener is with each release, and with that whether its
// shuffle is locked. The server decides; this keeps its answers.
export const locks = createLocks(loadProgress)

// Counts how much of each song is really heard, and tells the server.
const listens = createListens({
  now: () => Date.now(),
  newId,
  volume: () => (sound.muted ? 0 : sound.volume),
  send: sendListen,
  // A full listen may be the one that opens shuffle, or an extra.
  // or earns a badge. The extras and the badges are asked for second: if
  // the listen completed the release, that news is out first, and the rest
  // waits behind the credits and the ticket stub (see src/stage).
  onFull: (track) => {
    void locks.refresh(track.releaseId).then(() => Promise.all([unlocks.refresh(track.releaseId), badgeWatch.refresh()]))
  },
})

export const player = createPlayer({
  sound,
  links: { known: knownMediaLink, get: mediaLinks, forget: forgetMediaLink },
  listens,
  shuffleLocked: (track) => locks.locked(track.releaseId),
})

// The player hears of every change to the locks, and the locks are asked
// about a release the moment one of its songs is put on.
locks.store.subscribe(() => player.checkShuffleLock())
let playingRelease: string | null = null
player.store.subscribe((state) => {
  const releaseId = state.queue[state.index]?.releaseId ?? null
  if (releaseId === playingRelease) return
  playingRelease = releaseId
  if (releaseId) locks.need(releaseId)
})

// In the background the app may be closed without another word, so what was
// heard so far is sent the moment it goes there.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') listens.hidden()
  else listens.shown()
})
window.addEventListener('pagehide', () => listens.hidden())
// Back on the network: what could not be sent goes out now.
window.addEventListener('online', () => listens.flush())

connectLockScreen(player, sound)

// Reads a piece of the player's state; the screen is drawn again only when
// that piece changes.
export function usePlayer<T>(pick: (state: PlayerState) => T): T {
  return useStore(player.store, pick)
}

// How far the listener is with a release, or null while that is not known.
export function useProgress(releaseId: string | null | undefined): ReleaseProgress | null {
  return useStore(locks.store, (all) => (releaseId ? (all[releaseId] ?? null) : null))
}

// The song that is loaded, or null.
export function useCurrentTrack(): PlayerTrack | null {
  return usePlayer((state) => state.queue[state.index] ?? null)
}

// The tracks of a release as the player wants them. A track whose sound is
// missing is left out.
//
// looks: by song, the loop video and visualizer style that an open extra
// gives the song in place of its own.
export function playerTracks(release: LibraryRelease, tracks: readonly Track[], looks: Readonly<Record<string, Looks>> = {}): PlayerTrack[] {
  const ready: PlayerTrack[] = []
  for (const track of tracks) {
    if (!track.versionId || !track.audioPath) continue
    ready.push({
      songId: track.songId,
      versionId: track.versionId,
      title: track.title,
      features: track.features,
      durationMs: track.durationMs,
      audioPath: track.audioPath,
      releaseId: release.id,
      releaseTitle: release.title,
      coverPath: release.coverPath,
      theme: release.theme,
      palette: release.palette,
      analysisPath: track.analysisPath,
      loopVideo: looks[track.songId]?.loopVideo ?? track.loopVideoPath,
      visualizer: looks[track.songId]?.visualizer ?? track.visualizer,
    })
  }
  return ready
}
