import { useEffect, useRef, type RefObject } from 'react'
import Cover from '../../components/Cover.tsx'
import { CollapseIcon, NextIcon, PreviousIcon } from '../../components/icons.tsx'
import type { LyricLine } from '../../lib/lyrics.ts'
import { player, usePlayer } from '../app.ts'
import type { PlayerTrack } from '../player.ts'
import LyricsView from './LyricsView.tsx'
import { PlayGlyph } from './parts.tsx'
import SeekBar from './SeekBar.tsx'
import { useIdle } from './useIdle.ts'
import { useWakeLock } from './useWakeLock.ts'

// Immersive mode: the words of the song, big, over its visuals, on the whole
// screen. Made for a laptop on a table. The few controls fade away after three
// seconds without a move of the mouse, a tap or a key, and come back with the
// next one.
//
// It is the front of the Now Playing screen while it is on: the backdrop
// behind it (video, visualizer or colors) stays the same one.

const CONTROLS_STAY_MS = 3000
const STEP_SECONDS = 5

export default function Immersive({
  track,
  lyrics,
  peaks,
  coverSrc,
  videoOn,
  screen,
  onLeave,
}: {
  track: PlayerTrack
  lyrics: LyricLine[]
  peaks: Uint8Array | null
  coverSrc: string | undefined
  // The song's loop video is the backdrop, so the cover stays small.
  videoOn: boolean
  // The Now Playing screen as a whole: it is what fills the screen.
  screen: RefObject<HTMLDivElement | null>
  onLeave: () => void
}) {
  const status = usePlayer((state) => state.status)
  const busy = status === 'playing' || status === 'loading'
  const { idle, wake } = useIdle(CONTROLS_STAY_MS)
  const leaveButton = useRef<HTMLButtonElement>(null)
  const leave = useRef(onLeave)
  useEffect(() => {
    leave.current = onLeave
  })
  // A laptop left alone would dim its screen in the middle of a song.
  useWakeLock(status === 'playing')

  // The real full screen, where the browser has one and allows it. Without
  // it (an iPhone, say) the screen still fills the window. Leaving the full
  // screen the browser's own way (Escape) leaves immersive mode too.
  useEffect(() => {
    const root = screen.current
    if (!root) return
    let entered = false
    const changed = () => {
      if (document.fullscreenElement === root) entered = true
      else if (entered) leave.current()
    }
    document.addEventListener('fullscreenchange', changed)
    try {
      void root.requestFullscreen?.({ navigationUI: 'hide' })?.catch(() => undefined)
    } catch {
      // No full screen here.
    }
    return () => {
      document.removeEventListener('fullscreenchange', changed)
      if (document.fullscreenElement === root) void document.exitFullscreen().catch(() => undefined)
    }
  }, [screen])

  // Keys: Escape leaves, Space plays and pauses, the arrows jump five seconds.
  useEffect(() => {
    leaveButton.current?.focus({ preventScroll: true })
    const key = (event: KeyboardEvent) => {
      wake()
      if (event.key === 'Escape') {
        // Only immersive mode closes, not the player under it.
        event.stopPropagation()
        leave.current()
        return
      }
      if (event.altKey || event.ctrlKey || event.metaKey) return
      const target = event.target instanceof Element ? event.target : null
      const onSlider = Boolean(target?.closest('[role="slider"]'))
      if (event.key === ' ' && !target?.closest('button, a, [role="slider"]')) {
        event.preventDefault()
        player.toggle()
      } else if ((event.key === 'ArrowRight' || event.key === 'ArrowLeft') && !onSlider) {
        event.preventDefault()
        const { time, duration } = player.position()
        player.seek(Math.min(Math.max(time + (event.key === 'ArrowRight' ? STEP_SECONDS : -STEP_SECONDS), 0), duration))
      }
    }
    document.addEventListener('keydown', key, true)
    return () => document.removeEventListener('keydown', key, true)
  }, [wake])

  const hasLyrics = lyrics.length > 0
  const controls = `transition-opacity duration-500 motion-reduce:transition-none ${idle ? 'pointer-events-none opacity-0' : 'opacity-100'}`
  const round = 'react flex items-center justify-center rounded-full'

  return (
    <div data-immersive="" data-idle={idle ? '' : undefined} onPointerMove={wake} onPointerDown={wake} className={`fade-in absolute inset-0 flex flex-col ${idle ? 'cursor-none' : ''}`}>
      <div data-immersive-controls="" className={`flex justify-end px-6 pt-[max(1.25rem,env(safe-area-inset-top))] md:px-10 ${controls}`}>
        <button ref={leaveButton} type="button" onClick={onLeave} aria-label="Leave immersive mode" className={`${round} glass h-11 w-11`}>
          <CollapseIcon size={22} />
        </button>
      </div>

      <div className="min-h-0 flex-1 px-6 py-4 md:px-[7vw]">
        {hasLyrics ? (
          <div className="mx-auto h-full w-full max-w-5xl">
            <LyricsView key={track.versionId} lines={lyrics} big />
          </div>
        ) : (
          !videoOn && (
            <div className="flex h-full items-center justify-center [container-type:size]">
              <div style={{ width: 'min(86cqw, 86cqh, 34rem)' }} className={`aspect-square transition-transform duration-500 ease-[cubic-bezier(0.2,0.9,0.3,1.3)] motion-reduce:transition-none ${busy ? 'scale-100' : 'scale-[0.9]'}`}>
                <Cover src={coverSrc} alt={`The cover of ${track.releaseTitle}`} eager className="h-full w-full rounded-3xl shadow-[0_40px_90px_-24px_rgb(0_0_0/0.8)]" />
              </div>
            </div>
          )
        )}
      </div>

      <div data-immersive-controls="" className={`bg-gradient-to-t from-black/60 to-transparent px-6 pt-10 pb-[max(1.5rem,env(safe-area-inset-bottom))] md:px-10 ${controls}`}>
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-4 md:flex-row md:items-center md:gap-8">
          <div className="flex min-w-0 items-center gap-3 md:w-64 md:shrink-0">
            {(hasLyrics || videoOn) && <Cover src={coverSrc} alt="" className="h-12 w-12 shrink-0 rounded-lg" />}
            <div className="min-w-0">
              <h1 className="truncate text-lg leading-tight font-bold" dir="auto">
                {track.title}
              </h1>
              <p className="truncate text-sm text-muted" dir="auto">
                {track.features.length > 0 ? `feat. ${track.features.join(', ')}` : track.releaseTitle}
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center justify-center gap-2">
            <button type="button" onClick={() => player.previous()} aria-label="Previous song" className={`${round} h-12 w-12`}>
              <PreviousIcon size={28} />
            </button>
            <button type="button" onClick={() => player.toggle()} aria-label={busy ? 'Pause' : 'Play'} className={`${round} metal h-14 w-14`}>
              <PlayGlyph status={status} size={26} />
            </button>
            <button type="button" onClick={() => player.next()} aria-label="Next song" className={`${round} h-12 w-12`}>
              <NextIcon size={28} />
            </button>
          </div>
          <div className="min-w-0 flex-1">
            <SeekBar peaks={peaks} />
          </div>
        </div>
      </div>
    </div>
  )
}
