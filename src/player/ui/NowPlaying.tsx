import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router'
import Cover from '../../components/Cover.tsx'
import { ChevronDownIcon, CreditsIcon, LockIcon, LyricsIcon, NextIcon, PreviousIcon, QueueIcon, RepeatIcon, ShuffleIcon } from '../../components/icons.tsx'
import { useMediaLinks } from '../../components/useMediaLinks.ts'
import type { Credit } from '../../lib/credits.ts'
import { messageOf } from '../../lib/errors.ts'
import { loadPlayingCredits } from '../../lib/library.ts'
import { lockHint, lockLabel } from '../../lib/progressInfo.ts'
import { creditLines, formatDuration } from '../../lib/songs.ts'
import { themeVariables } from '../../lib/theme.ts'
import { styleFor, visualizerColors } from '../../lib/visualizer.ts'
import { player, useCurrentTrack, usePlayer, useProgress } from '../app.ts'
import type { PlayerTrack } from '../player.ts'
import type { Repeat } from '../queue.ts'
import LyricsView from './LyricsView.tsx'
import { useAnalysis } from './useAnalysis.ts'
import { useLyrics } from './useLyrics.ts'
import { useReducedMotion } from './useReducedMotion.ts'
import Visualizer from './Visualizer.tsx'
import { PlayGlyph, PlayingBars, TitleLine } from './parts.tsx'
import SeekBar from './SeekBar.tsx'
import Sheet from './Sheet.tsx'

// The Now Playing screen: the cover over a slow drift of the release's
// colors, the title, the time bar and the controls. It covers the whole
// screen and comes up from the mini player.

const REPEAT_WORDS: Record<Repeat, string> = { off: 'Repeat is off', all: 'Repeating all songs', one: 'Repeating this song' }

