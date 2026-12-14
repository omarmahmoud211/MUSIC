import { useState } from 'react'
import { LockIcon, PauseIcon, PlayIcon, ShuffleIcon } from '../../components/icons.tsx'
import { lockHint, lockLabel, lockShare, type ReleaseProgress } from '../../lib/progressInfo.ts'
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
//
// While the release keeps shuffle locked, the button shows a padlock and how
// far the listener is ("4 of 7 heard"), with a line along its foot that
// fills up. A press rattles the lock and says what opens it.
//
// progress: what the server says of this listener and this release, or null
// when it has not answered. `waiting` is true until it had the chance to.
export function ShuffleReleaseButton({ tracks, progress, waiting = false }: { tracks: PlayerTrack[] | null; progress: ReleaseProgress | null; waiting?: boolean }) {
  // How often the locked button was pressed.
  const [presses, setPresses] = useState(0)
  // Whether the lock was seen shut on this visit, to say so when it opens.
  const [wasLocked, setWasLocked] = useState(false)
  const locked = progress?.locked === true
  if (locked && !wasLocked) setWasLocked(true)

  if (locked && progress) {
    return (
      <>
        <button
          type="button"
          aria-label={`Shuffle is locked: ${lockLabel(progress)}`}
          aria-expanded={presses > 0}
          data-shuffle="locked"
          onClick={() => setPresses((count) => count + 1)}
          className="react glass flex items-center gap-2 overflow-hidden rounded-full py-3 pr-6 pl-5 text-base font-semibold"
        >
          <LockIcon size={19} rattle={presses} />
          <span className="tabular-nums">{lockLabel(progress)}</span>
          <span aria-hidden="true" className="absolute inset-x-0 bottom-0 h-[3px] bg-ink/10">
            <span data-lock-share="" className="block h-full rounded-r-full bg-accent transition-[width] duration-500" style={{ width: `${lockShare(progress) * 100}%` }} />
          </span>
        </button>
        {presses > 0 && (
          <p role="status" data-lock-hint="" className="fade-in basis-full text-sm text-muted">
            {lockHint(progress)}
          </p>
        )}
      </>
    )
  }

  return (
    <>
      <button
        type="button"
        disabled={!tracks || tracks.length < 2 || waiting}
        data-shuffle="open"
        onClick={() => tracks && player.playQueue(tracks, { shuffle: true })}
        className="react glass flex items-center gap-2 rounded-full py-3 pr-6 pl-5 text-base font-semibold"
      >
        <ShuffleIcon size={20} />
        Shuffle
      </button>
      {wasLocked && (
        <p role="status" data-lock-hint="" className="fade-in basis-full text-sm text-muted">
          You have heard every track. Shuffle is open.
        </p>
      )}
    </>
  )
}
