import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import { useLocation, useNavigate } from 'react-router'
import { popTitle, type Award, type Badge } from '../lib/badgeInfo.ts'
import { knownRelease } from '../lib/library.ts'
import { themeVariables } from '../lib/theme.ts'
import { useOverlay } from '../tour/useOverlay.ts'
import BadgeMedal from './BadgeMedal.tsx'

// The moment a friend gets a badge: over whatever screen is on, the medal
// pops with a short burst in the accent color, and under it stands what it
// is for. Several badges earned together pop one after the other.
export default function BadgeReveal({ awards, badges, onClose }: { awards: readonly Award[]; badges: readonly Badge[]; onClose: () => void }) {
  const root = useRef<HTMLDivElement>(null)
  useOverlay(root)
  const navigate = useNavigate()
  const location = useLocation()
  // In full screen (immersive mode) only what is inside that screen shows.
  const [home] = useState(() => document.fullscreenElement ?? document.body)
  const byId = new Map(badges.map((badge) => [badge.id, badge]))
  const earned = awards.flatMap((award) => {
    const badge = byId.get(award.badgeId)
    return badge ? [{ award, badge, release: award.releaseId ? knownRelease(award.releaseId) : null }] : []
  })
  // In the colors of the release they were earned for, when there is one.
  const theme = earned.find((one) => one.release)?.release?.theme

  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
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
    if (location.pathname !== '/profile' || playerOpen) navigate('/profile')
  }

  return createPortal(
    <div
      ref={root}
      role="dialog"
      aria-modal="true"
      aria-label={popTitle(earned.length)}
      tabIndex={-1}
      data-badge-reveal={earned.length}
      style={theme ? (themeVariables(theme) as CSSProperties) : undefined}
      className="fixed inset-0 z-[77] flex flex-col items-center justify-center gap-8 overflow-y-auto overscroll-contain p-6 text-ink outline-none"
    >
      <div aria-hidden="true" onClick={onClose} className="fade-in fixed inset-0 bg-black/75 backdrop-blur-md" />
      <h2 className="fade-in relative text-sm font-semibold text-accent">{popTitle(earned.length)}</h2>
      <ul className="relative flex w-full max-w-sm flex-col gap-7">
        {earned.map(({ award, badge, release }, index) => (
          <li key={`${award.badgeId}:${award.releaseId ?? ''}`} data-popped={badge.key ?? badge.id} className="flex flex-col items-center gap-3 text-center" style={{ '--order': index } as CSSProperties}>
            <span className="medal-pop relative">
              <span aria-hidden="true" className="medal-burst" />
              <BadgeMedal icon={badge.icon} size={earned.length > 2 ? 'md' : 'lg'} />
            </span>
            <span className="medal-words flex flex-col items-center gap-1">
              <span className="text-2xl font-extrabold tracking-tight" dir="auto">
                {badge.name}
              </span>
              {badge.description && (
                <span className="max-w-xs text-sm text-muted" dir="auto">
                  {badge.description}
                </span>
              )}
              {release && (
                <span className="max-w-xs text-sm font-semibold" dir="auto">
                  {release.title}
                </span>
              )}
            </span>
          </li>
        ))}
      </ul>
      <div className="medal-late relative flex flex-wrap items-center justify-center gap-3" style={{ '--order': earned.length } as CSSProperties}>
        <button type="button" onClick={see} className="react metal rounded-full px-7 py-3 font-bold">
          See your profile
        </button>
        <button type="button" data-badge-close="" onClick={onClose} className="react glass rounded-full px-6 py-3 font-semibold">
          Nice
        </button>
      </div>
    </div>,
    home,
  )
}
