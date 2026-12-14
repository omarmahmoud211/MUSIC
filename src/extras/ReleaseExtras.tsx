import { useState, type CSSProperties } from 'react'
import Dialog from '../components/Dialog.tsx'
import { kindLabel } from '../lib/extraInfo.ts'
import { extraName, goalLine, namesLine, type FriendExtra, type Goal } from '../lib/extraView.ts'
import { ExtraContent, LockedRow, Meter } from './parts.tsx'

// What the release page shows of extras: the crew's goals as bars, and the
// extras of the release itself as rows. An open row opens a panel with what
// it holds; a locked one shows how far along the listener is.

type NameOf = (songId: string) => string | null

// "Crew listens 18 / 25", with a line that fills up.
export function GoalBars({ goals, nameOf }: { goals: readonly Goal[]; nameOf: NameOf }) {
  if (goals.length === 0) return null
  return (
    <section aria-label="Crew goals" className="flex flex-col gap-3">
      {goals.map((goal) => {
        const song = goal.songId ? nameOf(goal.songId) : null
        return (
          <div key={goal.key} data-goal={goal.done ? 'reached' : 'going'} className="glass flex flex-col gap-2.5 rounded-2xl px-4 py-4">
            <div className="flex items-baseline justify-between gap-3">
              <p className="font-semibold tabular-nums">{goalLine(goal)}</p>
              {goal.done && <span className="text-xs font-bold text-accent">Reached</span>}
            </div>
            <Meter part={goal.have / goal.need} label={goalLine(goal)} />
            <p className="text-sm text-muted">
              Full listens {song ? `of “${song}” ` : ''}by everyone together. {goal.done ? 'It opened' : 'Reaching it opens'} <span dir="auto">{namesLine(goal.opens)}</span>.
            </p>
          </div>
        )
      })}
    </section>
  )
}

// A list of extras: open ones to tap, locked ones with their progress.
export function ExtraRows({ extras, nameOf, label }: { extras: readonly FriendExtra[]; nameOf: NameOf; label: string }) {
  // The open extra whose panel is up, if any.
  const [open, setOpen] = useState<string | null>(null)
  const shown = extras.find((extra) => extra.id === open && extra.unlocked)
  return (
    <>
      <ul aria-label={label} className="flex flex-col">
        {extras.map((extra) => (
          <li key={extra.id} data-extra={extra.id} data-open={extra.unlocked ? 'yes' : 'no'} className="border-b border-ink/10 last:border-b-0">
            {extra.unlocked ? (
              <button type="button" onClick={() => setOpen(extra.id)} className="react react-soft flex w-full items-baseline gap-4 rounded-xl px-1 py-3.5 text-left">
                <span aria-hidden="true" className="flex w-6 shrink-0 justify-end self-center">
                  <i className="h-2 w-2 rounded-full bg-accent" style={{ boxShadow: '0 0 12px var(--accent)' } as CSSProperties} />
                </span>
                <span className="min-w-0 flex-1 font-medium break-words" dir="auto">
                  {extraName(extra)}
                </span>
                <span className="shrink-0 text-sm text-muted">{kindLabel(extra.kind)}</span>
              </button>
            ) : (
              <LockedRow extra={extra} nameOf={nameOf} />
            )}
          </li>
        ))}
      </ul>
      {shown && (
        <Dialog title={extraName(shown)} onClose={() => setOpen(null)}>
          <ExtraContent extra={shown} />
        </Dialog>
      )}
    </>
  )
}
