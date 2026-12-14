import { useEffect, useId, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router'
import { useAuth } from '../auth/AuthContext.ts'
import Cover from '../components/Cover.tsx'
import { PauseIcon, PlayIcon } from '../components/icons.tsx'
import Shell from '../components/Shell.tsx'
import { useMediaLinks } from '../components/useMediaLinks.ts'
import { ExtraContent, LockedRow } from '../extras/parts.tsx'
import { unlocks, useExtras } from '../extras/unlocks.ts'
import { messageOf } from '../lib/errors.ts'
import { kindLabel } from '../lib/extraInfo.ts'
import { extraName, groupExtras, looksOf, type FriendExtra } from '../lib/extraView.ts'
import { knownRelease, loadReleaseView, type ReleaseView } from '../lib/library.ts'
import { formatFeatures } from '../lib/songs.ts'
import { player, playerTracks, usePlayer } from '../player/app.ts'

// Behind the song: what one song of a release comes with besides its sound.
// The story behind it, a voice memo, photos, a demo, another loop video.
// Each part is an extra with its own rule, so each is either open (and shown
// here in full) or locked (and shown as a row with how far along the
// listener is), unless the admin keeps it secret until it opens.

type Loaded = { status: 'loading' } | { status: 'missing' } | { status: 'error'; message: string } | { status: 'ready'; view: ReleaseView }

// preview: the admin looks at a draft or a scheduled release as a new friend will get it.
export default function BehindSong({ preview = false }: { preview?: boolean }) {
  const { id = '', songId = '' } = useParams()
  // A fresh copy for each song, so nothing of the last one lingers.
  return <Page key={`${id}/${songId}`} id={id} songId={songId} preview={preview} />
}

function Page({ id, songId, preview }: { id: string; songId: string; preview: boolean }) {
  const { state } = useAuth()
  const asAdmin = state.status === 'signed-in' && state.profile.role === 'admin'
  const [loaded, setLoaded] = useState<Loaded>({ status: 'loading' })
  const [tries, setTries] = useState(0)

  useEffect(() => {
    let cancelled = false
    loadReleaseView(id, asAdmin, preview).then(
      (view) => {
        if (cancelled) return
        setLoaded(view ? { status: 'ready', view } : { status: 'missing' })
        // What is open now is noted for every screen, and may set off a reveal.
        if (view && !preview) unlocks.put(id, view.extras)
      },
      (error: unknown) => {
        if (!cancelled) setLoaded({ status: 'error', message: messageOf(error) })
      },
    )
    return () => {
      cancelled = true
    }
  }, [id, asAdmin, preview, tries])

  const view = loaded.status === 'ready' ? loaded.view : null
  const track = view?.tracks.find((one) => one.songId === songId) ?? null
  const release = view ? view.release : loaded.status === 'loading' && !preview ? knownRelease(id) : null
  const covers = useMediaLinks([release?.coverPath])
  // The newest list there is: a listen while this page is open may have opened something.
  const live = useExtras(preview ? null : id)
  const extras: readonly FriendExtra[] = useMemo(() => (view ? (live ?? view.extras) : []), [view, live])
  const mine = useMemo(() => groupExtras(extras).songs[songId] ?? [], [extras, songId])
  const queue = useMemo(() => (view ? playerTracks(view.release, view.tracks, looksOf(extras)) : null), [view, extras])
  const on = usePlayer((now) => {
    const playing = now.queue[now.index]
    return playing?.releaseId === id && playing.songId === songId
  })
  const sounding = usePlayer((now) => now.status === 'playing' || now.status === 'loading')
  const nameOf = (song: string) => view?.tracks.find((one) => one.songId === song)?.title ?? null
  const back = preview ? `/preview/${id}` : `/release/${id}`
  const missing = loaded.status === 'missing' || (view !== null && !track)

  const play = () => {
    if (on) {
      player.toggle()
      return
    }
    const index = queue?.findIndex((one) => one.songId === songId) ?? -1
    if (queue && index >= 0) player.playQueue(queue, { index })
  }

  return (
    <Shell theme={release?.theme}>
      <main className="mx-auto flex max-w-2xl flex-col gap-8 px-5 pt-4 pb-16">
        {release && (
          <Link to={back} className="react glass self-start rounded-full px-4 py-2 text-sm font-semibold" dir="auto">
            Back to {release.title}
          </Link>
        )}

        {missing && (
          <div className="flex flex-col items-center gap-3 py-24 text-center">
            <h1 className="text-2xl font-bold">No such song</h1>
            <p className="max-w-xs text-muted">It may not be out yet, or it was taken down.</p>
            <Link to={view ? back : '/'} className="mt-2 rounded-full bg-accent px-5 py-2.5 font-bold text-on-accent">
              {view ? 'Go to the release' : 'Go to the first page'}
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

        {loaded.status === 'loading' && <p className="py-24 text-center text-muted">Loading…</p>}

        {track && release && (
          <header className="flex items-center gap-5">
            <div className="relative w-24 shrink-0 sm:w-32">
              <span aria-hidden="true" className="absolute inset-3 -z-10 translate-y-4 rounded-full bg-accent/35 blur-2xl" />
              <Cover src={release.coverPath ? covers.get(release.coverPath) : undefined} alt={`The cover of ${release.title}`} eager />
            </div>
            <div className="flex min-w-0 flex-col items-start gap-1.5">
              <p className="text-sm font-semibold text-accent">Behind the song</p>
              <h1 className="text-3xl font-extrabold tracking-tight break-words sm:text-4xl" dir="auto">
                {track.title}
              </h1>
              {track.features.length > 0 && <p className="text-muted">feat. {formatFeatures(track.features)}</p>}
              <button type="button" data-play-song="" onClick={play} disabled={!track.audioPath} className="react metal mt-2 flex items-center gap-2 rounded-full py-2.5 pr-6 pl-4 font-bold">
                {on && sounding ? <PauseIcon size={20} /> : <PlayIcon size={20} />}
                {on && sounding ? 'Pause' : 'Play'}
              </button>
            </div>
          </header>
        )}

        {track && mine.length === 0 && <p className="text-muted">Nothing behind this song yet.</p>}

        {track && mine.length > 0 && (
          <div data-behind-parts="" className="flex flex-col">
            {mine.map((extra) => (extra.unlocked ? <Part key={extra.id} extra={extra} /> : <Locked key={extra.id} extra={extra} nameOf={nameOf} />))}
          </div>
        )}
      </main>
    </Shell>
  )
}

// One open part of the page, shown in full.
function Part({ extra }: { extra: FriendExtra }) {
  const heading = useId()
  return (
    <article aria-labelledby={heading} data-extra={extra.id} data-open="yes" className="flex flex-col gap-4 border-t border-ink/10 py-7 first:border-t-0 first:pt-0">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id={heading} className="min-w-0 text-xl font-bold break-words" dir="auto">
          {extraName(extra)}
        </h2>
        {extra.title.trim() !== '' && <span className="shrink-0 text-sm text-muted">{kindLabel(extra.kind)}</span>}
      </div>
      <ExtraContent extra={extra} />
    </article>
  )
}

function Locked({ extra, nameOf }: { extra: FriendExtra; nameOf: (songId: string) => string | null }) {
  return (
    <div data-extra={extra.id} data-open="no" className="border-t border-ink/10 py-2 first:border-t-0">
      <LockedRow extra={extra} nameOf={nameOf} />
    </div>
  )
}
