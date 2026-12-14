import { useStore } from 'zustand'
import type { LibraryRelease } from '../lib/library.ts'
import { sendListen } from '../lib/listens.ts'
import { forgetMediaLink, knownMediaLink, mediaLinks } from '../lib/media.ts'
import type { Track } from '../lib/trackRead.ts'
import { createListens } from './listens.ts'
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

// Counts how much of each song is really heard, and tells the server.
const listens = createListens({
  now: () => Date.now(),
  newId,
  volume: () => (sound.muted ? 0 : sound.volume),
  send: sendListen,
})

export const player = createPlayer({
  sound,
  links: { known: knownMediaLink, get: mediaLinks, forget: forgetMediaLink },
  listens,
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

// The song that is loaded, or null.
export function useCurrentTrack(): PlayerTrack | null {
  return usePlayer((state) => state.queue[state.index] ?? null)
}

// The tracks of a release as the player wants them. A track whose sound is
// missing is left out.
export function playerTracks(release: LibraryRelease, tracks: readonly Track[]): PlayerTrack[] {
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
    })
  }
  return ready
}
