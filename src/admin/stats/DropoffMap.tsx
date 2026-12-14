import { useId, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { clockAt, dropoffSummary, filled, outline, partAt, PARTS, sideNumbers, stopsOf, stretches, type Dropoff } from '../../lib/dropoff.ts'
import { card } from '../parts.tsx'

// The drop-off map of one song: a line that is as high, at each moment of
// the song, as that moment was heard, with a dot wherever a listen stopped.
// Moving the mouse or a finger across it (or the arrow keys, once it has the
// focus) reads out one moment at a time. The same numbers are in the table
// underneath, for anyone who would rather read than point.

// The app's green for what was heard, and an orange that stays apart from it
// for every kind of color vision. Both are checked against the dark panel.
const HEARD_COLOR = '#10b981'
const STOP_COLOR = '#e76624'
// What the dots are ringed with: the color of the card they sit on.
const SURFACE = '#111111'
// The drawing is laid out in a box 100 wide and this high, then stretched.
const BOX_HEIGHT = 50

const times = (count: number) => (count === 1 ? '1 time' : `${count} times`)
const stopsText = (count: number) => (count === 1 ? '1 listen stopped here' : `${count} listens stopped here`)

export default function DropoffMap({ map, durationMs }: { map: Dropoff; durationMs: number }) {
  const id = useId()
  // The part the reader is pointing at: 0 to 99.
  const [at, setAt] = useState<number | null>(null)
  const side = sideNumbers(Math.max(0, ...map.heard))
  const top = side.at(-1) ?? 1
  const stops = stopsOf(map.exits)
  const share = (value: number) => `${(Math.min(value, top) / top) * 100}%`
  const readout = (part: number) => `${clockAt(part, durationMs)}: heard ${times(map.heard[part])}${map.exits[part] > 0 ? `, ${stopsText(map.exits[part])}` : ''}`

  const point = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect()
    setAt(partAt(event.clientX - box.left, box.width))
  }
  const key = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? 10 : 1
    const from = at ?? 0
    const next =
      event.key === 'ArrowRight' ? from + step : event.key === 'ArrowLeft' ? from - step : event.key === 'Home' ? 0 : event.key === 'End' ? PARTS - 1 : event.key === 'Escape' ? null : undefined
    if (next === undefined) return
    event.preventDefault()
    setAt(next === null ? null : Math.min(Math.max(next, 0), PARTS - 1))
  }

  return (
    <section aria-labelledby={`${id}-title`} data-dropoff="" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id={`${id}-title`} className="text-lg font-semibold">
          Drop-off map
        </h2>
        {map.listens > 0 && (
          <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-neutral-400" data-legend="">
            <span className="flex items-center gap-1.5">
              <span aria-hidden="true" className="h-0.5 w-4 rounded-full" style={{ backgroundColor: HEARD_COLOR }} />
              Times heard
            </span>
            <span className="flex items-center gap-1.5">
              <span aria-hidden="true" className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: STOP_COLOR }} />
              A listen stopped here
            </span>
          </p>
        )}
      </div>
      <p className="text-sm text-neutral-400" data-dropoff-summary="">
        {dropoffSummary(map, durationMs)}
      </p>

      {map.listens > 0 && (
        <>
          <div className={`flex flex-col gap-2 ${card}`}>
            {/* Room above the drawing for the readout that follows the pointer. */}
            <div className="flex pt-12">
              <div aria-hidden="true" className="relative h-44 w-8 shrink-0 text-xs text-neutral-500 tabular-nums">
                {side.map((value) => (
                  <span key={value} className="absolute right-2 translate-y-1/2 leading-none" style={{ bottom: share(value) }}>
                    {value}
                  </span>
                ))}
              </div>
              <div
                role="slider"
                tabIndex={0}
                aria-label="A moment in the song"
                aria-valuemin={0}
                aria-valuemax={PARTS - 1}
                aria-valuenow={at ?? 0}
                aria-valuetext={readout(at ?? 0)}
                data-dropoff-plot=""
                onPointerDown={point}
                onPointerMove={point}
                onPointerLeave={(event) => {
                  if (event.pointerType === 'mouse') setAt(null)
                }}
                onFocus={() => setAt((current) => current ?? 0)}
                onBlur={() => setAt(null)}
                onKeyDown={key}
                className="relative h-44 min-w-0 flex-1 cursor-crosshair touch-pan-y rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-neutral-500"
              >
                {side.map((value) => (
                  <span key={value} aria-hidden="true" className="absolute inset-x-0 border-t border-neutral-800" style={{ bottom: share(value) }} />
                ))}
                <svg viewBox={`0 0 ${PARTS} ${BOX_HEIGHT}`} preserveAspectRatio="none" aria-hidden="true" className="absolute inset-0 h-full w-full overflow-visible">
                  <path d={filled(map.heard, top, BOX_HEIGHT)} fill={HEARD_COLOR} fillOpacity="0.12" />
                  <path d={outline(map.heard, top, BOX_HEIGHT)} fill="none" stroke={HEARD_COLOR} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
                </svg>
                {stops.map((stop) => (
                  <span
                    key={stop.part}
                    aria-hidden="true"
                    data-stop={stop.part}
                    className="absolute h-2.5 w-2.5 -translate-x-1/2 translate-y-1/2 rounded-full"
                    style={{ left: `${stop.part + 0.5}%`, bottom: share(map.heard[stop.part]), backgroundColor: STOP_COLOR, boxShadow: `0 0 0 2px ${SURFACE}` }}
                  />
                ))}
                {at !== null && (
                  <>
                    <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 w-px bg-neutral-500" style={{ left: `${at + 0.5}%` }} />
                    <div
                      data-dropoff-readout=""
                      className={`pointer-events-none absolute bottom-full mb-1 rounded-lg border border-neutral-700 bg-neutral-950 px-2.5 py-1.5 text-xs whitespace-nowrap text-neutral-400 ${
                        at < 25 ? '' : at > 74 ? '-translate-x-full' : '-translate-x-1/2'
                      }`}
                      style={{ left: `${at + 0.5}%` }}
                    >
                      <p>
                        <strong className="text-sm font-semibold text-neutral-50">{times(map.heard[at])}</strong> heard at {clockAt(at, durationMs)}
                      </p>
                      {map.exits[at] > 0 && (
                        <p className="flex items-center gap-1.5">
                          <span aria-hidden="true" className="h-2 w-2 rounded-full" style={{ backgroundColor: STOP_COLOR }} />
                          {stopsText(map.exits[at])}
                        </p>
                      )}
                    </div>
                  </>
                )}
              </div>
            </div>
            <div aria-hidden="true" className="ml-8 flex justify-between text-xs text-neutral-500 tabular-nums">
              {[0, 25, 50, 75, 100].map((part) => (
                <span key={part}>{clockAt(part, durationMs)}</span>
              ))}
            </div>
            <p className="ml-8 text-xs text-neutral-500">Left to right is the song from start to end. The higher the line, the more often that moment was heard.</p>
          </div>

          <details className="text-sm text-neutral-300">
            <summary className="cursor-pointer text-neutral-400 underline underline-offset-4">Show the numbers as a table</summary>
            <table className="mt-3 w-full text-left tabular-nums">
              <thead className="text-neutral-400">
                <tr>
                  <th scope="col" className="py-1.5 pr-3 font-medium">
                    Part of the song
                  </th>
                  <th scope="col" className="py-1.5 pr-3 text-right font-medium">
                    Times heard, on average
                  </th>
                  <th scope="col" className="py-1.5 text-right font-medium">
                    Listens that stopped
                  </th>
                </tr>
              </thead>
              <tbody>
                {stretches(map).map((stretch) => (
                  <tr key={stretch.from} className="border-t border-neutral-800">
                    <th scope="row" className="py-1.5 pr-3 font-normal">
                      {clockAt(stretch.from, durationMs)} to {clockAt(stretch.to, durationMs)}
                    </th>
                    <td className="py-1.5 pr-3 text-right">{stretch.heard}</td>
                    <td className="py-1.5 text-right">{stretch.stops}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
        </>
      )}
    </section>
  )
}
