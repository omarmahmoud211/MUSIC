import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import { useLocation, useNavigate } from 'react-router'
import { useMediaLinks } from '../components/useMediaLinks.ts'
import { stubLine, stubPraise, type Stub } from '../lib/stubInfo.ts'
import { themeVariables } from '../lib/theme.ts'
import { useReducedMotion } from '../player/ui/useReducedMotion.ts'
import { useOverlay } from '../tour/useOverlay.ts'
import StubCard from './StubCard.tsx'

// The moment a friend completes a release: its ticket stub prints downward
// out of a slot, then turns over by itself to show which listener they were.
// With less motion the stub simply stands there, number side up.

// How long the printing takes, and the pause before the stub turns over.
// The same numbers are in src/index.css (.stub-print, .stub-late).
const PRINT_MS = 1700
const PAUSE_MS = 450

export default function StubReveal({ stub, name, onClose }: { stub: Stub; name: string; onClose: () => void }) {
  const root = useRef<HTMLDivElement>(null)
  useOverlay(root)
  const calm = useReducedMotion()
  const navigate = useNavigate()
  const location = useLocation()
  const links = useMediaLinks([stub.coverPath])
  const [turned, setTurned] = useState(calm)
  // In full screen (immersive mode) only what is inside that screen shows.
  const [home] = useState(() => document.fullscreenElement ?? document.body)

  useEffect(() => {
    if (calm) return
    const timer = window.setTimeout(() => setTurned(true), PRINT_MS + PAUSE_MS)
    return () => window.clearTimeout(timer)
  }, [calm])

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
      aria-label={`Your ticket stub: ${stub.title}`}
      tabIndex={-1}
      data-stub-reveal={stub.releaseId}
      style={themeVariables(stub.theme) as CSSProperties}
      className="fixed inset-0 z-[75] flex flex-col items-center justify-center gap-7 overflow-y-auto overscroll-contain p-6 text-ink outline-none"
    >
      <div aria-hidden="true" onClick={onClose} className="fade-in fixed inset-0 bg-black/75 backdrop-blur-md" />
      <div className="relative flex flex-col items-center">
        {/* The mouth of the printer. */}
        {!calm && <div aria-hidden="true" className="stub-slot" />}
        <div className={calm ? '' : 'stub-window'}>
          <div className={calm ? '' : 'stub-print'}>
            <StubCard stub={stub} name={name} cover={stub.coverPath ? links.get(stub.coverPath) : undefined} turned={turned} onTurn={() => setTurned((now) => !now)} className="w-52" />
          </div>
        </div>
      </div>
      <div className={`relative flex flex-col items-center gap-4 text-center ${calm ? '' : 'stub-late'}`}>
        <h2 className="text-2xl font-extrabold tracking-tight">{stubLine(stub)}</h2>
        <p className="-mt-2 max-w-xs text-sm text-muted">{stubPraise(stub)} Your ticket stub is on your shelf.</p>
        <div className="flex flex-wrap items-center justify-center gap-3">
          <button type="button" onClick={see} className="react metal rounded-full px-7 py-3 font-bold">
            See your shelf
          </button>
          <button type="button" data-stub-close="" onClick={onClose} className="react glass rounded-full px-6 py-3 font-semibold">
            Done
          </button>
        </div>
      </div>
    </div>,
    home,
  )
}
