import type { ReactNode } from 'react'

// The app's own icons, drawn for it: solid, rounded shapes on a 24 by 24 grid.
// Each takes the color of the words around it.

function Icon({ size = 24, children }: { size?: number; children: ReactNode }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="currentColor" aria-hidden="true" focusable="false" className="shrink-0">
      {children}
    </svg>
  )
}

type Props = { size?: number }

export function PlayIcon({ size }: Props) {
  return (
    <Icon size={size}>
      <path d="M8.2 4.6c-1-.6-2.2.1-2.2 1.3v12.2c0 1.2 1.200 1.900 2.200 1.300l10.300-6.100c1-.6 1-2 0-2.600z" />
    </Icon>
  )
}

export function PauseIcon({ size }: Props) {
  return (
    <Icon size={size}>
      <rect x="5.5" y="4.5" width="4.6" height="15" rx="1.5" />
      <rect x="13.9" y="4.5" width="4.6" height="15" rx="1.5" />
    </Icon>
  )
}

export function NextIcon({ size }: Props) {
  return (
    <Icon size={size}>
      <path d="M4.700 6.200c-.8-.5-1.700.1-1.700 1v9.600c0 .9.900 1.500 1.700 1l7.300-4.700v3.700c0 .9.900 1.500 1.700 1l7.400-4.800c.7-.5.700-1.500 0-2l-7.400-4.800c-.8-.5-1.700.1-1.700 1v3.700z" />
    </Icon>
  )
}

export function PreviousIcon({ size }: Props) {
  return (
    <Icon size={size}>
      <path d="M19.300 6.200c.8-.5 1.700.1 1.700 1v9.600c0 .9-.9 1.500-1.700 1L12 13.100v3.700c0 .9-.9 1.500-1.700 1l-7.400-4.800c-.7-.5-.7-1.500 0-2l7.400-4.800c.8-.5 1.700.1 1.700 1v3.700z" />
    </Icon>
  )
}

// Line icons share one pen.
function Lines({ size = 24, className, children }: { size?: number; className?: string; children: ReactNode }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth="2.1"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      className={className ? `shrink-0 ${className}` : 'shrink-0'}
    >
      {children}
    </svg>
  )
}

export function ShuffleIcon({ size }: Props) {
  return (
    <Lines size={size}>
      <path d="M3 7h3.200c1.700 0 3.200.9 4.100 2.300l3.400 5.400c.9 1.400 2.400 2.300 4.100 2.300H21" />
      <path d="M3 17h3.200c1.300 0 2.500-.5 3.400-1.400M14.400 8.400c.9-.9 2.100-1.400 3.400-1.400H21" />
      <path d="m18.500 4.500 2.500 2.500-2.500 2.500M18.500 14.500 21 17l-2.500 2.500" />
    </Lines>
  )
}

// A closed padlock. `rattle` shakes it once (each new number, once more).
export function LockIcon({ size, rattle = 0 }: Props & { rattle?: number }) {
  return (
    <Lines size={size} key={rattle} className={rattle > 0 ? 'lock-rattle' : undefined}>
      <rect x="5" y="10.500" width="14" height="10" rx="2.500" />
      <path d="M8.500 10.500V8a3.500 3.500 0 0 1 7 0v2.500" />
    </Lines>
  )
}

export function RepeatIcon({ size, one = false }: Props & { one?: boolean }) {
  return (
    <Lines size={size}>
      <path d="M17 3.500 20 6.500l-3 3" />
      <path d="M4 11.500v-1a4 4 0 0 1 4-4h12" />
      <path d="M7 20.500 4 17.500l3-3" />
      <path d="M20 12.500v1a4 4 0 0 1-4 4H4" />
      {one && <path d="M11.300 10.700 12.500 10v4.200" strokeWidth="1.800" />}
    </Lines>
  )
}

export function ChevronDownIcon({ size }: Props) {
  return (
    <Lines size={size}>
      <path d="m5.500 9 6.500 6.500L18.500 9" />
    </Lines>
  )
}

export function QueueIcon({ size }: Props) {
  return (
    <Lines size={size}>
      <path d="M4 6.500h16M4 12h10M4 17.500h7" />
      <path d="M16.500 14.200v5.600l4.300-2.800z" fill="currentColor" strokeWidth="1.400" />
    </Lines>
  )
}

export function CreditsIcon({ size }: Props) {
  return (
    <Lines size={size}>
      <circle cx="12" cy="12" r="8.500" />
      <path d="M12 11v5.200" />
      <circle cx="12" cy="7.800" r="0.600" fill="currentColor" />
    </Lines>
  )
}

export function CloseIcon({ size }: Props) {
  return (
    <Lines size={size}>
      <path d="m6.500 6.500 11 11M17.500 6.500l-11 11" />
    </Lines>
  )
}

export function LyricsIcon({ size }: Props) {
  return (
    <Lines size={size}>
      <path d="M5 5.500h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-6.500L8 21v-3.500H5a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2z" />
      <path d="M7.500 10h9M7.500 13.500h5.500" />
    </Lines>
  )
}

// Four corners pointing outward: make it fill the screen.
export function ExpandIcon({ size }: Props) {
  return (
    <Lines size={size}>
      <path d="M4.500 9.500v-5h5M19.500 9.500v-5h-5M4.500 14.500v5h5M19.500 14.500v5h-5" />
    </Lines>
  )
}

// Four corners pointing inward: back to the normal screen.
export function CollapseIcon({ size }: Props) {
  return (
    <Lines size={size}>
      <path d="M9.500 4.500v5h-5M14.500 4.500v5h5M9.500 19.500v-5h-5M14.500 19.500v-5h5" />
    </Lines>
  )
}
