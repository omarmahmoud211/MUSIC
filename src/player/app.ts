import { useStore } from 'zustand'
import type { LibraryRelease } from '../lib/library.ts'
import { forgetMediaLink, knownMediaLink, mediaLinks } from '../lib/media.ts'
import type { Track } from '../lib/trackRead.ts'
import { connectLockScreen } from './lockScreen.ts'
import { createPlayer, type PlayerState, type PlayerTrack } from './player.ts'

// The app's one player, with the one sound element that plays everything for
// as long as the app is open. Screens use `player` for actions and
// `usePlayer` to read its state.

const sound = new Audio()
sound.preload = 'auto'

export const player = createPlayer({
  sound,
  links: { known: knownMediaLink, get: mediaLinks, forget: forgetMediaLink },
})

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
