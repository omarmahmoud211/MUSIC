import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import { useMediaLinks } from '../components/useMediaLinks.ts'
import type { Credit } from '../lib/credits.ts'
import { describeRelease, type LibraryRelease, type SongCredits } from '../lib/library.ts'
import { creditLines } from '../lib/songs.ts'
import { themeVariables } from '../lib/theme.ts'
import { rollSeconds } from '../lib/tourInfo.ts'
import { useReducedMotion } from '../player/ui/useReducedMotion.ts'
import { useOverlay } from './useOverlay.ts'

// End credits: the credits of an EP or album climb the screen over its dimmed
// cover, the way they do after a film. They roll once, when a friend has
// heard the whole release for the first time. With less motion they stand
// still and can be scrolled.

const LEAVE_MS = 400

export default function EndCredits({
  release,
  credits,
  songCredits,
  onClose,
}: {
  release: LibraryRelease
  credits: Credit[]
  songCredits: SongCredits[]
  onClose: () => void
}) {
  const root = useRef<HTMLDivElement>(null)
  const roll = useRef<HTMLDivElement>(null)
  const calm = useReducedMotion()
  const [leaving, setLeaving] = useState(false)
  const links = useMediaLinks([release.coverPath])
  const cover = release.coverPath ? links.get(release.coverPath) : undefined
  // In full screen (immersive mode) only what is inside that screen shows.
  const [home] = useState(() => document.fullscreenElement ?? document.body)

  useOverlay(root)

  const leave = () => {
    if (leaving) return
    setLeaving(true)
    setTimeout(onClose, LEAVE_MS)
  }
  const act = useRef(leave)
  useEffect(() => {
    act.current = leave
  })

  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      act.current()
    }
    document.addEventListener('keydown', key, true)
    return () => document.removeEventListener('keydown', key, true)
  }, [])

  // The roll: from just under the screen until the last line has left at the
  // top. Set before the first picture is drawn, so the credits never show
  // standing at the top first.
  useLayoutEffect(() => {
    const screen = root.current
    const sheet = roll.current
    if (!screen || !sheet || calm) return
    const seconds = rollSeconds(screen.clientHeight, sheet.offsetHeight)
    const rolling = sheet.animate([{ transform: `translateY(${screen.clientHeight}px)` }, { transform: `translateY(${-sheet.offsetHeight}px)` }], {
      duration: seconds * 1000,
      easing: 'linear',
      fill: 'both',
    })
    screen.dataset.rollSeconds = seconds.toFixed(1)
    rolling.onfinish = () => act.current()
    return () => {
      rolling.onfinish = null
      rolling.cancel()
    }
  }, [calm])

  return createPortal(
    <div
      ref={root}
      role="dialog"
      aria-modal="true"
      aria-label={`The credits of ${release.title}`}
      tabIndex={-1}
      data-end-credits={calm ? 'still' : 'rolling'}
      style={themeVariables(release.theme) as CSSProperties}
      className={`credits fixed inset-0 z-[70] bg-page-deep text-ink outline-none ${calm ? 'overflow-y-auto overscroll-contain' : 'overflow-clip'} ${leaving ? 'credits-leaving' : ''}`}
    >
      {/* The dimmed cover. */}
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 overflow-hidden">
        {cover && <img src={cover} alt="" className="fade-in h-full w-full object-cover" />}
        <div className="credits-dim absolute inset-0" />
      </div>

      <div ref={roll} data-credits-roll="" className={`relative mx-auto flex w-full max-w-lg flex-col gap-14 px-6 text-center ${calm ? 'py-24' : 'will-change-transform'}`}>
        <header className="flex flex-col items-center gap-2">
          <h2 className="text-4xl font-extrabold tracking-tight break-words sm:text-5xl" dir="auto">
            {release.title}
          </h2>
          <p className="text-muted">{describeRelease(release.type, release.tracks)}</p>
        </header>

        {credits.length > 0 && <Lines credits={credits} />}

        {songCredits.map((song) => (
          <section key={song.songId} className="flex flex-col gap-4">
            <h3 className="text-xl font-bold break-words" dir="auto">
              {song.title}
            </h3>
            <Lines credits={song.credits} />
          </section>
        ))}

        <p className="pt-6 text-lg font-semibold">You heard all of it. Thank you for listening.</p>
      </div>

      <div className="fixed top-[max(0.75rem,env(safe-area-inset-top))] right-4">
        <button type="button" data-credits-close="" onClick={leave} className="react glass rounded-full px-4 py-2 text-sm font-semibold">
          {calm ? 'Close' : 'Skip'}
        </button>
      </div>
    </div>,
    home,
  )
}

// Role on the left, names on the right, meeting in the middle of the screen.
function Lines({ credits }: { credits: Credit[] }) {
  return (
    <dl className="flex flex-col gap-3">
      {creditLines(credits).map((line) => (
        <div key={line.role} className="grid grid-cols-2 items-baseline gap-x-5">
          <dt className="min-w-0 text-right text-sm break-words text-muted" dir="auto">
            {line.role}
          </dt>
          <dd className="flex min-w-0 flex-col gap-0.5 text-left font-semibold break-words">
            {line.names.map((name) => (
              <span key={name} dir="auto">
                {name}
              </span>
            ))}
          </dd>
        </div>
      ))}
    </dl>
  )
}
