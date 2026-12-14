import { useState } from 'react'
import Dialog from '../components/Dialog.tsx'
import { medalFor, type Medal } from '../lib/badgeInfo.ts'
import { ownDate } from '../lib/time.ts'
import BadgeMedal from './BadgeMedal.tsx'

// The badges on a profile: one medal for each badge the person has, with how
// often. A tap on a medal says what it is for.
export default function ProfileBadges({ medals, mine, titleOf }: { medals: Medal[]; mine: boolean; titleOf: (releaseId: string) => string | null }) {
  const [open, setOpen] = useState<string | null>(null)
  const shown = medals.find((medal) => medal.badge.id === open) ?? null
  // Somebody else's empty row says nothing.
  if (medals.length === 0 && !mine) return null

  return (
    <section aria-labelledby="badges-heading" data-badges={medals.length} className="flex flex-col gap-4">
      <h2 id="badges-heading" className="text-lg font-semibold">
        Badges
      </h2>
      {medals.length === 0 ? (
        <p data-badges-empty="" className="glass rounded-2xl px-4 py-4 text-sm text-muted">
          No badges yet. Finish a release in its first hours, be the first to finish one, or hear one from front to back.
        </p>
      ) : (
        <ul className="-mx-2 flex flex-wrap gap-y-4">
          {medals.map((medal) => (
            <li key={medal.badge.id} className="w-1/3 sm:w-1/4 md:w-1/5">
              <button
                type="button"
                data-medal={medal.badge.key ?? medal.badge.id}
                onClick={() => setOpen(medal.badge.id)}
                className="react react-soft flex w-full flex-col items-center gap-2 rounded-2xl px-1 py-2 text-center hover:bg-ink/5"
              >
                <span className="relative">
                  <BadgeMedal icon={medal.badge.icon} />
                  {medal.count > 1 && (
                    <span data-medal-count="" className="absolute -right-2 -bottom-1 rounded-full bg-accent px-1.5 py-0.5 text-[0.68rem] leading-4 font-bold text-on-accent tabular-nums">
                      ×{medal.count}
                    </span>
                  )}
                </span>
                <span className="text-sm leading-tight font-semibold break-words" dir="auto">
                  {medal.badge.name}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {shown && (
        <Dialog title={shown.badge.name} onClose={() => setOpen(null)}>
          <div data-medal-details="" className="flex flex-col items-center gap-4 pb-2 text-center">
            <BadgeMedal icon={shown.badge.icon} size="lg" />
            {shown.badge.description && (
              <p className="max-w-sm" dir="auto">
                {shown.badge.description}
              </p>
            )}
            <p className="max-w-sm text-sm text-muted">
              {[medalFor(shown, titleOf), shown.count > 1 ? `${shown.count} times, last on ${ownDate(shown.latest)}` : ownDate(shown.latest)].filter(Boolean).join(' · ')}
            </p>
          </div>
        </Dialog>
      )}
    </section>
  )
}
