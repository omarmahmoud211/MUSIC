import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import { Link, NavLink, Outlet, useMatch, useParams } from 'react-router'
import { ErrorNote } from '../../components/form.tsx'
import { messageOf } from '../../lib/errors.ts'
import { loadRelease, STATUS_LABELS, typeLabel, type Release } from '../../lib/releases.ts'
import { releaseState } from '../../lib/schedule.ts'
import { cairoDateTime } from '../../lib/time.ts'
import { plural } from '../../lib/words.ts'
import { Chip, quietButton } from '../parts.tsx'
import { useFlushOnLeave } from '../useFlushOnLeave.ts'
import { useNow } from '../useNow.ts'
import type { WizardContext } from './wizard.ts'
import { createReleaseWork } from './work.ts'

// The frame around the steps of one release: it loads the release, shows its
// name and state, and hands it to the step on screen. A later build step adds
// one more wizard step here (extras).

type Loaded = { status: 'loading' } | { status: 'missing' } | { status: 'error'; message: string } | { status: 'ready'; release: Release }

// The steps, in order. `end` marks a step whose address is the start of the
// addresses of other steps.
const STEPS = [
  { to: '.', label: 'Basics', end: true },
  { to: 'tracks', label: 'Tracks', end: false },
  { to: 'look', label: 'Look', end: false },
  { to: 'audience', label: 'Audience', end: false },
  { to: 'preview', label: 'Preview', end: false },
  { to: 'publish', label: 'Publish', end: false },
]

const STATUS_TONES = { draft: 'grey', scheduled: 'amber', live: 'green' } as const

export default function ReleaseWizard() {
  const { id = '' } = useParams()
  // A fresh copy for each release, so nothing of the last one lingers.
  return <Wizard key={id} id={id} />
}

const back = (
  <Link to="/admin/releases" className="self-start text-sm text-neutral-400 underline underline-offset-4">
    ← All releases
  </Link>
)

function Wizard({ id }: { id: string }) {
  const [loaded, setLoaded] = useState<Loaded>({ status: 'loading' })
  const [tries, setTries] = useState(0)
  // Always the same function, so work that finishes later can still use it.
  const update = useCallback(
    (saved: Partial<Release>) =>
      setLoaded((current) => (current.status === 'ready' ? { status: 'ready', release: { ...current.release, ...saved } } : current)),
    [],
  )

  useEffect(() => {
    let cancelled = false
    loadRelease(id).then(
      (release) => {
        if (!cancelled) setLoaded(release ? { status: 'ready', release } : { status: 'missing' })
      },
      (error: unknown) => {
        if (!cancelled) setLoaded({ status: 'error', message: messageOf(error) })
      },
    )
    return () => {
      cancelled = true
    }
  }, [id, tries])

  if (loaded.status !== 'ready') {
    return (
      <div className="flex flex-col gap-6">
        {back}
        {loaded.status === 'loading' && <p className="text-neutral-400">Loading…</p>}
        {loaded.status === 'missing' && (
          <>
            <h1 className="text-2xl font-bold">No such release</h1>
            <p className="text-neutral-400">It may have been deleted.</p>
          </>
        )}
        {loaded.status === 'error' && (
          <>
            <ErrorNote>{loaded.message}</ErrorNote>
            <button
              type="button"
              onClick={() => {
                setLoaded({ status: 'loading' })
                setTries((count) => count + 1)
              }}
              className={`${quietButton} self-start`}
            >
              Try again
            </button>
          </>
        )}
      </div>
    )
  }

  return <Steps release={loaded.release} update={update} />
}

function Steps({ release, update }: { release: Release; update: (saved: Partial<Release>) => void }) {
  const now = useNow()
  // One for as long as this release is open.
  const [work] = useState(() => createReleaseWork(release.id, release.type, (type) => update({ type })))

  useEffect(() => {
    void work.tracks.load()
    // Leaving the release stops the songs that are still being added.
    return () => work.uploads.stop()
  }, [work])
  // The Basics step can change the type too.
  useEffect(() => work.noteType(release.type), [work, release.type])
  useFlushOnLeave(work)

  const jobs = useSyncExternalStore(work.uploads.subscribe, work.uploads.jobs)
  const adding = jobs.filter((job) => job.stage !== 'failed').length
  const failed = jobs.length - adding
  const busy = adding > 0
  // Closing or reloading the page would stop the uploads, so the browser asks first.
  useEffect(() => {
    if (!busy) return
    const ask = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', ask)
    return () => window.removeEventListener('beforeunload', ask)
  }, [busy])
  // The Tracks step shows the songs being added itself.
  const onTracks = useMatch('/admin/releases/:id/tracks') !== null

  const context: WizardContext = { release, update, work }
  // A scheduled release whose time has come is out, whatever its status says.
  const state = releaseState(release, now)

  return (
    <div className="flex flex-col gap-6">
      {back}
      <div className="flex flex-col gap-2">
        <h1 className={`text-2xl font-bold break-words ${release.title.trim() ? '' : 'text-neutral-500'}`} dir="auto">
          {release.title.trim() || 'Untitled release'}
        </h1>
        <p className="flex flex-wrap items-center gap-2 text-sm text-neutral-400">
          <Chip tone={STATUS_TONES[state]}>{STATUS_LABELS[state]}</Chip>
          {typeLabel(release.type)}
          {state === 'draft' && <span>· Friends cannot see a draft.</span>}
          {state === 'scheduled' && <span>· Friends see a countdown to {cairoDateTime(release.release_at ?? '')} (Cairo time).</span>}
          {state === 'live' && <span>· Friends can see it.</span>}
        </p>
      </div>

      {/* Six steps do not fit side by side on a phone: there they stand in two rows of three. */}
      <nav aria-label="Steps of this release" className="grid grid-cols-3 gap-2 sm:grid-cols-6">
        {STEPS.map((step) => (
          <NavLink
            key={step.label}
            to={step.to}
            end={step.end}
            className={({ isActive }) =>
              `rounded-xl border px-1 py-2.5 text-center text-sm font-medium ${
                isActive ? 'border-emerald-400 bg-emerald-500/10 text-emerald-300' : 'border-neutral-700 text-neutral-300'
              }`
            }
          >
            {step.label}
          </NavLink>
        ))}
      </nav>

      {!onTracks && jobs.length > 0 && (
        <p role="status" className="rounded-xl bg-amber-500/10 px-4 py-3 text-sm text-amber-200">
          {busy
            ? `Adding ${plural(adding, 'song', 'songs')}… Keep this release open until ${adding === 1 ? 'it is' : 'they are'} done. `
            : `${plural(failed, 'song', 'songs')} could not be added. `}
          <Link to="tracks" className="underline underline-offset-4">
            {busy ? 'See how far it is' : 'See why'}
          </Link>
        </p>
      )}

      <Outlet context={context} />
    </div>
  )
}
