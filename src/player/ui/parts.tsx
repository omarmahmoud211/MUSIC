import type { ReactNode } from 'react'
import { PauseIcon, PlayIcon } from '../../components/icons.tsx'
import type { PlayerStatus } from '../player.ts'

// Small pieces the player's screens share.

// What the play button shows for each state: pause while sound is wanted,
// a turning ring while the song is on its way, play otherwise.
export function PlayGlyph({ status, size = 24 }: { status: PlayerStatus; size?: number }) {
  if (status === 'loading') {
    return (
      <span
        className="react-lift block animate-spin rounded-full border-[2.5px] border-current border-t-transparent motion-reduce:animate-none"
        style={{ width: size * 0.8, height: size * 0.8 }}
      />
    )
  }
  return status === 'playing' ? <PauseIcon size={size} /> : <PlayIcon size={size} />
}

// The three bars next to the song that is on. They move while it plays.
export function PlayingBars({ moving }: { moving: boolean }) {
  return (
    <span className="playing-bars" data-moving={moving ? '' : undefined} aria-hidden="true">
      <i />
      <i />
      <i />
    </span>
  )
}

// "Song feat. A, B"
export function TitleLine({ title, features }: { title: string; features: string[] }): ReactNode {
  return (
    <>
      <span className="font-medium">{title}</span>
      {features.length > 0 && <span className="text-muted"> feat. {features.join(', ')}</span>}
    </>
  )
}
