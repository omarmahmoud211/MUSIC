import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import { useLocation, useNavigate } from 'react-router'
import { LockIcon } from '../components/icons.tsx'
import { extraName, revealKind, revealTitle } from '../lib/extraView.ts'
import { knownRelease } from '../lib/library.ts'
import { themeVariables } from '../lib/theme.ts'
import { useOverlay } from '../tour/useOverlay.ts'
import type { Reveal } from './unlockStore.ts'

// The moment something unlocks: over whatever screen is on, a padlock shakes
// and breaks, and what it kept opens up row by row. "See it" goes to where
// the extra lives; a tap outside, Later or the Escape key just closes.
export default function UnlockReveal({ reveal, onClose }: { reveal: Reveal; onClose: () => void }) {
  const root = useRef<HTMLDivElement>(null)
  useOverlay(root)
  const navigate = useNavigate()
  // In full screen (immersive mode) only what is inside that screen shows.
  const [home] = useState(() => document.fullscreenElement ?? document.body)
  const location = useLocation()
  const release = knownRelease(reveal.releaseId)
  const only = reveal.extras.length === 1 ? reveal.extras[0] : null
  // A song's own extra lives on its "behind the song" page; anything else on the release page.
  const target = only?.songId && only.kind !== 'hidden_track' ? `/release/${reveal.releaseId}/song/${only.songId}` : `/release/${reveal.releaseId}`

  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      onClose()
    }
    document.addEventListener('keydown', key, true)
    return () => document.removeEventListener('keydown', key, true)
  }, [onClose])

  const see = () => {
    onClose()
    // Going there also closes the Now Playing screen, when that is what is open.
    const playerOpen = (location.state as { player?: unknown } | null)?.player === true
    if (location.pathname !== target || playerOpen) navigate(target)
  }

  return createPortal(
    <div
      ref={root}
      role="dialog"
      aria-modal="true"
      aria-label={revealTitle(reveal.extras.length)}
      tabIndex={-1}
      data-unlock-reveal={reveal.extras.length}
      style={release ? (themeVariables(release.theme) as CSSProperties) : undefined}
      className="fixed inset-0 z-[80] flex items-center justify-center overflow-y-auto overscroll-contain p-6 text-ink outline-none"
    >
      <div aria-hidden="true" onClick={onClose} className="fade-in fixed inset-0 bg-black/70 backdrop-blur-md" />
      <div className="relative flex w-full max-w-sm flex-col items-center gap-6 py-6">
        <div className="relative flex min-h-28 w-full flex-col justify-center">
          {/* The padlock stands where the rows will open. */}
          <span aria-hidden="true" className="unlock-lock pointer-events-none absolute top-2 left-1/2 -ml-12 flex h-24 w-24 items-center justify-center text-ink">
            <span className="unlock-ring absolute inset-0 rounded-full" />
            <span className="unlock-half unlock-half-left absolute inset-0 flex items-center justify-center">
              <LockIcon size={64} />
            </span>
            <span className="unlock-half unlock-half-right absolute inset-0 flex items-center justify-center">
              <LockIcon size={64} />
            </span>
          </span>
          <ul className="flex w-full flex-col">
            {reveal.extras.map((extra, index) => (
              <li key={extra.id} data-unlocked={extra.id} className="unlock-row" style={{ '--order': index } as CSSProperties}>
                <div>
                  <div className="unlock-item glass-thick my-1.5 flex flex-col gap-0.5 rounded-2xl px-5 py-4">
                    <p className="text-xs font-semibold text-accent">{revealKind(extra.kind)}</p>
                    <p className="text-lg font-semibold break-words" dir="auto">
                      {extra.kind === 'hidden_track' && !extra.title.trim() ? 'It joined the tracklist' : extraName(extra)}
                    </p>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </div>
        <div className="unlock-late flex flex-col items-center gap-5">
          <h2 className="text-3xl font-extrabold tracking-tight">{revealTitle(reveal.extras.length)}</h2>
          {release && (
            <p className="-mt-3 text-center text-sm text-muted" dir="auto">
              {release.title}
            </p>
          )}
          <div className="flex flex-wrap items-center justify-center gap-3">
            <button type="button" onClick={see} className="react metal rounded-full px-7 py-3 font-bold">
              {only ? 'See it' : 'See them'}
            </button>
            <button type="button" onClick={onClose} className="react glass rounded-full px-6 py-3 font-semibold">
              Later
            </button>
          </div>
        </div>
      </div>
    </div>,
    home,
  )
}
