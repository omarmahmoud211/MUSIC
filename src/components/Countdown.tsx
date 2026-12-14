import { useCountdown } from './useCountdown.ts'

const two = (value: number) => String(value).padStart(2, '0')

// The big countdown of a release's waiting page: days, hours, minutes and
// seconds, each over its name. The numbers keep their width, so nothing
// jiggles as they change.
export function BigCountdown({ until, onZero }: { until: string; onZero?: () => void }) {
  const left = useCountdown(until, onZero)
  const parts = [
    { name: 'days', value: String(left.days) },
    { name: 'hours', value: two(left.hours) },
    { name: 'min', value: two(left.minutes) },
    { name: 'sec', value: two(left.seconds) },
  ]
  const words = `${left.days} days, ${left.hours} hours, ${left.minutes} minutes`
  return (
    <div role="timer" aria-label={`Drops in ${words}`} data-countdown="" className="flex items-start justify-center gap-3 sm:gap-5">
      {parts.map((part, index) => (
        <div key={part.name} className="flex items-start gap-3 sm:gap-5">
          {index > 0 && (
            <span aria-hidden="true" className="pt-1 text-4xl font-light text-accent/70 sm:text-6xl">
              :
            </span>
          )}
          <div className="flex min-w-[2ch] flex-col items-center gap-1">
            <span data-part={part.name} className="metal-text text-5xl font-extrabold tracking-tight tabular-nums sm:text-7xl">
              {part.value}
            </span>
            <span className="text-xs text-muted">{part.name}</span>
          </div>
        </div>
      ))}
    </div>
  )
}

// One line for lists: "2 days 05:12:09", or "05:12:09" on the last day.
export function SmallCountdown({ until, onZero }: { until: string; onZero?: () => void }) {
  const left = useCountdown(until, onZero)
  return (
    <span data-countdown="" className="tabular-nums">
      {left.days > 0 && `${left.days} ${left.days === 1 ? 'day' : 'days'} `}
      {two(left.hours)}:{two(left.minutes)}:{two(left.seconds)}
    </span>
  )
}
