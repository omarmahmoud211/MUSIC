import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { ErrorNote } from '../components/form.tsx'
import { messageOf } from '../lib/errors.ts'
import { mediaLinks } from '../lib/media.ts'
import { createDraft, deleteRelease, loadReleases, STATUS_LABELS, typeLabel, type ReleaseSummary } from '../lib/releases.ts'
import { releaseState } from '../lib/schedule.ts'
import { cairoDate, cairoDateTime } from '../lib/time.ts'
import { plural } from '../lib/words.ts'
import { card, Chip, Confirm, dangerButton, quietButton } from './parts.tsx'
import { useNow } from './useNow.ts'

// The admin's Releases screen: every release, drafts included, newest first.
// "New release" starts a draft and opens the wizard on it.

const STATUS_TONES = { draft: 'grey', scheduled: 'amber', live: 'green' } as const

export default function Releases() {
  const navigate = useNavigate()
  const [releases, setReleases] = useState<ReleaseSummary[] | null>(null)
  // Addresses of the covers, by their place in storage.
  const [covers, setCovers] = useState<Map<string, string>>(new Map())
  const [loadError, setLoadError] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [starting, setStarting] = useState(false)
  const [reloadCount, setReloadCount] = useState(0)

  const reload = useCallback(() => setReloadCount((count) => count + 1), [])

  useEffect(() => {
    let cancelled = false
    loadReleases().then(
      (next) => {
        if (cancelled) return
        setReleases(next)
        setLoadError(null)
        const paths = next.flatMap((release) => (release.cover_path ? [release.cover_path] : []))
        if (paths.length === 0) return
        mediaLinks(paths).then(
          (links) => {
            if (!cancelled) setCovers(links)
          },
          () => {
            // The list works without pictures.
          },
        )
      },
      (error: unknown) => {
        if (!cancelled) setLoadError(messageOf(error))
      },
    )
    return () => {
      cancelled = true
    }
  }, [reloadCount])

  const start = async () => {
    setStarting(true)
    setActionError(null)
    try {
      const draft = await createDraft()
      void navigate(`/admin/releases/${draft.id}`)
    } catch (error) {
      setActionError(messageOf(error))
      setStarting(false)
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-2xl font-bold">Releases</h1>
        <button
          type="button"
          onClick={() => void start()}
          disabled={starting}
          className="rounded-full bg-emerald-500 px-4 py-2 text-sm font-bold text-black disabled:opacity-50"
        >
          {starting ? 'Starting…' : 'New release'}
        </button>
      </div>

      {(actionError || loadError) && <ErrorNote>{actionError ?? loadError}</ErrorNote>}

      {!releases ? (
        loadError ? (
          <button type="button" onClick={reload} className={`${quietButton} self-start`}>
            Try again
          </button>
        ) : (
          <p className="text-neutral-400">Loading…</p>
        )
      ) : releases.length === 0 ? (
        <p className="text-sm text-neutral-400">
          No releases yet. Press New release to start your first one. It stays a draft, hidden from friends, until you publish it.
        </p>
      ) : (
        <ul className="flex flex-col gap-3">
          {releases.map((release) => (
            <ReleaseCard
              key={release.id}
              release={release}
              cover={release.cover_path ? covers.get(release.cover_path) : undefined}
              onDeleted={() => {
                setActionError(null)
                setReleases((current) => current && current.filter((other) => other.id !== release.id))
              }}
              onError={(message) => {
                setActionError(message)
                reload()
              }}
            />
          ))}
        </ul>
      )}
    </div>
  )
}

function ReleaseCard({
  release,
  cover,
  onDeleted,
  onError,
}: {
  release: ReleaseSummary
  // The address of the cover picture, once known.
  cover: string | undefined
  onDeleted: () => void
  onError: (message: string) => void
}) {
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const now = useNow()
  const title = release.title.trim()
  // A scheduled release whose time has come is out, whatever its status says.
  const state = releaseState(release, now)
  const address = `/admin/releases/${release.id}`

  const remove = async () => {
    setBusy(true)
    try {
      await deleteRelease(release.id)
      onDeleted()
    } catch (error) {
      onError(messageOf(error))
      setBusy(false)
      setAsking(false)
    }
  }

  return (
    <li className={`flex flex-col gap-3 ${card}`}>
      <div className="flex items-center gap-3">
        <Link to={address} tabIndex={-1} aria-hidden="true" className="h-16 w-16 shrink-0 overflow-hidden rounded-lg border border-neutral-800 bg-neutral-950">
          {cover ? (
            <img src={cover} alt="" className="h-full w-full object-cover" />
          ) : (
            <span className="flex h-full items-center justify-center text-neutral-600">
              <svg viewBox="0 0 24 24" className="h-7 w-7" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
                <circle cx="12" cy="12" r="8.5" />
                <circle cx="12" cy="12" r="2.5" />
              </svg>
            </span>
          )}
        </Link>
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-2">
            <span className={`truncate font-semibold ${title ? '' : 'text-neutral-500'}`} dir="auto">
              {title || 'Untitled release'}
            </span>
            <Chip tone={STATUS_TONES[state]}>{STATUS_LABELS[state]}</Chip>
          </p>
          <p className="text-sm text-neutral-400">
            {typeLabel(release.type)} · {release.tracks === 0 ? 'no tracks yet' : plural(release.tracks, 'track', 'tracks')} ·{' '}
            {state === 'live' && release.release_at
              ? `out since ${cairoDate(release.release_at)}`
              : state === 'scheduled' && release.release_at
                ? `drops ${cairoDateTime(release.release_at)} (Cairo)`
                : `started ${cairoDate(release.created_at)}`}
          </p>
        </div>
      </div>

      {asking ? (
        <Confirm
          question={
            <>
              Delete {title ? <strong dir="auto">{title}</strong> : 'this untitled release'}?{' '}
              {release.tracks === 0 ? 'Its cover is deleted too.' : `Its cover and its ${plural(release.tracks, 'song', 'songs')} are deleted too.`} This cannot
              be undone.
            </>
          }
          yes="Yes, delete"
          busy={busy}
          onYes={() => void remove()}
          onNo={() => setAsking(false)}
        />
      ) : (
        <div className="flex flex-wrap gap-2">
          <Link to={address} className={quietButton}>
            Edit
          </Link>
          {state === 'live' && (
            <Link to={`/admin/stats/${release.id}`} className={quietButton}>
              Stats
            </Link>
          )}
          {/* A published release has to be taken back first (the Publish step does that). */}
          {release.status === 'draft' && (
            <button type="button" onClick={() => setAsking(true)} className={dangerButton}>
              Delete
            </button>
          )}
        </div>
      )}
    </li>
  )
}
