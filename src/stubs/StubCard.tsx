import type { CSSProperties } from 'react'
import { stubLine, stubNumber, stubOutOf, type Stub } from '../lib/stubInfo.ts'
import { themeVariables } from '../lib/theme.ts'
import { ownDate } from '../lib/time.ts'

// A ticket stub: a small card in the colors of its release, torn along a
// dotted line. The front has the cover, the title, whose it is and the day.
// A tap turns it over: the back says which listener they were. It leans
// toward the pointer or the finger, with a light where it touches (see the
// .stub styles in src/index.css).
export default function StubCard({
  stub,
  name,
  cover,
  turned,
  onTurn,
  className = '',
}: {
  stub: Stub
  // Whose stub it is.
  name: string
  // The address of the cover, once known.
  cover: string | undefined
  // true shows the back.
  turned: boolean
  onTurn: () => void
  className?: string
}) {
  const day = ownDate(stub.completedAt)
  return (
    <button
      type="button"
      data-stub={stub.releaseId}
      data-turned={turned ? 'yes' : 'no'}
      aria-pressed={turned}
      aria-label={`Ticket stub: ${stub.title}. ${name}, ${stubLine(stub)}, ${day}. Tap to turn it over.`}
      onClick={onTurn}
      style={themeVariables(stub.theme) as CSSProperties}
      className={`stub react tilt ${className}`}
    >
      <span className="stub-flip">
        <span className="stub-face">
          <span className="stub-top">{cover && <img src={cover} alt="" loading="lazy" decoding="async" draggable={false} className="h-full w-full object-cover" />}</span>
          <span className="stub-foot">
            <span className="stub-title" dir="auto">
              {stub.title}
            </span>
            <span className="flex items-end justify-between gap-2">
              <span className="stub-small min-w-0 text-muted">
                <span className="block truncate" dir="auto">
                  {name}
                </span>
                <span className="block">{day}</span>
              </span>
              <span data-stub-number="" className="metal-text stub-number shrink-0 font-extrabold tabular-nums">
                {stubNumber(stub)}
              </span>
            </span>
          </span>
        </span>
        <span className="stub-face stub-back">
          <span className="stub-top stub-top-back">
            <span className="stub-small font-semibold text-muted">Listener</span>
            <span className="metal-text stub-big font-extrabold tabular-nums">{stubNumber(stub)}</span>
            <span className="stub-of font-semibold">{stubOutOf(stub)}</span>
          </span>
          <span className="stub-foot">
            <span className="stub-title" dir="auto">
              {stub.title}
            </span>
            <span className="stub-small text-muted">
              <span className="block truncate" dir="auto">
                {name}
              </span>
              <span className="block">{day}</span>
            </span>
          </span>
        </span>
      </span>
    </button>
  )
}
