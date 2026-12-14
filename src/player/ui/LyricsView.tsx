import { useEffect, useRef, useState } from 'react'
import { directionOf, isSynced, lineAt, type LyricLine } from '../../lib/lyrics.ts'
import { player, usePlayer } from '../app.ts'
import { useFrames } from './useFrames.ts'

// How long the view is left alone after the listener scrolled it by hand.
const HANDS_OFF_MS = 4000

// The words of the song on the Now Playing screen.
//
// With times: the line being sung is bright and a little bigger, the lines
// before it dim, the view follows the song, and a tap on a line jumps there.
// Without times: the plain words, to scroll through.
//
// Every line reads from its own side (Arabic from the right, English from the
// left) and moves as a whole: letters are never animated one by one, which
// would break Arabic's joined letters.
//
// `big` is for immersive mode: the same words, sized for a laptop across a room.
export default function LyricsView({ lines, big = false }: { lines: LyricLine[]; big?: boolean }) {
  const synced = isSynced(lines)
  const moving = usePlayer((state) => state.status === 'playing' || state.status === 'loading')
  const jumps = usePlayer((state) => state.jumps)
  const [current, setCurrent] = useState(-1)
  const shown = useRef(-1)
  const box = useRef<HTMLDivElement>(null)
  const handsOffUntil = useRef(0)

  useFrames(
    () => {
      if (!synced) return
      const at = lineAt(lines, player.position().time)
      if (at === shown.current) return
      shown.current = at
      setCurrent(at)
    },
    moving && synced,
    [lines, jumps],
  )

  // The view follows the song: the line being sung sits in the middle.
  useEffect(() => {
    const view = box.current
    if (!view || current < 0 || performance.now() < handsOffUntil.current) return
    const line = view.querySelector<HTMLElement>(`[data-line="${current}"]`)
    if (!line) return
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    view.scrollTo({ top: line.offsetTop - view.clientHeight / 2 + line.offsetHeight / 2, behavior: calm ? 'auto' : 'smooth' })
  }, [current])

  const handsOff = () => {
    handsOffUntil.current = performance.now() + HANDS_OFF_MS
  }

  return (
    <div className="h-full w-full [container-type:size]">
      <div
        ref={box}
        role="group"
        aria-label="Lyrics"
        data-synced={synced}
        data-big={big ? '' : undefined}
        onWheel={handsOff}
        onTouchMove={handsOff}
        className="relative h-full overflow-y-auto overscroll-contain [scrollbar-width:none] [mask-image:linear-gradient(to_bottom,transparent,black_14%,black_82%,transparent)]"
      >
        <div aria-hidden="true" className={synced ? 'h-[40cqh]' : 'h-[12cqh]'} />
        {lines.map((line, index) => {
          if (line.text === '') return <div key={index} aria-hidden="true" className="h-7" />
          const side = directionOf(line.text) === 'rtl' ? 'origin-right' : 'origin-left'
          if (!synced) {
            return (
              <p key={index} dir="auto" className={`leading-snug font-semibold text-ink/90 ${big ? 'py-2.5 text-[clamp(1.5rem,2.6vw,2.4rem)]' : 'py-1.5 text-xl'}`}>
                {line.text}
              </p>
            )
          }
          const on = index === current
          return (
            <button
              key={index}
              type="button"
              dir="auto"
              data-line={index}
              aria-current={on ? 'true' : undefined}
              onClick={() => {
                if (line.t === null) return
                handsOffUntil.current = 0
                player.seek(line.t)
                player.play()
              }}
              className={`block w-full text-start leading-tight font-bold ${big ? 'py-3.5 text-[clamp(1.9rem,3.7vw,3.4rem)]' : 'py-2 text-[1.65rem]'} transition-[opacity,scale] duration-500 ease-out motion-reduce:transition-none ${side} ${
                on ? 'scale-[1.05] opacity-100 motion-reduce:scale-100' : index < current ? 'opacity-30' : 'opacity-55'
              }`}
            >
              {line.text}
            </button>
          )
        })}
        <div aria-hidden="true" className={synced ? 'h-[45cqh]' : 'h-[20cqh]'} />
      </div>
    </div>
  )
}
