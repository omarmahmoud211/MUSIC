import { useState, useSyncExternalStore, type ReactNode } from 'react'
import { Link } from 'react-router'
import { ErrorNote } from '../../components/form.tsx'
import { messageOf } from '../../lib/errors.ts'
import { publishRelease, scheduleRelease, unpublishRelease } from '../../lib/releases.ts'
import { plannedAt, releaseState, SCHEDULE_AHEAD_MS } from '../../lib/schedule.ts'
import { cairoDateTime, timeLeft } from '../../lib/time.ts'
import { plural } from '../../lib/words.ts'
import { card, Confirm, dangerButton, quietButton } from '../parts.tsx'
import { useNow } from '../useNow.ts'
import { useWizard } from './wizard.ts'

// The last wizard step: putting the release out (now, or at the time picked
// on the Audience step), and taking it back. The database checks the same
// three things again before it lets a release out (a title, a cover, a
// track), so this list only says what is still missing.

type Asking = 'publish' | 'schedule' | 'take back' | null

const goButton = 'rounded-full bg-emerald-500 px-5 py-3 text-base font-bold text-black disabled:opacity-40'

// A yes / no question in green, for the two ways of putting a release out.
function Go({ question, yes, busy, onYes, onNo }: { question: ReactNode; yes: string; busy: boolean; onYes: () => void; onNo: () => void }) {
  return (
    <div role="group" className="flex flex-col gap-3 rounded-xl bg-emerald-500/10 p-3">
      <p className="text-sm text-emerald-100">{question}</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={onYes} disabled={busy} className="rounded-full bg-emerald-500 px-4 py-2 text-sm font-bold text-black disabled:opacity-50">
          {busy ? 'One moment…' : yes}
        </button>
        <button type="button" onClick={onNo} disabled={busy} className={quietButton}>
          Cancel
        </button>
      </div>
    </div>
  )
}

