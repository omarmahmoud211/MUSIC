import type { ReactNode } from 'react'
import { Link } from 'react-router'
import type { SaveState } from '../lib/saver.ts'

// Small pieces shared by the admin screens.

export const quietButton = 'rounded-full bg-neutral-800 px-4 py-2 text-sm font-medium text-neutral-100 disabled:opacity-50'
export const dangerButton = 'rounded-full bg-red-500/15 px-4 py-2 text-sm font-medium text-red-200 disabled:opacity-50'
export const card = 'rounded-2xl border border-neutral-800 bg-neutral-900/50 p-4'

// A yes / no question shown in place, instead of a pop-up window.
export function Confirm({
  question,
  yes,
  busy,
  onYes,
  onNo,
}: {
  question: ReactNode
  yes: string
  busy: boolean
  onYes: () => void
  onNo: () => void
}) {
  return (
    <div role="group" className="flex flex-col gap-3 rounded-xl bg-red-500/10 p-3">
      <p className="text-sm text-red-100">{question}</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={onYes} disabled={busy} className="rounded-full bg-red-500 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">
          {busy ? 'One moment…' : yes}
        </button>
        <button type="button" onClick={onNo} disabled={busy} className={quietButton}>
          Cancel
        </button>
      </div>
    </div>
  )
}

// Says whether what was typed has reached the server yet.
export function SaveNote({ state, onRetry }: { state: SaveState; onRetry: () => void }) {
  if (state.status === 'idle') return null
  if (state.status === 'error') {
    return (
      <span role="alert" className="flex items-center gap-2 text-sm text-red-300">
        Not saved
        <button type="button" onClick={onRetry} className="underline underline-offset-4">
          Try again
        </button>
      </span>
    )
  }
  return (
    <span role="status" className="text-sm text-neutral-400">
      {state.status === 'saving' ? 'Saving…' : 'Saved'}
    </span>
  )
}

// The two links under a wizard step: back to the step before, on to the next.
// One of a few choices, as a big tappable row.
export function Choice({ name, value, checked, onPick, title, hint }: { name: string; value?: string; checked: boolean; onPick: () => void; title: string; hint: string }) {
  return (
    <label className={`flex cursor-pointer items-start gap-3 rounded-xl border px-4 py-3 ${checked ? 'border-emerald-400 bg-emerald-500/10' : 'border-neutral-700'}`}>
      <input type="radio" name={name} value={value} checked={checked} onChange={onPick} className="mt-1 h-4 w-4 shrink-0 accent-emerald-400" />
      <span className="flex flex-col">
        <span className="font-medium">{title}</span>
        <span className="text-sm text-neutral-400">{hint}</span>
      </span>
    </label>
  )
}

export function StepLinks({ back, next }: { back?: { to: string; label: string }; next: { to: string; label: string } }) {
  return (
    <div className="flex items-center gap-3">
      {back && (
        <Link to={back.to} className="rounded-full bg-neutral-800 px-5 py-3 text-center text-base font-medium text-neutral-100">
          {back.label}
        </Link>
      )}
      <Link to={next.to} className="flex-1 rounded-full bg-emerald-500 px-5 py-3 text-center text-base font-bold text-black">
        {next.label}
      </Link>
    </div>
  )
}

export function Chip({ tone, children }: { tone: 'green' | 'amber' | 'red' | 'grey'; children: ReactNode }) {
  const tones = {
    green: 'bg-emerald-500/15 text-emerald-300',
    amber: 'bg-amber-500/15 text-amber-300',
    red: 'bg-red-500/15 text-red-300',
    grey: 'bg-neutral-800 text-neutral-300',
  }
  return <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium ${tones[tone]}`}>{children}</span>
}
