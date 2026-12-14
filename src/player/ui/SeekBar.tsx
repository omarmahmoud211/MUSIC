import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { barCount, barLeft, WAVE_BAR, waveBars } from '../../lib/waveform.ts'
import { player, useCurrentTrack, usePlayer } from '../app.ts'
import { clock } from '../clock.ts'
import { useFrames } from './useFrames.ts'

const STEP_SECONDS = 5
// How tall the waveform is, in pixels (the box is Tailwind's h-12).
const WAVE_HEIGHT = 48

// The waveform as a drawing: one rounded bar per stretch of the song,
// standing around the middle line. It takes the color of the words around it.
function Wave({ bars, width }: { bars: readonly number[]; width: number }) {
  return (
    <svg viewBox={`0 0 ${width} ${WAVE_HEIGHT}`} width="100%" height="100%" preserveAspectRatio="none" fill="currentColor" aria-hidden="true" focusable="false" className="block">
      {bars.map((bar, index) => {
        const tall = Math.max(bar * WAVE_HEIGHT, WAVE_BAR)
        return <rect key={index} x={barLeft(index, bars.length, width)} y={(WAVE_HEIGHT - tall) / 2} width={WAVE_BAR} height={tall} rx={WAVE_BAR / 2} />
      })}
    </svg>
  )
}

// The time bar of the Now Playing screen: drag it, tap it, or use the arrow
// keys. It moves smoothly because it reads the sound itself before every
// repaint and writes straight to the page.
//
// With the song's `peaks` (from its analysis file) it is the waveform of the
// song: the part already played is bright, the rest is dim. Without them it
// is a plain line.
export default function SeekBar({ peaks = null }: { peaks?: Uint8Array | null }) {
  const track = useCurrentTrack()
  const moving = usePlayer((state) => state.status === 'playing' || state.status === 'loading')
  const jumps = usePlayer((state) => state.jumps)
  const bar = useRef<HTMLDivElement>(null)
  const elapsed = useRef<HTMLSpanElement>(null)
  const left = useRef<HTMLSpanElement>(null)
  // The place under the finger while the bar is held, in seconds.
  const held = useRef<number | null>(null)
  const shown = useRef('')
  // The waveform has as many bars as fit across the bar's box.
  const [width, setWidth] = useState(0)
  useEffect(() => {
    const box = bar.current
    if (!box) return
    const measure = () => setWidth(Math.round(box.clientWidth))
    measure()
    const watcher = new ResizeObserver(measure)
    watcher.observe(box)
    return () => watcher.disconnect()
  }, [])
  const bars = useMemo(() => (peaks && width > 0 ? waveBars(peaks, barCount(width, peaks.length)) : null), [peaks, width])

  const draw = () => {
    const box = bar.current
    if (!box) return
    const { time, duration } = player.position()
    const at = held.current ?? time
    box.style.setProperty('--part', duration > 0 ? Math.min(Math.max(at / duration, 0), 1).toFixed(4) : '0')
    // The numbers change once a second; the page is only touched then.
    const text = `${clock(at)}/${clock(Math.max(duration - at, 0))}`
    if (text === shown.current) return
    shown.current = text
    if (elapsed.current) elapsed.current.textContent = clock(at)
    if (left.current) left.current.textContent = `-${clock(Math.max(duration - at, 0))}`
    box.setAttribute('aria-valuenow', String(Math.floor(at)))
    box.setAttribute('aria-valuemax', String(Math.floor(duration)))
    box.setAttribute('aria-valuetext', `${clock(at)} of ${clock(duration)}`)
  }
  useFrames(draw, moving, [track?.versionId, jumps])

  const secondsAt = (event: PointerEvent<HTMLDivElement>): number => {
    const box = event.currentTarget.getBoundingClientRect()
    const part = box.width > 0 ? Math.min(Math.max((event.clientX - box.left) / box.width, 0), 1) : 0
    return part * player.position().duration
  }
  const hold = (event: PointerEvent<HTMLDivElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId)
    event.currentTarget.setAttribute('data-held', '')
    held.current = secondsAt(event)
    draw()
  }
  const drag = (event: PointerEvent<HTMLDivElement>) => {
    if (held.current === null) return
    held.current = secondsAt(event)
    draw()
  }
  const release = (event: PointerEvent<HTMLDivElement>, go: boolean) => {
    if (held.current === null) return
    const to = held.current
    held.current = null
    event.currentTarget.removeAttribute('data-held')
    if (go) player.seek(to)
    draw()
  }
  const keys = (event: KeyboardEvent<HTMLDivElement>) => {
    const { time, duration } = player.position()
    const to =
      event.key === 'ArrowRight' || event.key === 'ArrowUp'
        ? time + STEP_SECONDS
        : event.key === 'ArrowLeft' || event.key === 'ArrowDown'
          ? time - STEP_SECONDS
          : event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? duration
              : null
    if (to === null) return
    event.preventDefault()
    player.seek(to)
    draw()
  }

  return (
    <div className="flex flex-col gap-1.5">
      <div
        ref={bar}
        role="slider"
        tabIndex={0}
        aria-label="Place in the song"
        aria-valuemin={0}
        aria-valuemax={0}
        aria-valuenow={0}
        onPointerDown={hold}
        onPointerMove={drag}
        onPointerUp={(event) => release(event, true)}
        onPointerCancel={(event) => release(event, false)}
        onKeyDown={keys}
        data-wave={bars ? bars.length : undefined}
        className={`seek flex items-center ${bars ? 'h-12' : 'h-7'}`}
      >
        {bars ? (
          <div className="wave relative h-full w-full">
            <div className="wave-rest h-full">
              <Wave bars={bars} width={width} />
            </div>
            <div className="wave-played absolute inset-0">
              <Wave bars={bars} width={width} />
            </div>
          </div>
        ) : (
          <div className="seek-track w-full">
            <div className="seek-fill" />
          </div>
        )}
      </div>
      <div className="flex justify-between text-xs text-muted tabular-nums">
        <span ref={elapsed}>0:00</span>
        <span ref={left}>-0:00</span>
      </div>
    </div>
  )
}
