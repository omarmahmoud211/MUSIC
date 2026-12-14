import { ownDateTime } from '../lib/time.ts'
import type { Upcoming } from '../lib/upcoming.ts'
import { plural } from '../lib/words.ts'
import { BigCountdown } from './Countdown.tsx'
import { useMediaLinks } from './useMediaLinks.ts'

// The page of a release that has not dropped yet: its blurred cover, the
// countdown, the number of tracks and, when the artist wrote one, a teaser.
// Nothing else is known on this side of the drop: not the title, not the
// names of the tracks.
export default function ComingView({ coming, onZero }: { coming: Upcoming; onZero?: () => void }) {
  const covers = useMediaLinks([coming.coverBlurPath])
  const cover = covers.get(coming.coverBlurPath)

  return (
    <section aria-labelledby="coming-title" className="flex flex-col items-center gap-8 pt-4 pb-10 text-center">
      <div className="relative w-full max-w-64 sm:max-w-72">
        {/* The cover throws its color onto the page under it. */}
        <span aria-hidden="true" className="absolute inset-4 -z-10 translate-y-8 rounded-full bg-accent/40 blur-3xl" />
        <div className="glass aspect-square overflow-hidden rounded-3xl">
          {/* Only the blurred copy of the cover exists on this side of the drop. */}
          {cover && <img src={cover} alt="" data-blurred-cover="" className="fade-in h-full w-full scale-125 object-cover blur-xl" />}
        </div>
      </div>

      <div className="flex flex-col items-center gap-5">
        <h1 id="coming-title" className="text-lg font-semibold text-muted">
          Drops in
        </h1>
        <BigCountdown until={coming.releaseAt} onZero={onZero} />
        <p className="text-muted">
          <span data-drop-time="">{ownDateTime(coming.releaseAt)}</span>
          {coming.tracks > 0 && <> · {plural(coming.tracks, 'track', 'tracks')}</>}
        </p>
      </div>

      {coming.teaser && (
        <p dir="auto" data-teaser="" className="max-w-md text-xl leading-relaxed font-medium whitespace-pre-line">
          {coming.teaser}
        </p>
      )}
    </section>
  )
}
