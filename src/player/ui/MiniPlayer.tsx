import { useRef } from 'react'
import Cover from '../../components/Cover.tsx'
import { NextIcon } from '../../components/icons.tsx'
import { useMediaLinks } from '../../components/useMediaLinks.ts'
import { themeVariables } from '../../lib/theme.ts'
import { player, useCurrentTrack, usePlayer } from '../app.ts'
import { PlayGlyph } from './parts.tsx'
import { useFrames } from './useFrames.ts'

// The small player that floats at the bottom of every screen while a song is
// loaded: thick glass in the colors of the song's release. Tapping its left
// part opens the Now Playing screen.
export default function MiniPlayer({ onOpen }: { onOpen: () => void }) {
  const track = useCurrentTrack()
  const status = usePlayer((state) => state.status)
  const message = usePlayer((state) => state.message)
  const jumps = usePlayer((state) => state.jumps)
  const covers = useMediaLinks([track?.coverPath])
  const line = useRef<HTMLDivElement>(null)

  useFrames(
    () => {
      const { time, duration } = player.position()
      if (line.current) line.current.style.transform = `scaleX(${duration > 0 ? Math.min(time / duration, 1).toFixed(4) : 0})`
    },
    status === 'playing' || status === 'loading',
    [track?.versionId, status, jumps],
  )

  if (!track) return null
  const busy = status === 'playing' || status === 'loading'

  return (
    <aside
      aria-label="Player"
      style={themeVariables(track.theme)}
      className="pointer-events-none fixed inset-x-0 z-30 flex justify-center px-3"
      // Clear of the phone's own bar at the bottom, and of the admin's menu when that is there.
      data-mini-player=""
    >
      <div className="glass-thick fade-in pointer-events-auto relative flex w-full max-w-xl items-center gap-1 overflow-hidden rounded-[1.35rem] p-1.5 text-ink">
        <button type="button" onClick={onOpen} aria-label="Open the player" className="react react-soft flex min-w-0 flex-1 items-center gap-3 rounded-2xl p-1 text-left">
          <Cover src={track.coverPath ? covers.get(track.coverPath) : undefined} eager className="h-11 w-11 shrink-0" />
          <span className="flex min-w-0 flex-col">
            <span className="truncate text-[0.95rem] leading-tight font-semibold" dir="auto">
              {track.title}
            </span>
            {status === 'failed' && message ? (
              <span role="alert" className="truncate text-sm leading-tight text-ink">
                {message}
              </span>
            ) : (
              <span className="truncate text-sm leading-tight text-muted" dir="auto">
                {track.features.length > 0 ? `feat. ${track.features.join(', ')}` : track.releaseTitle}
              </span>
            )}
          </span>
        </button>
        <button type="button" onClick={() => player.toggle()} aria-label={busy ? 'Pause' : 'Play'} className="react flex h-11 w-11 shrink-0 items-center justify-center rounded-full">
          <PlayGlyph status={status} size={26} />
        </button>
        <button type="button" onClick={() => player.next()} aria-label="Next song" className="react mr-0.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-full">
          <NextIcon size={26} />
        </button>
        {/* How far the song is: a hairline along the bottom edge. */}
        <div aria-hidden="true" className="absolute inset-x-5 bottom-0 h-[2px] overflow-hidden rounded-full bg-ink/15">
          <div ref={line} className="h-full origin-left bg-ink/80" style={{ transform: 'scaleX(0)' }} />
        </div>
      </div>
    </aside>
  )
}
