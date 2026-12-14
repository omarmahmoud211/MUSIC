import { Link } from 'react-router'
import { plannedAt, releaseState } from '../../lib/schedule.ts'
import { cairoDateTime } from '../../lib/time.ts'
import { card, StepLinks } from '../parts.tsx'
import { useNow } from '../useNow.ts'
import { useWizard } from './wizard.ts'

// Wizard step 5: a look at the release the way friends will get it, before
// any of them can. Both pages open in the listener part of the app, with a
// bar on top that leads back here.

const bigLink = 'flex flex-col gap-1 rounded-xl border border-neutral-700 px-4 py-3 hover:border-neutral-500'

export default function Preview() {
  const { release } = useWizard()
  const now = useNow()
  const state = releaseState(release, now)
  const time = state === 'scheduled' ? release.release_at : plannedAt(release, now)

  return (
    <div className="flex flex-col gap-8">
      <section aria-labelledby="preview-heading" className="flex flex-col gap-4">
        <h2 id="preview-heading" className="text-lg font-semibold">
          Preview
        </h2>
        <div className={`flex flex-col gap-3 ${card}`}>
          <p className="text-sm text-neutral-400">See the release as friends will. Only you can open these two pages; nothing goes out by looking.</p>
          <Link to={`/preview/${release.id}`} className={bigLink}>
            <span className="font-medium">The release page</span>
            <span className="text-sm text-neutral-400">What friends get once it is out: the cover, the tracks, the player, the lyrics.</span>
          </Link>
          <Link to={`/preview/${release.id}?page=countdown`} className={bigLink}>
            <span className="font-medium">The countdown page</span>
            <span className="text-sm text-neutral-400">
              {time
                ? `What friends see while they wait: it counts down to ${cairoDateTime(time)} (Cairo time).`
                : 'What friends would see while they wait, if you give the release a set time. Without one, the preview counts down from a day ahead.'}
            </span>
          </Link>
        </div>
      </section>

      <StepLinks back={{ to: '../audience', label: 'Back' }} next={{ to: '../publish', label: 'Next: Publish' }} />
    </div>
  )
}
