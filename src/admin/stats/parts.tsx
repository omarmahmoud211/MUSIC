import type { ReactNode } from 'react'
import { Link } from 'react-router'
import Avatar from '../../components/Avatar.tsx'
import { ErrorNote } from '../../components/form.tsx'
import type { Member } from '../../lib/friends.ts'
import { barShare } from '../../lib/statsInfo.ts'
import { card, quietButton } from '../parts.tsx'

// Pieces shared by the Stats screens.

// The two greens of the bars: one hue, two steps, checked against the dark
// background of the admin panel (both stand out from it, and from each other
// by lightness alone, so they also work without color vision).
const FULL_COLOR = '#10b981'
const REST_COLOR = '#065f46'
// The empty part of a meter: the same green, nearly as dark as the background.
const TRACK_COLOR = '#0b3b2e'

// What a Stats screen shows while its numbers are on the way, or when they
// could not be fetched.
export function Waiting({ title, loaded }: { title: string; loaded: { status: 'loading' } | { status: 'failed'; message: string; retry: () => void } }) {
  return (
    <div className="flex flex-col items-start gap-4">
      <h1 className="text-2xl font-bold">{title}</h1>
      {loaded.status === 'loading' ? (
        <p className="text-neutral-400">Loading…</p>
      ) : (
        <>
          <ErrorNote>{loaded.message}</ErrorNote>
          <button type="button" onClick={loaded.retry} className={quietButton}>
            Try again
          </button>
        </>
      )}
    </div>
  )
}

// The link back up, above a screen's title.
export function BackLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link to={to} className="flex items-center gap-1 self-start text-sm text-neutral-400 hover:text-neutral-200">
      <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M15 5l-7 7 7 7" />
      </svg>
      {children}
    </Link>
  )
}

// The headline numbers of a screen, side by side.
export function Tiles({ children }: { children: ReactNode }) {
  return <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">{children}</dl>
}

export function Tile({ label, value, note }: { label: string; value: ReactNode; note?: ReactNode }) {
  return (
    <div data-tile={label} className={`flex flex-col gap-0.5 ${card}`}>
      <dt className="text-sm text-neutral-400">{label}</dt>
      <dd className="text-3xl font-bold">{value}</dd>
      {note && <dd className="text-sm text-neutral-400">{note}</dd>}
    </div>
  )
}

// Says what the two greens of the bars stand for.
export function BarLegend() {
  return (
    <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-neutral-400" data-legend="">
      <span className="flex items-center gap-1.5">
        <span aria-hidden="true" className="h-2.5 w-2.5 rounded-[2px]" style={{ backgroundColor: FULL_COLOR }} />
        Heard in full
      </span>
      <span className="flex items-center gap-1.5">
        <span aria-hidden="true" className="h-2.5 w-2.5 rounded-[2px]" style={{ backgroundColor: REST_COLOR }} />
        Other plays
      </span>
    </p>
  )
}

// Plays as one bar from the left: first the full listens, then the other
// plays. Its length is its share of the longest bar on the screen.
export function PlaysBar({ plays, fulls, longest }: { plays: number; fulls: number; longest: number }) {
  const full = Math.min(Math.max(fulls, 0), plays)
  const rest = Math.max(plays - full, 0)
  return (
    <div
      role="img"
      aria-label={plays === 0 ? 'No plays' : `${plays} ${plays === 1 ? 'play' : 'plays'}, ${full} heard in full`}
      data-bar=""
      className="h-3 w-full"
    >
      <div className="flex h-full gap-0.5" style={{ width: `${barShare(plays, longest)}%` }}>
        {full > 0 && <span title={`Heard in full: ${full}`} className={`h-full min-w-1 ${rest > 0 ? '' : 'rounded-r'}`} style={{ flexGrow: full, backgroundColor: FULL_COLOR }} />}
        {rest > 0 && <span title={`Other plays: ${rest}`} className="h-full min-w-1 rounded-r" style={{ flexGrow: rest, backgroundColor: REST_COLOR }} />}
      </div>
    </div>
  )
}

// How far along something is, out of a whole: "5 of 7".
export function Meter({ value, whole, label }: { value: number; whole: number; label: string }) {
  const share = whole > 0 ? Math.min(Math.max(value / whole, 0), 1) * 100 : 0
  return (
    <div role="img" aria-label={label} data-meter="" className="h-2 w-full overflow-hidden rounded-full" style={{ backgroundColor: TRACK_COLOR }}>
      <div className="h-full rounded-full" style={{ width: `${share}%`, backgroundColor: FULL_COLOR }} />
    </div>
  )
}

// A friend's picture and name, at the start of their row.
export function Person({ member }: { member: Member }) {
  return (
    <div className="flex min-w-0 items-center gap-3">
      <Avatar emoji={member.avatar_emoji} color={member.avatar_color} size="sm" />
      <div className="min-w-0">
        <p className="truncate font-medium" dir="auto">
          {member.display_name}
        </p>
        <p className="truncate text-sm text-neutral-400">@{member.username}</p>
      </div>
    </div>
  )
}