export default function NowPlaying({ onClose }: { onClose: () => void }) {
  const track = useCurrentTrack()
  const status = usePlayer((state) => state.status)
  const message = usePlayer((state) => state.message)
  const shuffle = usePlayer((state) => state.shuffle)
  // While the release keeps shuffle locked, its button is a padlock. A press
  // rattles it and says, for a few seconds, what opens it.
  const shuffleLocked = usePlayer((state) => state.shuffleLocked)
  const progress = useProgress(track?.releaseId)
  const [lockPresses, setLockPresses] = useState(0)
  const [lockNote, setLockNote] = useState(false)
  useEffect(() => {
    if (!lockNote) return
    const timer = setTimeout(() => setLockNote(false), 6000)
    return () => clearTimeout(timer)
  }, [lockNote, lockPresses])
  const repeat = usePlayer((state) => state.repeat)
  const covers = useMediaLinks([track?.coverPath])
  const [panel, setPanel] = useState<'queue' | 'credits' | null>(null)
  // The words take the place of the cover when the listener asks for them.
  // The choice stays for the next songs; a song without lyrics shows its cover.
  const [wantLyrics, setWantLyrics] = useState(false)
  const lyrics = useLyrics(track?.versionId)
  const showLyrics = wantLyrics && lyrics.length > 0
  const closeButton = useRef<HTMLButtonElement>(null)
  // The song's analysis file gives the time bar its waveform and the
  // backdrop its visualizer. A device that asks for less motion gets the
  // waveform and a backdrop that stands still.
  const analysis = useAnalysis(track?.versionId, track?.analysisPath)
  const calm = useReducedMotion()
  const jumps = usePlayer((state) => state.jumps)
  const theme = track?.theme
  const palette = track?.palette
  const colors = useMemo(() => (theme ? visualizerColors(theme, palette ?? null) : []), [theme, palette])
  const style = track && analysis && !calm ? styleFor(track.visualizer, analysis) : null

  // The page under it stays where it is, and Escape closes the screen.
  useEffect(() => {
    const root = document.documentElement
    const before = root.style.overflow
    root.style.overflow = 'hidden'
    closeButton.current?.focus({ preventScroll: true })
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', key)
    return () => {
      root.style.overflow = before
      document.removeEventListener('keydown', key)
    }
  }, [onClose])

  if (!track) return null
  const busy = status === 'playing' || status === 'loading'
  const toggle = 'react flex h-11 w-11 items-center justify-center rounded-full'

  return (
    <div role="dialog" aria-modal="true" aria-label="Now playing" style={themeVariables(track.theme)} className="rise fixed inset-0 z-40 overflow-clip bg-page-deep text-ink">
      {/* The release's colors, drifting slowly. Under a visualizer they keep still. */}
      <div
        aria-hidden="true"
        className={`${style ? '' : 'drift'} pointer-events-none absolute -inset-[25%]`}
        style={{
          background:
            'radial-gradient(58% 48% at 30% 22%, var(--page), transparent 72%), radial-gradient(46% 42% at 78% 78%, color-mix(in oklab, var(--accent) 22%, transparent), transparent 70%), radial-gradient(40% 36% at 74% 12%, var(--surface), transparent 70%)',
        }}
      />
      {/* The visualizer is the backdrop: behind the cover, the words and the buttons. */}
      {style && analysis && (
        <Visualizer
          key={track.versionId}
          analysis={analysis}
          style={style}
          colors={colors}
          time={() => player.position().time}
          running={status === 'playing'}
          again={jumps}
          className="fade-in absolute inset-0 h-full w-full"
        />
      )}

      <div className="relative mx-auto flex h-full w-full max-w-md flex-col px-6 pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(1.25rem,env(safe-area-inset-bottom))] md:max-w-4xl md:px-10">
        <header className="flex items-center gap-3">
          <button ref={closeButton} type="button" onClick={onClose} aria-label="Close the player" className="react glass flex h-10 w-10 shrink-0 items-center justify-center rounded-full">
            <ChevronDownIcon size={22} />
          </button>
          <p className="min-w-0 flex-1 text-center text-sm leading-tight">
            <span className="block text-muted">Playing from</span>
            <Link to={`/release/${track.releaseId}`} replace className="block truncate font-semibold underline-offset-4 hover:underline" dir="auto">
              {track.releaseTitle}
            </Link>
          </p>
          <span className="w-10 shrink-0" />
        </header>

        <div className="flex min-h-0 flex-1 flex-col md:flex-row md:items-center md:gap-14">
          {/* The cover steps back a little while the music is paused. */}
          {/* The cover is a square as big as the room it has, whichever of width and height is shorter. */}
          <div className="my-5 flex min-h-0 flex-1 items-center justify-center [container-type:size] md:my-10 md:h-full">
            {showLyrics ? (
              <LyricsView key={track.versionId} lines={lyrics} />
            ) : (
              <div
                style={{ width: 'min(100cqw, 100cqh, 26rem)' }}
                className={`aspect-square transition-transform duration-500 ease-[cubic-bezier(0.2,0.9,0.3,1.3)] motion-reduce:transition-none ${busy ? 'scale-100' : 'scale-[0.86]'}`}
              >
                <Cover
                  src={track.coverPath ? covers.get(track.coverPath) : undefined}
                  alt={`The cover of ${track.releaseTitle}`}
                  eager
                  className="h-full w-full rounded-2xl shadow-[0_30px_70px_-20px_rgb(0_0_0/0.75)]"
                />
              </div>
            )}
          </div>

          <div className="flex flex-col gap-5 md:w-[22rem] md:shrink-0">
            <div className="min-w-0">
              <h1 className="truncate text-2xl font-bold tracking-tight" dir="auto">
                {track.title}
              </h1>
              <p className="truncate text-lg text-muted" dir="auto">
                {track.features.length > 0 ? `feat. ${track.features.join(', ')}` : track.releaseTitle}
              </p>
              {status === 'failed' && message && (
                <p role="alert" className="mt-2 text-sm">
                  {message}
                </p>
              )}
            </div>

            <SeekBar peaks={analysis?.peaks ?? null} />

            <div className="flex items-center justify-between">
              {shuffleLocked ? (
                <button
                  type="button"
                  onClick={() => {
                    setLockPresses((count) => count + 1)
                    setLockNote(true)
                  }}
                  aria-label={progress ? `Shuffle is locked: ${lockLabel(progress)}` : 'Shuffle is locked'}
                  data-shuffle="locked"
                  className={`${toggle} text-muted`}
                >
                  {/* The shuffle arrows, dimmed, with a small padlock on their corner. */}
                  <span className="react-lift relative flex">
                    <span className="flex opacity-45">
                      <ShuffleIcon size={20} />
                    </span>
                    <span className="absolute -right-2.5 -bottom-2 flex text-ink">
                      <LockIcon size={13} rattle={lockPresses} />
                    </span>
                  </span>
                </button>
              ) : (
                <button type="button" onClick={() => player.toggleShuffle()} aria-label="Shuffle" aria-pressed={shuffle} data-shuffle="open" className={`${toggle} ${shuffle ? 'glass text-accent' : 'text-muted'}`}>
                  <ShuffleIcon size={20} />
                </button>
              )}
              <button type="button" onClick={() => player.previous()} aria-label="Previous song" className="react flex h-14 w-14 items-center justify-center rounded-full">
                <PreviousIcon size={34} />
              </button>
              <button type="button" onClick={() => player.toggle()} aria-label={busy ? 'Pause' : 'Play'} className="react metal flex h-[4.75rem] w-[4.75rem] items-center justify-center rounded-full">
                <PlayGlyph status={status} size={34} />
              </button>
              <button type="button" onClick={() => player.next()} aria-label="Next song" className="react flex h-14 w-14 items-center justify-center rounded-full">
                <NextIcon size={34} />
              </button>
              <button
                type="button"
                onClick={() => player.cycleRepeat()}
                aria-label={`${REPEAT_WORDS[repeat]}. Change`}
                data-repeat={repeat}
                className={`${toggle} ${repeat === 'off' ? 'text-muted' : 'glass text-accent'}`}
              >
                <RepeatIcon size={20} one={repeat === 'one'} />
              </button>
            </div>

            {lockNote && shuffleLocked && (
              <p role="status" data-lock-hint="" className="fade-in text-center text-sm text-muted">
                {progress ? `${lockLabel(progress)}. ${lockHint(progress)}` : 'Shuffle opens once you have heard every track in full.'}
              </p>
            )}

            <div className="flex items-center justify-center gap-2 pt-1">
              <button type="button" onClick={() => setPanel('credits')} className="react glass flex items-center gap-1.5 rounded-full px-3.5 py-2.5 text-sm font-medium">
                <CreditsIcon size={18} />
                Credits
              </button>
              {lyrics.length > 0 && (
                <button
                  type="button"
                  onClick={() => setWantLyrics((now) => !now)}
                  aria-pressed={showLyrics}
                  className={`react glass flex items-center gap-1.5 rounded-full px-3.5 py-2.5 text-sm font-medium ${showLyrics ? 'text-accent' : ''}`}
                >
                  <LyricsIcon size={18} />
                  Lyrics
                </button>
              )}
              <button type="button" onClick={() => setPanel('queue')} className="react glass flex items-center gap-1.5 rounded-full px-3.5 py-2.5 text-sm font-medium">
                <QueueIcon size={18} />
                Up next
              </button>
            </div>
          </div>
        </div>
      </div>

      {panel === 'queue' && (
        <Sheet title="Up next" onClose={() => setPanel(null)}>
          <QueueList />
        </Sheet>
      )}
      {panel === 'credits' && (
        <Sheet title="Credits" onClose={() => setPanel(null)}>
          <CreditsOf key={track.songId} track={track} />
        </Sheet>
      )}
    </div>
  )
}

