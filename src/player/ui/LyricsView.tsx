import { Fragment, useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { directionOf, hitTime, isSynced, lineAt, momentDue, type LyricEffect, type LyricLine } from '../../lib/lyrics.ts'
import { player, usePlayer } from '../app.ts'
import { useFrames } from './useFrames.ts'
import { useReducedMotion } from './useReducedMotion.ts'

// How long the view is left alone after the listener scrolled it by hand,
// and after they opened a note.
const HANDS_OFF_MS = 4000
const READING_MS = 9000
// Two flashes never come closer together than this.
const FLASH_GAP_MS = 450

// What the screen does for a Shake: a third of a second, a little enlarged
// so that its edges never show what lies under it.
const SHAKE = [
  { transform: 'translate(0, 0) scale(1)' },
  { transform: 'translate(-7px, 3px) scale(1.04)' },
  { transform: 'translate(6px, -4px) scale(1.04)' },
  { transform: 'translate(-5px, -2px) scale(1.04)' },
  { transform: 'translate(4px, 3px) scale(1.04)' },
  { transform: 'translate(-2px, 1px) scale(1.02)' },
  { transform: 'translate(0, 0) scale(1)' },
]

// The words of the song on the Now Playing screen.
//
// With times: the line being sung is bright and a little bigger, the lines
// before it dim, the view follows the song, and a tap on a line jumps there.
// Without times: the plain words, to scroll through.
//
// A line can carry a moment, which plays as the line starts: Hit lands the
// line large over the whole screen, Glow puts a bloom around it, Shake shakes
// the screen, Flash pulses the accent color. A line with a note from the
// artist shows a small dot; a tap on the dot opens the note under the line.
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
  const calm = useReducedMotion()
  const [current, setCurrent] = useState(-1)
  const shown = useRef(-1)
  const box = useRef<HTMLDivElement>(null)
  const handsOffUntil = useRef(0)
  // The whole Now Playing screen: moments play over all of it.
  const [screen, setScreen] = useState<HTMLElement | null>(null)
  const root = useCallback((element: HTMLDivElement | null) => setScreen(element ? (element.closest<HTMLElement>('[role="dialog"]') ?? document.body) : null), [])
  // The Hit and the Flash that are on, if any. `run` makes each one new.
  const [hit, setHit] = useState<{ lines: LyricLine[]; line: number; ms: number; run: number } | null>(null)
  const [flash, setFlash] = useState(0)
  const runs = useRef(0)
  const lastFlash = useRef(0)
  // The line whose note is open. It belongs to these lines: another song has none open.
  const [note, setNote] = useState<{ lines: LyricLine[]; line: number } | null>(null)
  const open = note && note.lines === lines ? note.line : -1

  const play = (effect: LyricEffect, at: number) => {
    if (box.current) box.current.dataset.lastMoment = `${effect}:${at}`
    runs.current += 1
    if (effect === 'hit') setHit({ lines, line: at, ms: hitTime(lines, at), run: runs.current })
    // With less motion nothing shakes and nothing flashes.
    if (calm) return
    if (effect === 'shake') screen?.animate(SHAKE, { duration: 300, easing: 'linear' })
    if (effect === 'flash' && performance.now() - lastFlash.current >= FLASH_GAP_MS) {
      lastFlash.current = performance.now()
      setFlash(runs.current)
    }
  }

  useFrames(
    () => {
      if (!synced) return
      const time = player.position().time
      const at = lineAt(lines, time)
      if (at === shown.current) return
      shown.current = at
      setCurrent(at)
      const effect = moving ? momentDue(lines, at, time) : null
      if (effect) play(effect, at)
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
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    view.scrollTo({ top: line.offsetTop - view.clientHeight / 2 + line.offsetHeight / 2, behavior: still ? 'auto' : 'smooth' })
  }, [current])

  const handsOff = () => {
    handsOffUntil.current = Math.max(handsOffUntil.current, performance.now() + HANDS_OFF_MS)
  }
  const toggleNote = (index: number) => {
    if (open === index) {
      setNote(null)
      return
    }
    // The view stays put for a while, so the note can be read.
    handsOffUntil.current = performance.now() + READING_MS
    setNote({ lines, line: index })
  }

  const hitLine = hit && hit.lines === lines ? lines[hit.line] : null

  return (
    <div ref={root} className="h-full w-full [container-type:size]">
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
          const way = directionOf(line.text)
          const side = way === 'rtl' ? 'origin-right' : 'origin-left'
          const on = synced && index === current
          const words = synced ? (
            <button
              type="button"
              dir="auto"
              data-line={index}
              data-effect={line.effect}
              aria-current={on ? 'true' : undefined}
              onClick={() => {
                if (line.t === null) return
                handsOffUntil.current = 0
                player.seek(line.t)
                player.play()
              }}
              className={`block w-full min-w-0 flex-1 text-start leading-tight font-bold ${big ? 'py-3.5 text-[clamp(1.9rem,3.7vw,3.4rem)]' : 'py-2 text-[1.65rem]'} transition-[opacity,scale] duration-500 ease-out motion-reduce:transition-none ${side} ${
                on ? 'scale-[1.05] opacity-100 motion-reduce:scale-100' : index < current ? 'opacity-30' : 'opacity-55'
              } ${on && line.effect === 'glow' ? 'moment-glow' : ''}`}
            >
              {line.text}
            </button>
          ) : (
            <p dir="auto" className={`min-w-0 flex-1 leading-snug font-semibold text-ink/90 ${big ? 'py-2.5 text-[clamp(1.5rem,2.6vw,2.4rem)]' : 'py-1.5 text-xl'}`}>
              {line.text}
            </p>
          )
          if (!line.note) return <Fragment key={index}>{words}</Fragment>
          return (
            <Fragment key={index}>
              {/* The dot stands at the end of the line: on the left for Arabic. */}
              <div dir={way} className="flex items-start gap-1">
                {words}
                <button
                  type="button"
                  data-note-dot={index}
                  aria-label="A note on this line"
                  aria-expanded={open === index}
                  onClick={() => toggleNote(index)}
                  className={`react relative z-10 flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${big ? 'mt-5' : synced ? 'mt-1.5' : 'mt-0.5'}`}
                >
                  <span className={`h-2.5 w-2.5 rounded-full bg-accent shadow-[0_0_12px_var(--accent)] transition-transform duration-200 motion-reduce:transition-none ${open === index ? 'scale-150' : ''}`} />
                </button>
              </div>
              {open === index && (
                <p role="note" data-line-note={index} dir="auto" className={`glass fade-in mt-1 mb-3 rounded-2xl px-4 py-3 leading-snug font-medium break-words whitespace-pre-line text-ink ${big ? 'max-w-2xl text-xl' : 'text-base'}`}>
                  {line.note}
                </p>
              )}
            </Fragment>
          )
        })}
        <div aria-hidden="true" className={synced ? 'h-[45cqh]' : 'h-[20cqh]'} />
      </div>

      {screen &&
        hit &&
        hitLine &&
        createPortal(
          <div
            key={hit.run}
            aria-hidden="true"
            data-moment="hit"
            style={{ animationDuration: `${hit.ms}ms` }}
            onAnimationEnd={(event) => {
              if (event.target === event.currentTarget) setHit(null)
            }}
            className="moment-hit pointer-events-none absolute inset-0 z-30 flex items-center justify-center overflow-clip px-6"
          >
            <p dir="auto" style={{ animationDuration: `${hit.ms}ms` }} className="moment-hit-line max-w-5xl text-center text-[clamp(2.6rem,12vw,7.5rem)] leading-[1.03] font-extrabold tracking-tight break-words text-ink">
              {hitLine.text}
            </p>
          </div>,
          screen,
        )}
      {screen &&
        flash > 0 &&
        createPortal(<div key={flash} aria-hidden="true" data-moment="flash" onAnimationEnd={() => setFlash(0)} className="moment-flash pointer-events-none absolute inset-0 z-30 bg-accent" />, screen)}
    </div>
  )
}
