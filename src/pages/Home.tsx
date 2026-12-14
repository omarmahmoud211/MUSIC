import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { useAuth } from '../auth/AuthContext.ts'
import { ActivityFeed, ListeningStrip } from '../friends/HomeFriends.tsx'
import { SmallCountdown } from '../components/Countdown.tsx'
import Cover from '../components/Cover.tsx'
import InstallReminder from '../components/InstallReminder.tsx'
import Shell from '../components/Shell.tsx'
import { useMediaLinks } from '../components/useMediaLinks.ts'
import { messageOf } from '../lib/errors.ts'
import { looksOf } from '../lib/extraView.ts'
import { describeRelease, loadLibrary, loadReleaseView, type LibraryRelease } from '../lib/library.ts'
import { mediaLinks } from '../lib/media.ts'
import { typeLabel } from '../lib/releaseInfo.ts'
import { ownDate, ownDateTime } from '../lib/time.ts'
import { loadUpcoming, type Upcoming } from '../lib/upcoming.ts'
import { plural } from '../lib/words.ts'
import { playerTracks } from '../player/app.ts'
import type { PlayerTrack } from '../player/player.ts'
import { PlayReleaseButton } from '../player/ui/ReleaseButtons.tsx'

// The first screen after logging in: the newest release, big and in its own
// colors, then the drops that are on their way with their countdowns, and
// under them every release that is out. Later steps add who is listening now
// and the activity feed.

type Loaded = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; releases: LibraryRelease[] }

export default function Home() {
  const { state } = useAuth()
  const asAdmin = state.status === 'signed-in' && state.profile.role === 'admin'
  const [loaded, setLoaded] = useState<Loaded>({ status: 'loading' })
  const [tries, setTries] = useState(0)
  const [dropped, setDropped] = useState(0)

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

  // What is on its way. When this cannot be loaded the rest of the page still shows.
  const [coming, setComing] = useState<Upcoming[]>([])
  useEffect(() => {
    let cancelled = false
    loadUpcoming().then(
      (list) => {
        if (!cancelled) setComing(list)
      },
      () => undefined,
    )
    return () => {
      cancelled = true
    }
  }, [tries])
  // A countdown reached zero: a moment later the release is out, and the page loads again.
  useEffect(() => {
    if (dropped === 0) return
    const timer = setTimeout(() => setTries((count) => count + 1), 1500)
    return () => clearTimeout(timer)
  }, [dropped])

  const releases = loaded.status === 'ready' ? loaded.releases : []
  const titleOf = (releaseId: string) => releases.find((release) => release.id === releaseId)?.title ?? null
  const covers = useMediaLinks([...releases.map((release) => release.coverPath), ...coming.map((release) => release.coverBlurPath)])
  const newest = releases.at(0)
  const newestId = newest?.id

  // The songs of the newest release are fetched ahead, with their links, so
  // that its Play button starts the music the moment it is tapped (a phone
  // only lets sound start right inside a tap).
  const [ready, setReady] = useState<{ id: string; tracks: PlayerTrack[] } | null>(null)
  useEffect(() => {
    if (!newestId) return
    let cancelled = false
    loadReleaseView(newestId, asAdmin).then(
      (view) => {
        if (cancelled || !view) return
        const tracks = playerTracks(view.release, view.tracks, looksOf(view.extras))
        setReady({ id: newestId, tracks })
        void mediaLinks(tracks.map((track) => track.audioPath)).catch(() => undefined)
      },
      () => undefined,
    )
    return () => {
      cancelled = true
    }
  }, [newestId, asAdmin])

  return (
    <Shell theme={newest?.theme ?? coming.at(0)?.theme}>
      <main className="mx-auto flex max-w-5xl flex-col gap-12 px-5 pt-4 pb-16">
        <InstallReminder />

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

        {loaded.status === 'ready' && !newest && coming.length === 0 && (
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
            <Link to={`/release/${newest.id}`} tabIndex={-1} aria-hidden="true" className="react react-soft relative block w-full max-w-72 shrink-0 rounded-xl sm:w-64">
              {/* The cover throws its color onto the page under it. */}
              <span aria-hidden="true" className="absolute inset-6 -z-10 translate-y-8 rounded-full bg-accent/35 blur-3xl" />
              <Cover src={newest.coverPath ? covers.get(newest.coverPath) : undefined} eager />
            </Link>
            <div className="flex min-w-0 flex-col items-center gap-3 text-center sm:items-start sm:text-left">
              <p className="text-xs font-semibold tracking-[0.2em] text-accent uppercase">Latest release</p>
              <h1 id="newest-title" className="text-4xl font-extrabold tracking-tight break-words sm:text-6xl" dir="auto">
                {newest.title}
              </h1>
              <p className="text-muted">
                {describeRelease(newest.type, newest.tracks)} · {ownDate(newest.releaseAt)}
              </p>
              <div className="mt-2 flex flex-wrap items-center justify-center gap-3 sm:justify-start">
                <PlayReleaseButton releaseId={newest.id} tracks={ready?.id === newest.id ? ready.tracks : null} />
                <Link to={`/release/${newest.id}`} className="react glass rounded-full px-6 py-3 font-semibold">
                  Open
                </Link>
              </div>
            </div>
          </section>
        )}

        {coming.length > 0 && (
          <section aria-labelledby="coming-heading" className="flex flex-col gap-4">
            <h2 id="coming-heading" className="text-lg font-semibold">
              Coming up
            </h2>
            <ul className="grid gap-3 sm:grid-cols-2">
              {coming.map((release) => (
                <li key={release.id} className="min-w-0">
                  <Link to={`/release/${release.id}`} className="react react-soft flex items-center gap-4 rounded-2xl p-2">
                    <span className="glass block h-20 w-20 shrink-0 overflow-hidden rounded-2xl">
                      {covers.get(release.coverBlurPath) && <img src={covers.get(release.coverBlurPath)} alt="" className="h-full w-full scale-125 object-cover blur-md" />}
                    </span>
                    <span className="flex min-w-0 flex-col">
                      <span className="text-sm text-muted">Drops in</span>
                      <span className="metal-text text-2xl font-extrabold tracking-tight">
                        <SmallCountdown until={release.releaseAt} onZero={() => setDropped((count) => count + 1)} />
                      </span>
                      <span className="text-sm text-muted">
                        {ownDateTime(release.releaseAt)}
                        {release.tracks > 0 && <> · {plural(release.tracks, 'track', 'tracks')}</>}
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}

        {loaded.status === 'ready' && <ListeningStrip titleOf={titleOf} />}

        {/* With one release the big one above is the whole list. */}
        {releases.length > 1 && (
          <section aria-labelledby="all-heading" className="flex flex-col gap-4">
            <h2 id="all-heading" className="text-lg font-semibold">
              All releases
            </h2>
            <ul className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 md:grid-cols-4">
              {releases.map((release) => (
                <li key={release.id} className="min-w-0">
                  <Link to={`/release/${release.id}`} className="react react-soft flex flex-col gap-2 rounded-xl">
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

        {loaded.status === 'ready' && <ActivityFeed titleOf={titleOf} />}
      </main>
    </Shell>
  )
}
