import { useState, useSyncExternalStore } from 'react'
import { Link } from 'react-router'
import { ErrorNote } from '../../components/form.tsx'
import { messageOf } from '../../lib/errors.ts'
import { publishRelease, unpublishRelease } from '../../lib/releases.ts'
import { cairoDateTime } from '../../lib/time.ts'
import { plural } from '../../lib/words.ts'
import { card, Confirm, dangerButton, quietButton } from '../parts.tsx'
import { useWizard } from './wizard.ts'

// The last wizard step: putting the release out, and taking it back. The
// database checks the same three things again before it lets a release out
// (a title, a cover, a track), so this list only says what is still missing.

export default function Publish() {
  const { release, update, work } = useWizard()
  const list = useSyncExternalStore(work.tracks.subscribe, work.tracks.state)
  const jobs = useSyncExternalStore(work.uploads.subscribe, work.uploads.jobs)
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const title = release.title.trim()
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
  const out = release.status !== 'draft'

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
      setAsking(false)
    }
  }

  return (
    <div className="flex flex-col gap-8">
      <section aria-labelledby="publish-heading" className="flex flex-col gap-4">
        <h2 id="publish-heading" className="text-lg font-semibold">
          Publish
        </h2>

        {error && <ErrorNote>{error}</ErrorNote>}

        {out ? (
          <div className={`flex flex-col gap-4 ${card}`}>
            <p className="font-medium text-emerald-300">
              This release is out{release.release_at ? `. It came out on ${cairoDateTime(release.release_at)} (Cairo time)` : ''}.
            </p>
            <p className="text-sm text-neutral-400">
              Every friend sees it on their first page. What you change in the other steps shows for them right away.
            </p>
            <Link to={`/release/${release.id}`} className={`${quietButton} self-start`}>
              See it as friends do
            </Link>

            {asking ? (
              <Confirm
                question={
                  <>
                    Take <strong dir="auto">{title || 'this release'}</strong> back? It becomes a draft and friends cannot open it any more. A friend who has it
                    open right now may keep what their phone already loaded for up to an hour.
                  </>
                }
                yes="Yes, take it back"
                busy={busy}
                onYes={() => void run(unpublishRelease)}
                onNo={() => setAsking(false)}
              />
            ) : (
              <button type="button" onClick={() => setAsking(true)} className={`${dangerButton} self-start`}>
                Take it back to a draft
              </button>
            )}
          </div>
        ) : (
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

            <p className="text-sm text-neutral-400">
              {release.release_at
                ? `It was out before (first on ${cairoDateTime(release.release_at)}, Cairo time) and keeps that date. `
                : 'Publishing puts it out right now. '}
              Every friend sees it. Picking a date, and who gets it, comes with a later step.
            </p>

            {asking ? (
              <div role="group" className="flex flex-col gap-3 rounded-xl bg-emerald-500/10 p-3">
                <p className="text-sm text-emerald-100">
                  Publish <strong dir="auto">{title}</strong> now? Every friend can open it from this moment.
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void run(publishRelease)}
                    disabled={busy}
                    className="rounded-full bg-emerald-500 px-4 py-2 text-sm font-bold text-black disabled:opacity-50"
                  >
                    {busy ? 'One moment…' : 'Yes, publish'}
                  </button>
                  <button type="button" onClick={() => setAsking(false)} disabled={busy} className={quietButton}>
                    Cancel
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setAsking(true)}
                disabled={!ready}
                className="self-start rounded-full bg-emerald-500 px-5 py-3 text-base font-bold text-black disabled:opacity-40"
              >
                Publish now
              </button>
            )}
            {!ready && <p className="text-sm text-neutral-400">The button wakes up when nothing is missing.</p>}
          </div>
        )}
      </section>

      <div className="flex items-center gap-3">
        <Link to="../look" className="rounded-full bg-neutral-800 px-5 py-3 text-center text-base font-medium text-neutral-100">
          Back
        </Link>
        <Link to="/admin/releases" className="flex-1 rounded-full bg-neutral-800 px-5 py-3 text-center text-base font-medium text-neutral-100">
          All releases
        </Link>
      </div>
    </div>
  )
}
