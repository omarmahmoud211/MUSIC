import { useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router'
import { useAuth } from '../auth/AuthContext.ts'
import Cover from '../components/Cover.tsx'
import Shell from '../components/Shell.tsx'
import { useMediaLinks } from '../components/useMediaLinks.ts'
import type { Credit } from '../lib/credits.ts'
import { messageOf } from '../lib/errors.ts'
import { knownRelease, loadReleaseView, type ReleaseView } from '../lib/library.ts'
import { mediaLinks } from '../lib/media.ts'
import { typeLabel } from '../lib/releaseInfo.ts'
import { creditLines, formatDuration, formatFeatures, formatTotal } from '../lib/songs.ts'
import { ownDate } from '../lib/time.ts'
import { plural } from '../lib/words.ts'
import { player, playerTracks, usePlayer } from '../player/app.ts'
import { PlayingBars } from '../player/ui/parts.tsx'
import { PlayReleaseButton, ShuffleReleaseButton } from '../player/ui/ReleaseButtons.tsx'

// The page of one release, in the colors of its cover: the cover, the title,
// the buttons that play it, the tracks (tap one to play from there), and for
// EPs and albums the full credits at the bottom.

type Loaded = { status: 'loading' } | { status: 'missing' } | { status: 'error'; message: string } | { status: 'ready'; view: ReleaseView }

export default function ReleasePage() {
  const { id = '' } = useParams()
  // A fresh copy for each release, so nothing of the last one lingers.
  return <Page key={id} id={id} />
}

function Page({ id }: { id: string }) {
  const { state } = useAuth()
  const asAdmin = state.status === 'signed-in' && state.profile.role === 'admin'
  const [loaded, setLoaded] = useState<Loaded>({ status: 'loading' })
  const [tries, setTries] = useState(0)

  useEffect(() => {
    let cancelled = false
    loadReleaseView(id, asAdmin).then(
      (view) => {
        if (!cancelled) setLoaded(view ? { status: 'ready', view } : { status: 'missing' })
      },
      (error: unknown) => {
        if (!cancelled) setLoaded({ status: 'error', message: messageOf(error) })
      },
    )
    return () => {
      cancelled = true
    }
  }, [id, asAdmin, tries])

  // Coming from Home, the name, cover and colors are known before the tracks arrive.
  const release = loaded.status === 'ready' ? loaded.view.release : loaded.status === 'loading' ? knownRelease(id) : null
  const covers = useMediaLinks([release?.coverPath])
  const view = loaded.status === 'ready' ? loaded.view : null
  const total = view ? view.tracks.reduce((sum, track) => sum + track.durationMs, 0) : 0

  // The songs as the player takes them. Their links are fetched ahead, so
  // that a tap starts the music at once (a phone only lets sound start right
  // inside a tap).
  const queue = useMemo(() => (view ? playerTracks(view.release, view.tracks) : null), [view])
  useEffect(() => {
    if (queue && queue.length > 0) void mediaLinks(queue.map((track) => track.audioPath)).catch(() => undefined)
  }, [queue])
  // The song of this release that is on, if any.
  const onNow = usePlayer((state) => {
    const track = state.queue[state.index]
    return track?.releaseId === id ? track.songId : null
  })
  const sounding = usePlayer((state) => state.status === 'playing')
  const playFrom = (songId: string) => {
    if (!queue) return
    if (songId === onNow) player.toggle()
    else {
      const index = queue.findIndex((track) => track.songId === songId)
      if (index >= 0) player.playQueue(queue, { index })
    }
  }

  return (
    <Shell theme={release?.theme}>
      <main className="mx-auto flex max-w-3xl flex-col gap-10 px-5 pt-4 pb-16">
        {loaded.status === 'missing' && (
          <div className="flex flex-col items-center gap-3 py-24 text-center">
            <h1 className="text-2xl font-bold">No such release</h1>
            <p className="max-w-xs text-muted">It may not be out yet, or it was taken down.</p>
            <Link to="/" className="mt-2 rounded-full bg-accent px-5 py-2.5 font-bold text-on-accent">
              Go to the first page
            </Link>
          </div>
        )}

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

        {loaded.status === 'loading' && !release && <p className="py-24 text-center text-muted">Loading…</p>}

        {release && (
          <section aria-labelledby="release-title" className="flex flex-col items-center gap-6 sm:flex-row sm:items-end sm:gap-8">
            <div className="relative w-full max-w-72 shrink-0 sm:w-64">
              {/* The cover throws its color onto the page under it. */}
              <span aria-hidden="true" className="absolute inset-6 -z-10 translate-y-8 rounded-full bg-accent/35 blur-3xl" />
              <Cover src={release.coverPath ? covers.get(release.coverPath) : undefined} alt={`The cover of ${release.title}`} eager />
            </div>
            <div className="flex min-w-0 flex-col items-center gap-2 text-center sm:items-start sm:text-left">
              <p className="text-xs font-semibold tracking-[0.2em] text-accent uppercase">{typeLabel(release.type)}</p>
              <h1 id="release-title" className="text-4xl font-extrabold tracking-tight break-words sm:text-6xl" dir="auto">
                {release.title}
              </h1>
              <p className="text-muted">
                {view && `${plural(view.tracks.length, 'track', 'tracks')} · ${formatTotal(total)} · `}
                {ownDate(release.releaseAt)}
              </p>
              {view && (
                <div className="mt-2 flex flex-wrap items-center justify-center gap-3 sm:justify-start">
                  <PlayReleaseButton releaseId={release.id} tracks={queue} />
                  {view.tracks.length > 1 && <ShuffleReleaseButton tracks={queue} />}
                </div>
              )}
              {asAdmin && (
                <Link to={`/admin/releases/${release.id}`} className="mt-1 text-sm text-muted underline underline-offset-4">
                  Edit this release
                </Link>
              )}
            </div>
          </section>
        )}

        {view && (
          <section aria-labelledby="tracks-heading">
            <h2 id="tracks-heading" className="sr-only">
              Tracks
            </h2>
            <ol className="flex flex-col">
              {view.tracks.map((track, index) => {
                const on = track.songId === onNow
                return (
                  <li key={track.songId} className="border-b border-ink/10 last:border-b-0">
                    <button
                      type="button"
                      onClick={() => playFrom(track.songId)}
                      disabled={!track.audioPath}
                      aria-current={on ? 'true' : undefined}
                      className="react react-soft flex w-full items-baseline gap-4 rounded-xl px-1 py-3.5 text-left"
                    >
                      <span className="flex w-6 shrink-0 justify-end text-sm text-muted tabular-nums">{on ? <PlayingBars moving={sounding} /> : index + 1}</span>
                      <span className={`min-w-0 flex-1 break-words ${on ? 'text-accent' : ''}`} dir="auto">
                        <span className="font-medium">{track.title}</span>
                        {track.features.length > 0 && <span className="text-muted"> feat. {formatFeatures(track.features)}</span>}
                      </span>
                      <span className="shrink-0 text-sm text-muted tabular-nums">{formatDuration(track.durationMs)}</span>
                    </button>
                  </li>
                )
              })}
            </ol>
          </section>
        )}

        {/* A single's credits open from the player instead. */}
        {view && release && release.type !== 'single' && (view.credits.length > 0 || view.songCredits.length > 0) && (
          <section aria-labelledby="credits-heading" className="flex flex-col gap-5 border-t border-ink/10 pt-8">
            <h2 id="credits-heading" className="text-lg font-semibold">
              Credits
            </h2>
            {view.credits.length > 0 && <CreditList credits={view.credits} />}
            {view.songCredits.map((song) => (
              <div key={song.songId} className="flex flex-col gap-2">
                <h3 className="font-medium" dir="auto">
                  {song.title}
                </h3>
                <CreditList credits={song.credits} />
              </div>
            ))}
          </section>
        )}
      </main>
    </Shell>
  )
}

function CreditList({ credits }: { credits: Credit[] }) {
  return (
    <dl className="flex flex-col gap-1.5 text-sm">
      {creditLines(credits).map((line) => (
        <div key={line.role} className="flex gap-3">
          <dt className="w-28 shrink-0 text-muted" dir="auto">
            {line.role}
          </dt>
          <dd className="min-w-0 break-words" dir="auto">
            {line.names.join(', ')}
          </dd>
        </div>
      ))}
    </dl>
  )
}
