import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import { PauseIcon, PlayIcon } from '../components/icons.tsx'
import { useMediaLinks } from '../components/useMediaLinks.ts'
import { describeRelease, type LibraryRelease } from '../lib/library.ts'
import { formatFeatures } from '../lib/songs.ts'
import { cardTime, tourCards, type TourContent } from '../lib/tourInfo.ts'
import type { Track } from '../lib/trackRead.ts'
import { player } from '../player/app.ts'
import { useReducedMotion } from '../player/ui/useReducedMotion.ts'
import { useOverlay } from './useOverlay.ts'

// The release tour: a few full-screen cards a friend taps through the first
// time they open a release. The cover is revealed, the artist's note is
// shown, the tracks come in one by one, and the last card starts the music.
// A tap anywhere goes on to the next card; each card also moves on by itself.

// How long the tour takes to fade away.
const LEAVE_MS = 240
// A voice note that has ended leaves the card this much later.
const AFTER_VOICE_MS = 1100
// An intro video that has not shown up by now gives way to the cover.
const INTRO_WAIT_MS = 8000

type Voice = 'idle' | 'playing' | 'paused' | 'ended'

export default function Tour({
  release,
  tracks,
  content,
  onStart,
  onClose,
}: {
  release: LibraryRelease
  tracks: Track[]
  content: TourContent
  // The listener pressed Start listening (called inside the tap, so the music may start).
  onStart: () => void
  // The tour is over and gone.
  onClose: () => void
}) {
  const root = useRef<HTMLDivElement>(null)
  const calm = useReducedMotion()
  const [introFailed, setIntroFailed] = useState(false)
  const cards = useMemo(
    () => tourCards(release.type, { ...content, introVideoPath: introFailed ? null : content.introVideoPath }, tracks.length),
    [release.type, content, introFailed, tracks.length],
  )
  const [at, setAt] = useState(0)
  const index = Math.min(at, cards.length - 1)
  const card = cards[index]
  const [voice, setVoice] = useState<Voice>('idle')
  // How far the intro video is, from 0 to 1.
  const [introShare, setIntroShare] = useState(0)
  const [leaving, setLeaving] = useState(false)
  const links = useMediaLinks([release.coverPath, content.blurPath, content.noteAudioPath, content.introVideoPath])
  const cover = release.coverPath ? links.get(release.coverPath) : undefined
  const blur = content.blurPath ? links.get(content.blurPath) : undefined
  const line = describeRelease(release.type, tracks.length)
  // Whether music was on when the tour began: then nothing here makes a sound by itself.
  const [quiet] = useState(() => player.store.getState().status === 'playing')

  useOverlay(root)

  const leave = () => {
    if (leaving) return
    setLeaving(true)
    setTimeout(onClose, LEAVE_MS)
  }
  const go = (step: 1 | -1) => {
    if (leaving) return
    const to = index + step
    if (to < 0) return
    if (to >= cards.length) {
      // The last card of an EP or album waits for its button.
      if (card !== 'start') leave()
      return
    }
    setVoice('idle')
    setAt(to)
  }
  const start = () => {
    onStart()
    leave()
  }
  // Timers and key presses reach the newest of these.
  const act = useRef({ go, leave })
  useEffect(() => {
    act.current = { go, leave }
  })

  // Each card moves on by itself. While a voice note plays the card waits for it.
  const wait = card === 'note' && voice === 'ended' ? AFTER_VOICE_MS : card === 'note' && voice !== 'idle' ? null : cardTime(card, content.note, tracks.length)
  useEffect(() => {
    if (wait === null || leaving) return
    let timer: ReturnType<typeof setTimeout> | undefined
    // Starts over when the screen comes back, so nothing goes by unseen.
    const arm = () => {
      clearTimeout(timer)
      if (!document.hidden) timer = setTimeout(() => act.current.go(1), wait)
    }
    arm()
    document.addEventListener('visibilitychange', arm)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', arm)
    }
  }, [wait, index, leaving])

  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      const onControl = event.target instanceof Element && event.target.closest('button, a, video[controls]') !== null
      if (event.key === 'Escape') act.current.leave()
      else if (event.key === 'ArrowRight') act.current.go(1)
      else if (event.key === 'ArrowLeft') act.current.go(-1)
      else if ((event.key === ' ' || event.key === 'Enter') && !onControl) act.current.go(1)
      else return
      event.preventDefault()
      event.stopPropagation()
    }
    document.addEventListener('keydown', key, true)
    return () => document.removeEventListener('keydown', key, true)
  }, [])

  const last = index === cards.length - 1

  return createPortal(
    <div
      ref={root}
      role="dialog"
      aria-modal="true"
      aria-label={`The tour of ${release.title}`}
      tabIndex={-1}
      data-tour={card}
      data-tour-cards={cards.join(' ')}
      onClick={(event) => {
        if (event.target instanceof Element && event.target.closest('button, a, video[controls]')) return
        go(1)
      }}
      className={`tour fixed inset-0 z-[60] overflow-clip text-ink outline-none select-none ${leaving ? 'tour-leaving' : ''}`}
    >
      {/* The release color fills the screen. */}
      <div aria-hidden="true" className="tour-fill absolute inset-0" />
      {blur && (
        <div aria-hidden="true" className="absolute inset-0 overflow-hidden opacity-30">
          <img src={blur} alt="" className="tour-ambient h-full w-full scale-125 object-cover blur-3xl" />
        </div>
      )}

      <div key={card} className="tour-card absolute inset-0 pt-[calc(env(safe-area-inset-top)+4rem)] pb-[max(2rem,env(safe-area-inset-bottom))]">
        {card === 'cover' && (
          <div className="flex h-full flex-col items-center justify-center gap-8 px-8 text-center">
            <div className="tour-cover relative aspect-square w-[min(70vw,42vh,24rem)] overflow-hidden rounded-2xl bg-surface shadow-2xl shadow-black/60">
              {blur && <img src={blur} alt="" className="absolute inset-0 h-full w-full scale-110 object-cover blur-xl" />}
              {cover && <img src={cover} alt={`The cover of ${release.title}`} className="fade-in absolute inset-0 h-full w-full object-cover" />}
            </div>
            <div className="flex max-w-full flex-col items-center gap-2">
              <h2 className="tour-title max-w-full text-4xl font-extrabold tracking-tight break-words sm:text-6xl" dir="auto">
                {release.title}
              </h2>
              <p className="tour-line text-lg text-muted">{line}</p>
            </div>
          </div>
        )}

        {card === 'intro' && (
          <Intro
            src={content.introVideoPath ? links.get(content.introVideoPath) : undefined}
            calm={calm}
            quiet={quiet}
            onShare={setIntroShare}
            onEnd={() => go(1)}
            onFail={() => setIntroFailed(true)}
          />
        )}

        {card === 'note' && (
          <div className="mx-auto flex h-full w-full max-w-xl flex-col justify-center gap-7 overflow-y-auto px-7">
            <div className="flex items-center gap-3">
              <span className="h-11 w-11 shrink-0 overflow-hidden rounded-lg bg-surface shadow-lg shadow-black/40">
                {cover && <img src={cover} alt="" className="h-full w-full object-cover" />}
              </span>
              <h2 className="min-w-0 truncate text-sm font-semibold text-muted" dir="auto">
                A note with {release.title}
              </h2>
            </div>
            {content.note && (
              <p data-tour-note="" className={`font-semibold break-words whitespace-pre-line ${noteSize(content.note)}`} dir="auto">
                {content.note}
              </p>
            )}
            {content.noteAudioPath && <VoiceNote src={links.get(content.noteAudioPath)} auto={!quiet} state={voice} onState={setVoice} />}
          </div>
        )}

        {card === 'tracks' && (
          <div className="mx-auto flex h-full w-full max-w-xl flex-col justify-center gap-5 px-7">
            <h2 className="text-2xl font-extrabold tracking-tight break-words" dir="auto">
              {release.title}
            </h2>
            <ol className="flex min-h-0 flex-col overflow-y-auto">
              {tracks.map((track, row) => (
                <li
                  key={track.songId}
                  data-tour-row=""
                  style={{ '--row': row } as CSSProperties}
                  className={`tour-row flex items-baseline gap-4 border-b border-ink/10 last:border-b-0 ${tracks.length > 8 ? 'py-2 text-base' : 'py-3 text-xl'}`}
                >
                  <span className="w-6 shrink-0 text-right text-sm text-muted tabular-nums">{row + 1}</span>
                  <span className="min-w-0 flex-1 break-words" dir="auto">
                    <span className="font-semibold">{track.title}</span>
                    {track.features.length > 0 && <span className="text-muted"> feat. {formatFeatures(track.features)}</span>}
                  </span>
                </li>
              ))}
            </ol>
          </div>
        )}

        {card === 'start' && (
          <div className="flex h-full flex-col items-center justify-center gap-8 px-8 text-center">
            <div className="aspect-square w-[min(52vw,32vh,16rem)] overflow-hidden rounded-2xl bg-surface shadow-2xl shadow-black/60">
              {cover && <img src={cover} alt="" className="h-full w-full object-cover" />}
            </div>
            <div className="flex max-w-full flex-col items-center gap-1">
              <h2 className="max-w-full text-3xl font-extrabold tracking-tight break-words sm:text-4xl" dir="auto">
                {release.title}
              </h2>
              <p className="text-muted">{line}</p>
            </div>
            <button type="button" data-tour-start="" onClick={start} className="react metal flex items-center gap-2 rounded-full py-4 pr-9 pl-7 text-lg font-bold">
              <PlayIcon size={24} />
              Start listening
            </button>
          </div>
        )}
      </div>

      <div className="absolute inset-x-0 top-0 flex items-center gap-4 px-4 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <div aria-hidden="true" className="flex min-w-0 flex-1 gap-1.5">
          {cards.length > 1 &&
            cards.map((name, place) => (
              <span key={name} className="h-[3px] flex-1 overflow-hidden rounded-full bg-ink/25">
                {place < index && <span className="block h-full bg-ink" />}
                {place === index && (
                  <span
                    key={`${wait}`}
                    className={`block h-full origin-left bg-ink ${wait !== null ? 'tour-seg' : ''}`}
                    style={wait !== null ? { animationDuration: `${wait}ms` } : name === 'intro' ? { transform: `scaleX(${introShare})` } : undefined}
                  />
                )}
              </span>
            ))}
        </div>
        <button type="button" data-tour-skip="" onClick={leave} className="react glass shrink-0 rounded-full px-4 py-2 text-sm font-semibold">
          {last ? 'Close' : 'Skip'}
        </button>
      </div>
    </div>,
    document.body,
  )
}

