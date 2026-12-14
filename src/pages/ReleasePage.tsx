import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router'
import { useAuth } from '../auth/AuthContext.ts'
import ComingView from '../components/ComingView.tsx'
import Cover from '../components/Cover.tsx'
import Shell from '../components/Shell.tsx'
import { useMediaLinks } from '../components/useMediaLinks.ts'
import { LockedRow } from '../extras/parts.tsx'
import DropRoom from '../friends/DropRoom.tsx'
import RankTracks from '../friends/RankTracks.tsx'
import { ExtraRows, GoalBars } from '../extras/ReleaseExtras.tsx'
import { unlocks, useExtras } from '../extras/unlocks.ts'
import type { Credit } from '../lib/credits.ts'
import { messageOf } from '../lib/errors.ts'
import { behindCount, goalsOf, groupExtras, looksOf } from '../lib/extraView.ts'
import { knownRelease, loadPreview, loadReleaseView, playedSongs, type ReleaseView } from '../lib/library.ts'
import { mediaLinks } from '../lib/media.ts'
import { typeLabel } from '../lib/releaseInfo.ts'
import { creditLines, formatDuration, formatFeatures, formatTotal } from '../lib/songs.ts'
import { ownDate } from '../lib/time.ts'
import { markTourSeen, tourSeen } from '../lib/tour.ts'
import { rollsCredits } from '../lib/tourInfo.ts'
import type { Track } from '../lib/trackRead.ts'
import { loadUpcoming, type Upcoming } from '../lib/upcoming.ts'
import { byEdition, isNew, listMixes, mixCount, withMix, type NamedMix } from '../lib/versionInfo.ts'
import { plural } from '../lib/words.ts'
import { locks, player, playerTracks, usePlayer, useProgress } from '../player/app.ts'
import { PlayingBars } from '../player/ui/parts.tsx'
import { PlayReleaseButton, ShuffleReleaseButton } from '../player/ui/ReleaseButtons.tsx'
import EndCredits from '../tour/EndCredits.tsx'
import Tour from '../tour/Tour.tsx'

// The page of one release, in the colors of its cover: the cover, the title,
// the buttons that play it, the tracks (tap one to play from there), and for
// EPs and albums the full credits at the bottom. The first time a friend
// opens it, the release's tour plays over it.
//
// Tracks added after the release came out stand under a Deluxe line, with a
// NEW tag until the listener has played them. Where the release shows older
// mixes, a song that has more than one says so and lists them.
//
// Extras: the crew's goals stand above the tracks as bars; a hidden track
// that is still locked shows as a locked row at the end of the tracklist
// (unless it is kept secret); a song that comes with something has a way to
// its "behind the song" page; and the extras of the release itself are
// listed under the tracks.

type Loaded =
  | { status: 'loading' }
  | { status: 'missing' }
  | { status: 'error'; message: string }
  // In the admin's preview the waiting page comes along, to switch to.
  // tourDue: this friend has not seen the release's tour yet.
  | { status: 'ready'; view: ReleaseView; coming?: Upcoming; tourDue?: boolean }
  // Not out yet: the waiting page with its countdown.
  | { status: 'coming'; coming: Upcoming }

// How often, and how many times, the page asks again once a countdown has
// ended (the server's clock decides when the release is really out).
const OPENING_EVERY_MS = 1500
const OPENING_TRIES = 20

// preview: the admin looks at a draft or a scheduled release as friends will get it.
// How long after a drop the people on its page still see each other.
const DROP_PARTY_MS = 30 * 60 * 1000

export default function ReleasePage({ preview = false }: { preview?: boolean }) {
  const { id = '' } = useParams()
  // A fresh copy for each release, so nothing of the last one lingers.
  return <Page key={id} id={id} preview={preview} />
}

