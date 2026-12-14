import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { useAuth } from '../auth/AuthContext.ts'
import Cover from '../components/Cover.tsx'
import Shell from '../components/Shell.tsx'
import { useMediaLinks } from '../components/useMediaLinks.ts'
import { messageOf } from '../lib/errors.ts'
import { describeRelease, loadLibrary, type LibraryRelease } from '../lib/library.ts'
import { typeLabel } from '../lib/releaseInfo.ts'
import { ownDate } from '../lib/time.ts'

// The first screen after logging in: the newest release, big and in its own
// colors, and under it every release that is out. Later steps add the
// upcoming drops, who is listening now and the activity feed.

type Loaded = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; releases: LibraryRelease[] }

export default function Home() {
  const { state } = useAuth()
  const asAdmin = state.status === 'signed-in' && state.profile.role === 'admin'
  const [loaded, setLoaded] = useState<Loaded>({ status: 'loading' })
  const [tries, setTries] = useState(0)

  useEffect(() => {
    let cancelled = false
    loadLibrary(asAdmin).then(
      (releases) => {
        if (!cancelled) setLoaded({ status: 'ready', releases })
      },
      (error: unknown) => {
        if (!cancelled) setLoaded({ status: 'error', message: messageOf(error) })
      },
    )
    return () => {
      cancelled = true
    }
  }, [asAdmin, tries])

  const releases = loaded.status === 'ready' ? loaded.releases : []
  const covers = useMediaLinks(releases.map((release) => release.coverPath))
  const newest = releases.at(0)

  return (
    <Shell theme={newest?.theme}>
      <main className="mx-auto flex max-w-5xl flex-col gap-12 px-5 pt-4 pb-16">
        {loaded.status === 'loading' && <p className="py-24 text-center text-muted">Loading…</p>}

        {loaded.status === 'error' && (
          <div className="flex flex-col items-center gap-4 py-24 text-center">
            <p role="alert">{loaded.message}</p>
            <button
              type="button"
              onClick={() => {
                setLoaded({ status: 'loading' })
                setTries((count) => count + 1)
              }}
              className="rounded-full bg-accent px-5 py-2.5 font-bold text-on-accent"
            >
              Try again
            </button>
          </div>
        )}

        {loaded.status === 'ready' && !newest && (
          <div className="flex flex-col items-center gap-3 py-24 text-center">
            <h1 className="text-2xl font-bold">Nothing out yet</h1>
            <p className="max-w-xs text-muted">When a release drops, it shows up here.</p>
            {asAdmin && (
              <Link to="/admin/releases" className="mt-2 rounded-full bg-accent px-5 py-2.5 font-bold text-on-accent">
                Go to your releases
              </Link>
            )}
          </div>
        )}

        {newest && (
          <section aria-labelledby="newest-title" className="flex flex-col items-center gap-6 sm:flex-row sm:items-end sm:gap-8">
            <Link to={`/release/${newest.id}`} tabIndex={-1} aria-hidden="true" className="w-full max-w-72 shrink-0 sm:w-64">
              <Cover src={newest.coverPath ? covers.get(newest.coverPath) : undefined} eager />
            </Link>
            <div className="flex min-w-0 flex-col items-center gap-3 text-center sm:items-start sm:text-left">
              <p className="text-xs font-semibold tracking-[0.2em] text-accent uppercase">Latest release</p>
              <h1 id="newest-title" className="text-3xl font-bold break-words sm:text-5xl" dir="auto">
                {newest.title}
              </h1>
              <p className="text-muted">
                {describeRelease(newest.type, newest.tracks)} · {ownDate(newest.releaseAt)}
              </p>
              <Link to={`/release/${newest.id}`} className="mt-2 rounded-full bg-accent px-7 py-3 font-bold text-on-accent">
                Open
              </Link>
            </div>
          </section>
        )}

        {/* With one release the big one above is the whole list. */}
        {releases.length > 1 && (
          <section aria-labelledby="all-heading" className="flex flex-col gap-4">
            <h2 id="all-heading" className="text-lg font-semibold">
              All releases
            </h2>
            <ul className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 md:grid-cols-4">
              {releases.map((release) => (
                <li key={release.id} className="min-w-0">
                  <Link to={`/release/${release.id}`} className="flex flex-col gap-2 rounded-xl">
                    <Cover src={release.coverPath ? covers.get(release.coverPath) : undefined} />
                    <span className="flex flex-col">
                      <span className="truncate font-medium" dir="auto">
                        {release.title}
                      </span>
                      <span className="text-sm text-muted">
                        {typeLabel(release.type)} · {ownDate(release.releaseAt).slice(-4)}
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}
      </main>
    </Shell>
  )
}
