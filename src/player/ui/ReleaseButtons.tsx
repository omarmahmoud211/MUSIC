import { PauseIcon, PlayIcon, ShuffleIcon } from '../../components/icons.tsx'
import { player, usePlayer } from '../app.ts'
import type { PlayerTrack } from '../player.ts'

// The two buttons under a release's title: Play (polished metal, the one
// thing on the page to press) and Shuffle (glass).

// Play: starts the release from its first song. While this release is the one
// playing, the same button pauses and carries on.
export function PlayReleaseButton({ releaseId, tracks }: { releaseId: string; tracks: PlayerTrack[] | null }) {
  const mine = usePlayer((state) => state.queue[state.index]?.releaseId === releaseId)
  const busy = usePlayer((state) => state.status === 'playing' || state.status === 'loading')
  const on = mine && busy

  return (
    <button
      type="button"
      disabled={!tracks || tracks.length === 0}
      onClick={() => {
        if (mine) player.toggle()
        else if (tracks) player.playQueue(tracks, { index: 0, shuffle: false })
      }}
      className="react metal flex items-center gap-2 rounded-full py-3 pr-7 pl-5 text-base font-bold"
    >
      {on ? <PauseIcon size={22} /> : <PlayIcon size={22} />}
      {on ? 'Pause' : 'Play'}
    </button>
  )
}

// Shuffle: starts the release at any song, with the rest mixed.
export function ShuffleReleaseButton({ tracks }: { tracks: PlayerTrack[] | null }) {
  return (
    <button
      type="button"
      disabled={!tracks || tracks.length < 2}
      onClick={() => tracks && player.playQueue(tracks, { shuffle: true })}
      className="react glass flex items-center gap-2 rounded-full py-3 pr-6 pl-5 text-base font-semibold"
    >
      <ShuffleIcon size={20} />
      Shuffle
    </button>
  )
}
