import type { ReactNode } from 'react'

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

export function Chip({ tone, children }: { tone: 'green' | 'amber' | 'red' | 'grey'; children: ReactNode }) {
  const tones = {
    green: 'bg-emerald-500/15 text-emerald-300',
    amber: 'bg-amber-500/15 text-amber-300',
    red: 'bg-red-500/15 text-red-300',
    grey: 'bg-neutral-800 text-neutral-300',
  }
  return <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium ${tones[tone]}`}>{children}</span>
}