// Every song of the queue in the order it plays; tapping one plays it.
function QueueList() {
  const queue = usePlayer((state) => state.queue)
  const order = usePlayer((state) => state.order)
  const index = usePlayer((state) => state.index)
  const playing = usePlayer((state) => state.status === 'playing')

  return (
    <ol className="flex flex-col">
      {order.map((place) => {
        const song = queue[place]
        const current = place === index
        return (
          <li key={`${place}-${song.songId}`}>
            <button
              type="button"
              onClick={() => (current ? player.toggle() : player.jumpTo(place))}
              aria-current={current ? 'true' : undefined}
              className="react react-soft flex w-full items-center gap-3 rounded-xl px-2 py-3 text-left"
            >
              <span className="flex w-5 shrink-0 justify-center">{current ? <PlayingBars moving={playing} /> : <span className="text-sm text-muted tabular-nums">{place + 1}</span>}</span>
              <span className={`min-w-0 flex-1 break-words ${current ? 'text-accent' : ''}`} dir="auto">
                <TitleLine title={song.title} features={song.features} />
              </span>
              <span className="shrink-0 text-sm text-muted tabular-nums">{formatDuration(song.durationMs)}</span>
            </button>
          </li>
        )
      })}
    </ol>
  )
}

type Loaded = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; song: Credit[]; release: Credit[] }

// Who made the song that is on: its own credits, then those of the release.
function CreditsOf({ track }: { track: PlayerTrack }) {
  const [loaded, setLoaded] = useState<Loaded>({ status: 'loading' })

  useEffect(() => {
    let cancelled = false
    loadPlayingCredits(track.songId, track.releaseId).then(
      (credits) => {
        if (!cancelled) setLoaded({ status: 'ready', ...credits })
      },
      (error: unknown) => {
        if (!cancelled) setLoaded({ status: 'error', message: messageOf(error) })
      },
    )
    return () => {
      cancelled = true
    }
  }, [track.songId, track.releaseId])

  if (loaded.status === 'loading') return <p className="py-6 text-muted">Loading…</p>
  if (loaded.status === 'error') return <p role="alert">{loaded.message}</p>
  const empty = loaded.song.length === 0 && loaded.release.length === 0

  return (
    <div className="flex flex-col gap-6 pt-1">
      <div className="flex flex-col gap-2">
        <h3 className="font-semibold" dir="auto">
          {track.title}
        </h3>
        {track.features.length > 0 && <CreditRows lines={[{ role: 'Featuring', names: track.features }]} />}
        {loaded.song.length > 0 && <CreditRows lines={creditLines(loaded.song)} />}
        {empty && track.features.length === 0 && <p className="text-muted">No credits were added for this song.</p>}
      </div>
      {loaded.release.length > 0 && (
        <div className="flex flex-col gap-2">
          <h3 className="font-semibold" dir="auto">
            {track.releaseTitle}
          </h3>
          <CreditRows lines={creditLines(loaded.release)} />
        </div>
      )}
    </div>
  )
}

function CreditRows({ lines }: { lines: { role: string; names: string[] }[] }) {
  return (
    <dl className="flex flex-col gap-1.5">
      {lines.map((line) => (
        <div key={line.role} className="flex gap-3">
          <dt className="w-28 shrink-0 text-muted" dir="auto">
            {line.role}
          </dt>
          <dd className="min-w-0 break-words" dir="auto">
            {line.names.join(', ')}
          </dd>
        </div>
      ))}
    </dl>
  )
}
