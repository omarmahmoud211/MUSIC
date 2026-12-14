import { useEffect, useRef, useState } from 'react'
import { ErrorNote } from '../../components/form.tsx'
import {
  clearFrom,
  clearTime,
  effectLabel,
  lastTimed,
  LINE_NOTE_MAX,
  lineAt,
  LYRIC_EFFECTS,
  nextToTime,
  nudge,
  NUDGE_SECONDS,
  outOfOrder,
  setEffect,
  setNote,
  setTime,
  shiftAll,
  stamp,
  type LyricEffect,
  type LyricLine,
} from '../../lib/lyrics.ts'
import { player, useCurrentTrack, usePlayer } from '../../player/app.ts'
import type { PlayerTrack } from '../../player/player.ts'
import SeekBar from '../../player/ui/SeekBar.tsx'
import { useFrames } from '../../player/ui/useFrames.ts'
import { card, Chip, quietButton } from '../parts.tsx'
import type { LyricsEditor } from './useLyricsEditor.ts'

// The tap-along timing tool. The song plays; a tap (or the Space key) at the
// start of each line gives that line its time. A tap can be taken back, one
// line can be moved a tenth of a second, all lines can be moved together, and
// the timing can be done again from any line on.
//
// A line that is opened here can also be given a moment (an effect that plays
// on the friend's screen as the line starts) and a note friends can open.
//
// The song plays through the app's one player, so the sound, the time bar and
// the lock screen behave exactly as they do for a friend.

// How far before a line the song goes back when that line is timed again.
const HEAD_START_SECONDS = 3
const BACK_SECONDS = 5

const smallButton = 'rounded-full bg-neutral-800 px-3 py-1.5 text-sm font-medium text-neutral-100 disabled:opacity-40'