export default function Publish() {
  const { release, update, work } = useWizard()
  const list = useSyncExternalStore(work.tracks.subscribe, work.tracks.state)
  const jobs = useSyncExternalStore(work.uploads.subscribe, work.uploads.jobs)
  const [asking, setAsking] = useState<Asking>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const title = release.title.trim()
  const name = <strong dir="auto">{title || 'this release'}</strong>
  const adding = jobs.filter((job) => job.stage !== 'failed').length
  const needs = [
    { name: 'title', ok: title !== '', done: 'It has a title', missing: 'It needs a title', to: '..', fix: 'Add one in Basics' },
    {
      name: 'cover',
      ok: release.cover_path !== null && release.cover_blur_path !== null,
      done: 'It has a cover',
      missing: 'It needs a cover',
      to: '..',
      fix: 'Add one in Basics',
    },
    {
      name: 'tracks',
      ok: list.tracks.length > 0,
      done: `It has ${plural(list.tracks.length, 'track', 'tracks')}`,
      missing: list.status === 'loading' ? 'Looking for its tracks…' : 'It needs at least one track',
      to: '../tracks',
      fix: 'Add songs in Tracks',
    },
  ]
  const ready = needs.every((need) => need.ok)
  const now = useNow()
  // A scheduled release whose time has come is out, whatever its status says.
  const state = releaseState(release, now)
  const planned = plannedAt(release, now)
  const plannedOk = planned !== null && new Date(planned).getTime() > now + SCHEDULE_AHEAD_MS
  const everyone = release.audience_mode === 'everyone'
  const who = everyone ? 'Every friend' : 'Each friend you ticked'
  const audienceLink = (
    <Link to="../audience" className="underline underline-offset-4">
      {everyone ? 'Change who gets it' : 'See who is ticked'}
    </Link>
  )

  const run = async (change: (id: string) => Promise<typeof release>) => {
    setBusy(true)
    setError(null)
    try {
      // Titles still being saved must arrive first.
      await work.flush()
      update(await change(release.id))
    } catch (problem) {
      setError(messageOf(problem))
    } finally {
      setBusy(false)
      setAsking(null)
    }
  }

  const takeBack =
    asking === 'take back' ? (
      <Confirm
        question={
          <>
            Take {name} back? It becomes a draft and friends cannot open it any more.{' '}
            {state === 'live' ? 'A friend who has it open right now may keep what their phone already loaded for up to an hour.' : 'Their countdown page goes away.'}
          </>
        }
        yes="Yes, take it back"
        busy={busy}
        onYes={() => void run(unpublishRelease)}
        onNo={() => setAsking(null)}
      />
    ) : (
      <button type="button" onClick={() => setAsking('take back')} className={`${dangerButton} self-start`}>
        Take it back to a draft
      </button>
    )

  return (
    <div className="flex flex-col gap-8">
      <section aria-labelledby="publish-heading" className="flex flex-col gap-4">
        <h2 id="publish-heading" className="text-lg font-semibold">
          Publish
        </h2>

        {error && <ErrorNote>{error}</ErrorNote>}

        {state === 'live' && (
          <div className={`flex flex-col gap-4 ${card}`}>
            <p className="font-medium text-emerald-300">
              This release is out{release.release_at ? `. It came out on ${cairoDateTime(release.release_at)} (Cairo time)` : ''}.
            </p>
            <p className="text-sm text-neutral-400">
              {who} sees it on their first page. What you change in the other steps shows for them right away. {audienceLink}
            </p>
            <Link to={`/release/${release.id}`} className={`${quietButton} self-start`}>
              See it as friends do
            </Link>
            {takeBack}
          </div>
        )}

        {state === 'scheduled' && (
          <div className={`flex flex-col gap-4 ${card}`}>
            <p className="font-medium text-amber-300">
              Scheduled for {cairoDateTime(release.release_at ?? '')} (Cairo time). That is in {timeLeft(release.release_at ?? '', now) ?? 'a moment'}.
            </p>
            <p className="text-sm text-neutral-400">
              {who} sees a countdown page until then, and gets the release by itself at that moment. Nobody can play a song before it. {audienceLink}
            </p>
            <div className="flex flex-wrap gap-2">
              <Link to={`/release/${release.id}`} className={quietButton}>
                See the countdown as friends do
              </Link>
              <Link to="../audience" className={quietButton}>
                Change the time
              </Link>
            </div>
            {asking === 'publish' ? (
              <Go
                question={<>Publish {name} now, without waiting for its time? {who} can open it from this moment.</>}
                yes="Yes, publish now"
                busy={busy}
                onYes={() => void run(publishRelease)}
                onNo={() => setAsking(null)}
              />
            ) : (
              asking === null && (
                <button type="button" onClick={() => setAsking('publish')} className={`${quietButton} self-start`}>
                  Publish now instead
                </button>
              )
            )}
            {asking !== 'publish' && takeBack}
          </div>
        )}

        {state === 'draft' && (
          <div className={`flex flex-col gap-4 ${card}`}>
            <ul aria-label="What a release needs" className="flex flex-col gap-2">
              {needs.map((need) => (
                <li key={need.name} data-need={need.name} data-ok={need.ok} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span
                    aria-hidden="true"
                    className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-sm font-bold ${
                      need.ok ? 'bg-emerald-500/20 text-emerald-300' : 'bg-neutral-800 text-neutral-400'
                    }`}
                  >
                    {need.ok ? '✓' : '·'}
                  </span>
                  <span className={need.ok ? '' : 'text-neutral-300'}>{need.ok ? need.done : need.missing}</span>
                  {!need.ok && (
                    <Link to={need.to} className="text-sm text-neutral-400 underline underline-offset-4">
                      {need.fix}
                    </Link>
                  )}
                </li>
              ))}
            </ul>

            {adding > 0 && (
              <p role="status" className="rounded-xl bg-amber-500/10 px-4 py-3 text-sm text-amber-200">
                {plural(adding, 'song is', 'songs are')} still being added. Wait until {adding === 1 ? 'it is' : 'they are'} done, or publish without{' '}
                {adding === 1 ? 'it' : 'them'}.
              </p>
            )}

            <p data-plan="" className="text-sm text-neutral-400">
              {planned
                ? `It is planned for ${cairoDateTime(planned)} (Cairo time). Scheduling it starts the countdown for friends. `
                : release.release_at
                  ? `It was out before (first on ${cairoDateTime(release.release_at)}, Cairo time) and keeps that date. `
                  : 'Publishing puts it out right now. To put it out at a set time instead, pick one on the Audience step. '}
              {who} gets it. {audienceLink}
            </p>
            {planned && !plannedOk && (
              <p className="text-sm text-amber-300">
                The planned time is only a moment away.{' '}
                <Link to="../audience" className="underline underline-offset-4">
                  Pick a later one
                </Link>
                , or publish now.
              </p>
            )}

            {asking === 'schedule' && planned && (
              <Go
                question={
                  <>
                    Schedule {name} for {cairoDateTime(planned)} (Cairo time)? {who} sees the countdown from this moment, and gets the release at that time.
                  </>
                }
                yes="Yes, schedule it"
                busy={busy}
                onYes={() => void run((id) => scheduleRelease(id, planned))}
                onNo={() => setAsking(null)}
              />
            )}
            {asking === 'publish' && (
              <Go
                question={<>Publish {name} now? {who} can open it from this moment.</>}
                yes="Yes, publish"
                busy={busy}
                onYes={() => void run(publishRelease)}
                onNo={() => setAsking(null)}
              />
            )}
            {asking === null && (
              <div className="flex flex-wrap items-center gap-3">
                {planned && (
                  <button type="button" onClick={() => setAsking('schedule')} disabled={!ready || !plannedOk} className={goButton}>
                    Schedule it
                  </button>
                )}
                <button type="button" onClick={() => setAsking('publish')} disabled={!ready} className={planned ? quietButton : goButton}>
                  {planned ? 'Publish now instead' : 'Publish now'}
                </button>
              </div>
            )}
            {!ready && <p className="text-sm text-neutral-400">The {planned ? 'buttons wake' : 'button wakes'} up when nothing is missing.</p>}
          </div>
        )}
      </section>

      <div className="flex items-center gap-3">
        <Link to="../preview" className="rounded-full bg-neutral-800 px-5 py-3 text-center text-base font-medium text-neutral-100">
          Back
        </Link>
        <Link to="/admin/releases" className="flex-1 rounded-full bg-neutral-800 px-5 py-3 text-center text-base font-medium text-neutral-100">
          All releases
        </Link>
      </div>
    </div>
  )
}