// A long note is set smaller, so that it fits a phone.
function noteSize(note: string): string {
  if (note.length > 320) return 'text-lg leading-relaxed sm:text-xl'
  if (note.length > 140) return 'text-xl leading-snug sm:text-2xl'
  return 'text-2xl leading-snug sm:text-3xl'
}

const clock = (seconds: number): string => {
  const whole = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`
}

// The artist's voice note: a round button and a line that fills as it plays.
// It starts by itself where the device allows; the music stops for it.
function VoiceNote({ src, auto, state, onState }: { src: string | undefined; auto: boolean; state: Voice; onState: (state: Voice) => void }) {
  const sound = useRef<HTMLAudioElement>(null)
  const [time, setTime] = useState(0)
  const [length, setLength] = useState(0)

  useEffect(() => {
    const element = sound.current
    if (!element || !src) return
    if (auto) element.play().catch(() => undefined)
    // A sound that is taken off the page would go on playing.
    return () => element.pause()
  }, [src, auto])

  const playing = state === 'playing'
  const toggle = () => {
    const element = sound.current
    if (!element) return
    if (element.paused) {
      player.pause()
      element.play().catch(() => undefined)
    } else element.pause()
  }

  return (
    <div data-voice-note={state} className="glass flex items-center gap-4 rounded-full py-2 pr-5 pl-2">
      <button
        type="button"
        onClick={toggle}
        disabled={!src}
        aria-label={playing ? 'Pause the voice note' : 'Play the voice note'}
        className="react metal flex h-12 w-12 shrink-0 items-center justify-center rounded-full"
      >
        {playing ? <PauseIcon size={22} /> : <PlayIcon size={22} />}
      </button>
      <span aria-hidden="true" className="h-1 min-w-0 flex-1 overflow-hidden rounded-full bg-ink/20">
        <span className="block h-full origin-left bg-ink transition-transform duration-200 ease-linear" style={{ transform: `scaleX(${length > 0 ? Math.min(time / length, 1) : 0})` }} />
      </span>
      <span className="shrink-0 text-sm text-muted tabular-nums">
        {clock(time)} / {clock(length)}
      </span>
      {src && (
        <audio
          ref={sound}
          src={src}
          preload="metadata"
          onPlay={() => onState('playing')}
          onPause={(event) => {
            if (!event.currentTarget.ended) onState('paused')
          }}
          onEnded={() => onState('ended')}
          onTimeUpdate={(event) => setTime(event.currentTarget.currentTime)}
          onDurationChange={(event) => setLength(event.currentTarget.duration)}
        />
      )}
    </div>
  )
}

// The intro video, in the place of the cover reveal. It plays with its sound
// where the device allows and nothing else is playing; otherwise silent,
// with a button for the sound.
function Intro({
  src,
  calm,
  quiet,
  onShare,
  onEnd,
  onFail,
}: {
  src: string | undefined
  calm: boolean
  quiet: boolean
  onShare: (share: number) => void
  onEnd: () => void
  onFail: () => void
}) {
  const video = useRef<HTMLVideoElement>(null)
  const [silent, setSilent] = useState(quiet)
  const failed = useRef(onFail)
  useEffect(() => {
    failed.current = onFail
  })

  useEffect(() => {
    if (src) return
    const timer = setTimeout(() => failed.current(), INTRO_WAIT_MS)
    return () => clearTimeout(timer)
  }, [src])

  useEffect(() => {
    const element = video.current
    if (!element || !src) return
    element.muted = quiet
    // With less motion the video waits for its own play button.
    if (!calm) {
      element.play().catch((error: unknown) => {
        if (!(error instanceof DOMException) || error.name !== 'NotAllowedError' || element.muted) return
        element.muted = true
        setSilent(true)
        element.play().catch(() => undefined)
      })
    }
    return () => element.pause()
  }, [src, calm, quiet])

  return (
    <div className="absolute inset-0 bg-black">
      {src && (
        <video
          ref={video}
          src={src}
          playsInline
          preload="auto"
          controls={calm}
          disablePictureInPicture
          disableRemotePlayback
          data-tour-video={silent ? 'silent' : 'sound'}
          onEnded={onEnd}
          onError={onFail}
          onTimeUpdate={(event) => {
            const { currentTime, duration } = event.currentTarget
            if (duration > 0) onShare(Math.min(currentTime / duration, 1))
          }}
          className="h-full w-full object-cover md:object-contain"
        />
      )}
      {src && silent && !calm && (
        <button
          type="button"
          onClick={() => {
            const element = video.current
            if (!element) return
            player.pause()
            element.muted = false
            setSilent(false)
          }}
          className="react glass absolute bottom-[max(2.5rem,env(safe-area-inset-bottom))] left-1/2 -translate-x-1/2 rounded-full px-5 py-2.5 text-sm font-semibold"
        >
          Turn the sound on
        </button>
      )}
    </div>
  )
}
