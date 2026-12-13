import { useEffect, useState } from 'react'
import { Link, Outlet, useParams } from 'react-router'
import { ErrorNote } from '../../components/form.tsx'
import { messageOf } from '../../lib/errors.ts'
import { loadRelease, STATUS_LABELS, typeLabel, type Release } from '../../lib/releases.ts'
import { Chip, quietButton } from '../parts.tsx'
import type { WizardContext } from './wizard.ts'

// The frame around the steps of one release: it loads the release, shows its
// name and state, and hands it to the step on screen. Each later build step
// adds a wizard step here (tracks, look, audience and schedule, publish).

type Loaded = { status: 'loading' } | { status: 'missing' } | { status: 'error'; message: string } | { status: 'ready'; release: Release }

export default function ReleaseWizard() {
  const { id = '' } = useParams()
  // A fresh copy for each release, so nothing of the last one lingers.
  return <Wizard key={id} id={id} />
}

const STATUS_TONES = { draft: 'grey', scheduled: 'amber', live: 'green' } as const

function Wizard({ id }: { id: string }) {
  const [loaded, setLoaded] = useState<Loaded>({ status: 'loading' })
  const [tries, setTries] = useState(0)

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

  const back = (
    <Link to="/admin/releases" className="self-start text-sm text-neutral-400 underline underline-offset-4">
      ← All releases
    </Link>
  )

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

  const { release } = loaded
  const context: WizardContext = {
    release,
    update: (saved) =>
      setLoaded((current) => (current.status === 'ready' ? { status: 'ready', release: { ...current.release, ...saved } } : current)),
  }

  return (
    <div className="flex flex-col gap-6">
      {back}
      <div className="flex flex-col gap-2">
        <h1 className={`text-2xl font-bold break-words ${release.title.trim() ? '' : 'text-neutral-500'}`} dir="auto">
          {release.title.trim() || 'Untitled release'}
        </h1>
        <p className="flex flex-wrap items-center gap-2 text-sm text-neutral-400">
          <Chip tone={STATUS_TONES[release.status]}>{STATUS_LABELS[release.status]}</Chip>
          {typeLabel(release.type)}
          {release.status === 'draft' && <span>· Friends cannot see a draft.</span>}
        </p>
      </div>
      <Outlet context={context} />
    </div>
  )
}