function Page({ id, preview }: { id: string; preview: boolean }) {
  const { state } = useAuth()
  const asAdmin = state.status === 'signed-in' && state.profile.role === 'admin'
  const [loaded, setLoaded] = useState<Loaded>({ status: 'loading' })
  const [tries, setTries] = useState(0)
  // Counts the tries since the countdown ended; 0 while it has not.
  const [opening, setOpening] = useState(0)
  const [params, setParams] = useSearchParams()
  const before = preview && params.get('page') === 'countdown'
  // The overlay that is on over the page, if any.
  const [over, setOver] = useState<'tour' | 'credits' | null>(null)

  useEffect(() => {
    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const load = async (): Promise<Loaded> => {
      if (preview) {
        const found = await loadPreview(id)
        return found ? { status: 'ready', view: found.view, coming: found.coming } : { status: 'missing' }
      }
      // Whether the tour was seen is asked along with the release, so the tour
      // starts with the page. The admin made the tour: it never plays for him
      // by itself. (No answer: no tour, rather than the same tour twice.)
      const [view, seen] = await Promise.all([loadReleaseView(id, asAdmin), asAdmin ? true : tourSeen(id).catch(() => true)])
      if (view) return { status: 'ready', view, tourDue: !seen }
      // Not out. It may be on its way.
      const coming = (await loadUpcoming()).find((release) => release.id === id)
      return coming ? { status: 'coming', coming } : { status: 'missing' }
    }
    load().then(
      (next) => {
        if (cancelled) return
        // The countdown ended, but the server does not hand the release out
        // yet: the waiting page stays, and the page asks again in a moment.
        if (opening > 0 && opening < OPENING_TRIES && next.status !== 'ready') {
          if (next.status === 'coming') setLoaded(next)
          timer = setTimeout(() => setOpening((count) => count + 1), OPENING_EVERY_MS)
          return
        }
        setLoaded(next)
        if (next.status === 'ready' && next.tourDue) {
          setOver('tour')
          // Noted as the tour begins: skipping it counts as having seen it.
          void markTourSeen(id).catch(() => undefined)
        }
      },
      (error: unknown) => {
        if (!cancelled) setLoaded({ status: 'error', message: messageOf(error) })
      },
    )
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [id, asAdmin, preview, tries, opening])

  // The waiting page, when that is what is on screen.
  const coming = loaded.status === 'coming' ? loaded.coming : before && loaded.status === 'ready' ? (loaded.coming ?? null) : null
  const view = loaded.status === 'ready' && !coming ? loaded.view : null
  // Coming from Home, the name, cover and colors are known before the tracks arrive.
  const release = view ? view.release : loaded.status === 'loading' && !preview ? knownRelease(id) : null
  const covers = useMediaLinks([release?.coverPath])
  const total = view ? view.tracks.reduce((sum, track) => sum + track.durationMs, 0) : 0

  // The songs as the player takes them. Their links are fetched ahead, so
  // that a tap starts the music at once (a phone only lets sound start right
  // inside a tap).
  // What comes with the release, as last heard from the server: a listen
  // while the page is open may have opened something. (A preview keeps the
  // list it was loaded with: that of a friend who has not listened yet.)
  const live = useExtras(preview ? null : id)
  const extras = useMemo(() => (view ? (live ?? view.extras) : []), [view, live])
  const parts = useMemo(() => groupExtras(extras), [extras])
  const goals = useMemo(() => goalsOf(extras), [extras])
  useEffect(() => {
    // Noted for every screen; what is newly open sets off the reveal.
    if (view && !preview) unlocks.put(id, view.extras)
  }, [view, preview, id])
  // A hidden track that has just opened is not among the tracks yet: the
  // release is loaded once more, so that it joins them.
  const fetched = useRef(new Set<string>())
  useEffect(() => {
    if (!view) return
    const missing = parts.found.filter((songId) => !view.tracks.some((track) => track.songId === songId) && !fetched.current.has(songId))
    if (missing.length === 0) return
    for (const songId of missing) fetched.current.add(songId)
    setTries((count) => count + 1)
  }, [view, parts])
  const queue = useMemo(() => (view ? playerTracks(view.release, view.tracks, looksOf(extras)) : null), [view, extras])
  useEffect(() => {
    if (queue && queue.length > 0) void mediaLinks(queue.map((track) => track.audioPath)).catch(() => undefined)
  }, [queue])
  // How far this listener is with the release, which decides whether shuffle
  // is locked. Asked each time the release is opened. (A preview shows the
  // page without it: the admin is never locked.)
  const out = view !== null && !preview
  const progress = useProgress(out ? id : null)
  const [asked, setAsked] = useState(false)
  useEffect(() => {
    if (!out) return
    let cancelled = false
    void locks.refresh(id).then(() => {
      if (!cancelled) setAsked(true)
    })
    return () => {
      cancelled = true
    }
  }, [out, id])
  // The song of this release that is on, if any.
  const onNow = usePlayer((state) => {
    const track = state.queue[state.index]
    return track?.releaseId === id ? track.songId : null
  })
  const sounding = usePlayer((state) => state.status === 'playing')
  // The mix of that song that is on.
  const mixOn = usePlayer((state) => {
    const track = state.queue[state.index]
    return track?.releaseId === id ? track.versionId : null
  })
  // The deluxe tracks this listener has played, once that is known.
  const [played, setPlayed] = useState<Set<string> | null>(null)
  useEffect(() => {
    if (!view) return
    const deluxe = view.tracks.filter((track) => track.edition === 'deluxe').map((track) => track.songId)
    if (deluxe.length === 0) return
    let cancelled = false
    playedSongs(deluxe).then(
      (found) => {
        if (!cancelled) setPlayed(found)
      },
      () => {
        // Not known: the tags show.
        if (!cancelled) setPlayed(new Set())
      },
    )
    return () => {
      cancelled = true
    }
  }, [view])
  // The songs that were put on while this page was open: they are not new
  // to the listener any more.
  const [started, setStarted] = useState<string[]>([])
  if (onNow && !started.includes(onNow)) setStarted([...started, onNow])
  // The moment the page was opened, for telling how long a track has been out.
  const [openedAt] = useState(() => Date.now())
  // The song whose mixes are listed, if any.
  const [mixesOf, setMixesOf] = useState<string | null>(null)
  const songLines = view ? view.songCredits.reduce((sum, song) => sum + song.credits.length, 0) : 0
  const hasRoll = view !== null && rollsCredits(view.release.type, view.credits.length, songLines)
  const playFrom = (songId: string) => {
    if (!queue) return
    if (songId === onNow) player.toggle()
    else {
      const index = queue.findIndex((track) => track.songId === songId)
      if (index >= 0) player.playQueue(queue, { index })
    }
  }
  // Plays the release from one song on, with that song in the mix picked.
  const playMix = (named: NamedMix<ReleaseView['mixes'][string][number]>) => {
    if (!queue) return
    if (named.mix.id === mixOn) {
      player.toggle()
      return
    }
    const next = named.current ? queue : withMix(queue, named.mix, named.name)
    const index = next.findIndex((track) => track.songId === named.mix.songId)
    if (index >= 0) player.playQueue(next, { index })
  }
  const groups = view ? byEdition(view.tracks) : null
  const nameOf = (songId: string) => view?.tracks.find((track) => track.songId === songId)?.title ?? null
  const row = (track: Track, index: number) => {
    const on = track.songId === onNow
    const mixes = view?.mixes[track.songId]
    const open = mixesOf === track.songId
    const behind = behindCount(parts.songs[track.songId])
    const fresh = played !== null && isNew(track, played.has(track.songId) || started.includes(track.songId), openedAt)
    return (
      <li key={track.songId} data-track={track.songId} className="border-b border-ink/10 last:border-b-0">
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
          {fresh && (
            <span data-new="" className="shrink-0 self-center rounded-full bg-accent px-2 py-0.5 text-[0.68rem] leading-4 font-bold text-on-accent">
              NEW
            </span>
          )}
          {track.isHidden && (
            <span data-found="" className="glass shrink-0 self-center rounded-full px-2 py-0.5 text-[0.68rem] leading-4 font-semibold">
              Hidden track
            </span>
          )}
          <span className="shrink-0 text-sm text-muted tabular-nums">{formatDuration(track.durationMs)}</span>
        </button>
        {behind.all > 0 && (
          <div className="flex pb-3 pl-11">
            <Link
              to={`${preview ? '/preview' : '/release'}/${id}/song/${track.songId}`}
              data-behind={track.songId}
              className="react glass rounded-full px-3 py-1 text-xs font-semibold"
            >
              Behind the song
              {behind.open < behind.all && <span className="font-normal text-muted"> {behind.open === 0 ? 'locked' : `${behind.open} of ${behind.all} open`}</span>}
            </Link>
          </div>
        )}
        {mixes && (
          <div className="flex flex-col gap-2 pb-3 pl-11">
            <button
              type="button"
              data-mixes-toggle=""
              aria-expanded={open}
              onClick={() => setMixesOf(open ? null : track.songId)}
              className="react glass self-start rounded-full px-3 py-1 text-xs font-semibold"
            >
              {mixCount(mixes.length)}
            </button>
            {open && (
              <ul aria-label={`Mixes of ${track.title}`} data-mix-list="" className="fade-in flex flex-col">
                {listMixes(mixes, track.versionId).map((named) => {
                  const playing = named.mix.id === mixOn
                  return (
                    <li key={named.mix.id}>
                      <button
                        type="button"
                        data-mix={named.mix.id}
                        aria-current={playing ? 'true' : undefined}
                        onClick={() => playMix(named)}
                        className="react react-soft flex w-full items-baseline gap-3 rounded-xl px-2 py-2.5 text-left text-sm"
                      >
                        <span className={`min-w-0 flex-1 break-words font-medium ${playing ? 'text-accent' : ''}`} dir="auto">
                          {named.name}
                        </span>
                        {named.current && <span className="shrink-0 text-xs text-muted">Current</span>}
                        <span className="shrink-0 text-muted tabular-nums">{formatDuration(named.mix.durationMs)}</span>
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}
          </div>
        )}
      </li>
    )
  }

  return (
    <Shell theme={coming?.theme ?? release?.theme}>
      <main className="mx-auto flex max-w-3xl flex-col gap-10 px-5 pt-4 pb-16">
        {preview && loaded.status === 'ready' && (
          <aside aria-label="Preview" className="glass flex flex-wrap items-center gap-x-4 gap-y-3 rounded-2xl px-4 py-3 text-sm">
            <p className="min-w-0 flex-1 basis-56">
              <strong>Preview.</strong> {before ? 'The page friends see while they wait for the drop.' : 'The page friends see once it is out.'}
            </p>
            <div role="group" aria-label="Which page" className="flex rounded-full bg-ink/10 p-1">
              {[
                { label: 'Before the drop', on: before, page: 'countdown' },
                { label: 'After the drop', on: !before, page: '' },
              ].map((choice) => (
                <button
                  key={choice.label}
                  type="button"
                  aria-pressed={choice.on}
                  onClick={() => setParams(choice.page ? { page: choice.page } : {}, { replace: true })}
                  className={`rounded-full px-3 py-1.5 font-medium ${choice.on ? 'bg-accent text-on-accent' : ''}`}
                >
                  {choice.label}
                </button>
              ))}
            </div>
            {view && (
              <button type="button" onClick={() => setOver('tour')} className="underline underline-offset-4">
                Play the tour
              </button>
            )}
            {hasRoll && (
              <button type="button" onClick={() => setOver('credits')} className="underline underline-offset-4">
                Roll the end credits
              </button>
            )}
            <Link to={`/admin/releases/${id}/preview`} className="underline underline-offset-4">
              Back to editing
            </Link>
          </aside>
        )}

        {coming && (
          <>
            <ComingView coming={coming} onZero={preview ? undefined : () => setOpening((count) => count || 1)} />
            {asAdmin && !preview && (
              <Link to={`/admin/releases/${id}`} className="-mt-8 self-center text-sm text-muted underline underline-offset-4">
                Edit this release
              </Link>
            )}
          </>
        )}

        {/* The drop party: while waiting, and for the first half hour after. */}
        {!preview && (coming || (view && view.release.releaseAt && openedAt - Date.parse(view.release.releaseAt) < DROP_PARTY_MS)) && <DropRoom releaseId={id} />}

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
                  {view.tracks.length > 1 && <ShuffleReleaseButton tracks={queue} progress={progress} waiting={out && !asked && !progress} />}
                </div>
              )}
              {(view || asAdmin) && (
                <div className="mt-1 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-sm text-muted sm:justify-start">
                  {view && (
                    <button type="button" onClick={() => setOver('tour')} className="underline underline-offset-4">
                      Replay the tour
                    </button>
                  )}
                  {view && !preview && progress?.listenerNumber != null && (
                    <Link to="/profile" data-stub-chip="" className="underline underline-offset-4">
                      Your ticket stub #{progress.listenerNumber}
                    </Link>
                  )}
                  {asAdmin && (
                    <Link to={`/admin/releases/${release.id}`} className="underline underline-offset-4">
                      Edit this release
                    </Link>
                  )}
                </div>
              )}
            </div>
          </section>
        )}

        {view && <GoalBars goals={goals} nameOf={nameOf} />}

        {view && (
          <section aria-labelledby="tracks-heading">
            <h2 id="tracks-heading" className="sr-only">
              Tracks
            </h2>
            <ol className="flex flex-col">{groups?.standard.map((track, index) => row(track, index))}</ol>
            {parts.hidden.length > 0 && (
              <ul aria-label="Hidden tracks" data-hidden-tracks="" className="flex flex-col border-t border-ink/10">
                {parts.hidden.map((extra) => (
                  <li key={extra.id} className="border-b border-ink/10 last:border-b-0">
                    <LockedRow extra={extra} nameOf={nameOf} hidden />
                  </li>
                ))}
              </ul>
            )}
            {groups && groups.deluxe.length > 0 && (
              <>
                <div data-deluxe-line="" className="mt-7 mb-1 flex items-center gap-3 px-1">
                  <h3 className="text-sm font-bold text-accent">Deluxe</h3>
                  <span aria-hidden="true" className="h-px flex-1 bg-ink/15" />
                </div>
                <ol start={groups.standard.length + 1} aria-label="Deluxe tracks" className="flex flex-col">
                  {groups.deluxe.map((track, index) => row(track, groups.standard.length + index))}
                </ol>
              </>
            )}
          </section>
        )}

        {view && !preview && !asAdmin && <RankTracks releaseId={id} completed={Boolean(progress?.completedAt)} titleOf={(songId) => view.tracks.find((track) => track.songId === songId)?.title ?? null} />}

        {view && parts.release.length > 0 && (
          <section aria-labelledby="extras-heading" data-release-extras="" className="flex flex-col gap-2 border-t border-ink/10 pt-8">
            <h2 id="extras-heading" className="text-lg font-semibold">
              Extras
            </h2>
            <ExtraRows extras={parts.release} nameOf={nameOf} label="Extras of this release" />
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

      {view && over === 'tour' && (
        <Tour
          release={view.release}
          tracks={view.tracks}
          content={view.tour}
          onStart={() => {
            if (queue && queue.length > 0) player.playQueue(queue, { index: 0, shuffle: false })
          }}
          onClose={() => setOver(null)}
        />
      )}
      {view && over === 'credits' && <EndCredits release={view.release} credits={view.credits} songCredits={view.songCredits} onClose={() => setOver(null)} />}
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
