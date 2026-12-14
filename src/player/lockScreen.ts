import { mediaLinks } from '../lib/media.ts'
import type { Player } from './player.ts'

// The controls a phone shows on its lock screen (and a laptop on its media
// keys): the title and the cover, play, pause, next, previous and the time
// bar. The browser calls this the Media Session.

export function connectLockScreen(player: Player, sound: HTMLAudioElement): void {
  if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return
  const session = navigator.mediaSession

  // Some browsers do not know every button; those are simply skipped.
  const on = (action: MediaSessionAction, handler: MediaSessionActionHandler) => {
    try {
      session.setActionHandler(action, handler)
    } catch {
      // Not offered here.
    }
  }
  on('play', () => player.play())
  on('pause', () => player.pause())
  on('nexttrack', () => player.next())
  on('previoustrack', () => player.previous())
  on('seekto', (details) => {
    if (typeof details.seekTime === 'number') player.seek(details.seekTime)
  })

  // Where the song is, for the time bar on the lock screen.
  const tellPosition = () => {
    if (!('setPositionState' in session)) return
    const { time, duration } = player.position()
    if (!(duration > 0)) return
    try {
      session.setPositionState({ duration, position: Math.min(Math.max(time, 0), duration), playbackRate: sound.playbackRate || 1 })
    } catch {
      // A browser that dislikes the numbers keeps its own count.
    }
  }
  for (const event of ['playing', 'pause', 'seeked', 'durationchange', 'ratechange']) sound.addEventListener(event, tellPosition)

  let shown: string | null = null
  const show = () => {
    const state = player.store.getState()
    const track = state.queue[state.index] ?? null
    session.playbackState = track === null ? 'none' : state.status === 'playing' || state.status === 'loading' ? 'playing' : 'paused'
    const key = track ? `${track.releaseId}/${track.versionId}` : null
    if (key === shown) return
    shown = key
    if (!track) {
      session.metadata = null
      return
    }
    const names = track.features.length > 0 ? `feat. ${track.features.join(', ')}` : track.releaseTitle
    const describe = (artwork: MediaImage[]) => new MediaMetadata({ title: track.title, artist: names, album: track.releaseTitle, artwork })
    session.metadata = describe([])
    if (!track.coverPath) return
    // The cover arrives a moment later; by then another song may be on.
    const path = track.coverPath
    mediaLinks([path]).then(
      (links) => {
        const link = links.get(path)
        if (link && shown === key) session.metadata = describe([{ src: link, sizes: '1200x1200', type: 'image/jpeg' }])
      },
      () => undefined,
    )
  }
  player.store.subscribe(show)
}