export default function LyricsTiming({ editor, track }: { editor: LyricsEditor; track: PlayerTrack }) {
  const { lines, update } = editor
  const current = useCurrentTrack()
  const status = usePlayer((state) => state.status)
  const message = usePlayer((state) => state.message)
  const jumps = usePlayer((state) => state.jumps)
  // True when the player holds this song (and not something a friend's screen started).
  const loaded = current?.versionId === track.versionId
  const playing = loaded && status === 'playing'
  const busy = loaded && (status === 'playing' || status === 'loading')

  const [selected, setSelected] = useState<number | null>(null)
  const [on, setOn] = useState(-1)
  const [amount, setAmount] = useState('')
  const shownOn = useRef(-1)
  const shownClock = useRef('')
  const clockBox = useRef<HTMLSpanElement>(null)
  const list = useRef<HTMLOListElement>(null)

  const next = nextToTime(lines)
  const last = lastTimed(lines)
  const wrong = outOfOrder(lines)
  const after = next < 0 ? -1 : lines.findIndex((line, index) => index > next && line.text !== '')

  // The clock and the line being sung, read from the sound before every repaint.
  useFrames(
    () => {
      const time = loaded ? player.position().time : 0
      const text = stamp(time)
      if (text !== shownClock.current) {
        shownClock.current = text
        if (clockBox.current) clockBox.current.textContent = text
      }
      const at = loaded ? lineAt(lines, time) : -1
      if (at === shownOn.current) return
      shownOn.current = at
      setOn(at)
    },
    busy,
    [lines, jumps, loaded],
  )

  // The line to tap next stays in view.
  useEffect(() => {
    if (next < 0) return
    list.current?.querySelector(`[data-line="${next}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [next])

  const start = () => {
    if (loaded) player.play()
    else player.playQueue([track], { index: 0, shuffle: false })
  }

  // Moves the song without changing whether it plays.
  const goTo = (seconds: number) => {
    if (loaded) player.seek(Math.max(0, seconds))
  }

  const playFrom = (seconds: number) => {
    if (loaded && status !== 'failed') {
      player.seek(seconds)
      player.play()
      return
    }
    player.playQueue([track], { index: 0, shuffle: false })
    // The song has to be there before it can be moved.
    const stop = player.store.subscribe((state) => {
      if (state.status === 'loading') return
      stop()
      if (state.status === 'playing' && state.queue[state.index]?.versionId === track.versionId) player.seek(seconds)
    })
  }

  const tap = () => {
    if (!busy) {
      start()
      return
    }
    if (!playing) return
    if (next < 0) {
      player.pause()
      return
    }
    const time = player.position().time
    update((now) => {
      const at = nextToTime(now)
      return at < 0 ? now : setTime(now, at, time)
    })
  }

  const undo = () => {
    if (last < 0) return
    const was = lines[last].t ?? 0
    update((now) => {
      const at = lastTimed(now)
      return at < 0 ? now : clearTime(now, at)
    })
    goTo(was - HEAD_START_SECONDS)
  }

  const timeAgainFrom = (index: number) => {
    const was = lines[index].t
    update((now) => clearFrom(now, index))
    setSelected(null)
    if (was !== null) goTo(was - HEAD_START_SECONDS)
  }

  const moveAll = (by: number) => {
    if (Number.isFinite(by) && by !== 0) update((now) => shiftAll(now, by))
  }

  // Space taps, wherever the pointer is (but not while typing in a box).
  const latestTap = useRef(tap)
  useEffect(() => {
    latestTap.current = tap
  })
  useEffect(() => {
    const typing = (target: EventTarget | null) => target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))
    const down = (event: KeyboardEvent) => {
      if (event.code !== 'Space' || typing(event.target) || event.ctrlKey || event.metaKey || event.altKey) return
      // Otherwise the page scrolls, or the button that has the focus is pressed.
      event.preventDefault()
      if (!event.repeat) latestTap.current()
    }
    const up = (event: KeyboardEvent) => {
      if (event.code === 'Space' && !typing(event.target)) event.preventDefault()
    }
    window.addEventListener('keydown', down, true)
    window.addEventListener('keyup', up, true)
    return () => {
      window.removeEventListener('keydown', down, true)
      window.removeEventListener('keyup', up, true)
    }
  }, [])

  return (
    <div className="flex flex-col gap-4">
      <div className={`sticky top-2 z-10 flex flex-col gap-3 !bg-neutral-900 shadow-[0_12px_30px_-12px_rgb(0_0_0/0.9)] ${card}`}>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => (busy ? player.pause() : start())} className={quietButton}>
            {busy ? 'Pause' : 'Play'}
          </button>
          <button type="button" onClick={() => goTo(player.position().time - BACK_SECONDS)} disabled={!loaded} className={quietButton}>
            Back 5 s
          </button>
          <button type="button" onClick={undo} disabled={last < 0} className={quietButton}>
            Undo
          </button>
          <span ref={clockBox} aria-label="Place in the song" className="ml-auto text-lg font-semibold tabular-nums">
            0:00.0
          </span>
        </div>
        {loaded && <SeekBar />}
        {loaded && status === 'failed' && message && <ErrorNote>{message}</ErrorNote>}

        {next >= 0 ? (
          <button
            type="button"
            data-tap=""
            onClick={tap}
            className="flex min-h-28 flex-col items-center justify-center gap-1 rounded-2xl bg-emerald-500 px-4 py-4 text-center text-black transition-transform active:scale-[0.98] motion-reduce:transition-none"
          >
            <span className="text-sm font-medium">{busy ? 'Tap when this line starts' : 'Play the song, then tap when this line starts'}</span>
            <span dir="auto" className="text-xl leading-snug font-bold">
              {lines[next].text}
            </span>
            {after >= 0 && (
              <span dir="auto" className="text-sm opacity-70">
                {lines[after].text}
              </span>
            )}
          </button>
        ) : (
          <p role="status" className="rounded-2xl bg-emerald-500/15 px-4 py-4 text-center text-emerald-200">
            Every line has a time. Play the song and watch the words follow it.
          </p>
        )}
        <p className="text-sm text-neutral-400">On a computer, the Space key taps too. Undo takes the last tap back.</p>
      </div>

      <ol ref={list} aria-label="Lines" className="flex flex-col">
        {lines.map((line, index) =>
          line.text === '' ? (
            <li key={index} aria-hidden="true" className="h-4" />
          ) : (
            <li key={index} data-line={index} className={`scroll-mt-[24rem] scroll-mb-32 rounded-xl ${on === index ? 'bg-emerald-500/15' : selected === index ? 'bg-neutral-900' : ''}`}>
              <button
                type="button"
                onClick={() => setSelected(selected === index ? null : index)}
                aria-expanded={selected === index}
                aria-current={on === index ? 'true' : undefined}
                className="flex w-full items-baseline gap-3 px-3 py-2.5 text-start"
              >
                <span data-time="" className={`w-14 shrink-0 text-sm tabular-nums ${line.t === null ? 'text-neutral-600' : 'text-neutral-300'}`}>
                  {line.t === null ? '-:--.-' : stamp(line.t)}
                </span>
                <span dir="auto" className={`min-w-0 flex-1 text-start ${line.t === null && index !== next ? 'text-neutral-400' : ''}`}>
                  {line.text}
                </span>
                {line.effect && <Chip tone="grey">{effectLabel(line.effect)}</Chip>}
                {line.note?.trim() && <Chip tone="grey">Note</Chip>}
                {index === next && <Chip tone="green">Next</Chip>}
                {wrong.includes(index) && <Chip tone="amber">Before the line above</Chip>}
              </button>
              {selected === index && (
                <div className="flex flex-wrap gap-2 px-3 pb-3">
                  {line.t !== null && (
                    <>
                      <button type="button" onClick={() => playFrom(line.t ?? 0)} className={smallButton}>
                        Play from here
                      </button>
                      <button type="button" onClick={() => update((now) => nudge(now, index, -NUDGE_SECONDS))} className={smallButton}>
                        0.1 s earlier
                      </button>
                      <button type="button" onClick={() => update((now) => nudge(now, index, NUDGE_SECONDS))} className={smallButton}>
                        0.1 s later
                      </button>
                    </>
                  )}
                  <button type="button" onClick={() => update((now) => setTime(now, index, player.position().time))} disabled={!loaded} className={smallButton}>
                    Set to where the song is
                  </button>
                  {line.t !== null && (
                    <button type="button" onClick={() => timeAgainFrom(index)} className={smallButton}>
                      Time again from here
                    </button>
                  )}
                  <LineExtras line={line} onEffect={(effect) => update((now) => setEffect(now, index, effect))} onNote={(words) => update((now) => setNote(now, index, words))} onDone={() => void editor.flush()} />
                </div>
              )}
            </li>
          ),
        )}
      </ol>

      <section aria-labelledby="move-all-heading" className={`flex flex-col gap-3 ${card}`}>
        <h3 id="move-all-heading" className="font-semibold">
          Move all lines
        </h3>
        <p className="text-sm text-neutral-400">When every line comes a little too soon or too late, move them together.</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => moveAll(-NUDGE_SECONDS)} disabled={last < 0} className={quietButton}>
            All 0.1 s earlier
          </button>
          <button type="button" onClick={() => moveAll(NUDGE_SECONDS)} disabled={last < 0} className={quietButton}>
            All 0.1 s later
          </button>
        </div>
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault()
            moveAll(Number(amount.replace(',', '.')))
            setAmount('')
          }}
        >
          <label className="flex flex-col gap-1.5 text-sm font-medium text-neutral-200">
            By this many seconds
            <input
              name="seconds"
              inputMode="decimal"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              placeholder="-0.5 is earlier, 0.5 is later"
              autoComplete="off"
              className="w-64 max-w-full rounded-xl border border-neutral-700 bg-neutral-900 px-4 py-2.5 text-base text-neutral-50 placeholder:text-neutral-500 focus:border-emerald-400 focus:outline-none"
            />
          </label>
          <button type="submit" disabled={last < 0 || !Number.isFinite(Number(amount.replace(',', '.'))) || Number(amount.replace(',', '.')) === 0} className={quietButton}>
            Move
          </button>
        </form>
      </section>
    </div>
  )
}

// What an opened line can carry besides its time: one moment, and a note.
function LineExtras({ line, onEffect, onNote, onDone }: { line: LyricLine; onEffect: (effect: LyricEffect | null) => void; onNote: (words: string) => void; onDone: () => void }) {
  const picked = LYRIC_EFFECTS.find((effect) => effect.value === line.effect)
  const pill = (on: boolean) => `rounded-full px-3 py-1.5 text-sm font-medium ${on ? 'bg-emerald-400 text-black' : 'bg-neutral-800 text-neutral-100'}`

  return (
    <div data-line-extras="" className="mt-1 flex w-full flex-col gap-3 border-t border-neutral-800 pt-3">
      <div className="flex flex-col gap-2">
        <div role="group" aria-label="Moment" className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-medium text-neutral-200">Moment</span>
          <button type="button" aria-pressed={!picked} onClick={() => onEffect(null)} className={pill(!picked)}>
            None
          </button>
          {LYRIC_EFFECTS.map((effect) => (
            <button key={effect.value} type="button" aria-pressed={line.effect === effect.value} onClick={() => onEffect(effect.value)} className={pill(line.effect === effect.value)}>
              {effect.label}
            </button>
          ))}
        </div>
        <p data-moment-says="" className="text-sm text-neutral-400">
          {picked ? picked.says : 'A moment is an effect on the friend’s screen as this line starts.'}
          {picked && line.t === null ? ' It plays once the line has a time.' : ''}
        </p>
      </div>
      <label className="flex flex-col gap-1.5 text-sm font-medium text-neutral-200">
        Note
        <textarea
          name="line-note"
          dir="auto"
          rows={2}
          maxLength={LINE_NOTE_MAX}
          value={line.note ?? ''}
          onChange={(event) => onNote(event.target.value)}
          onBlur={onDone}
          placeholder="Optional. A few words about this line."
          className="w-full rounded-xl border border-neutral-700 bg-neutral-900 px-4 py-2.5 text-base font-normal text-neutral-50 placeholder:text-neutral-500 focus:border-emerald-400 focus:outline-none"
        />
        <span className="font-normal text-neutral-400">Friends see a small dot on this line and open the note with a tap.</span>
      </label>
    </div>
  )
}
