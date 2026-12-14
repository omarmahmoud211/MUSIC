import { useEffect, useState, type CSSProperties } from 'react'
import { LockIcon } from '../components/icons.tsx'
import { useMediaLinks } from '../components/useMediaLinks.ts'
import { kindLabel, lockedShare } from '../lib/extraInfo.ts'
import { loadPhotoPaths } from '../lib/extraRead.ts'
import { extraName, lockedDetail, type FriendExtra } from '../lib/extraView.ts'
import { ownDateTime } from '../lib/time.ts'
import { isSetting, styleLabel } from '../lib/visualizer.ts'
import { player } from '../player/app.ts'

// The pieces the listener screens build extras from: a locked row with its
// progress, and what an open extra holds.

// A thin line that fills as a rule gets closer. `part` is from 0 to 1.
export function Meter({ part, label }: { part: number; label: string }) {
  return (
    <span role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(part * 100)} className="meter" style={{ '--part': part } as CSSProperties}>
      <i />
    </span>
  )
}

// An extra that is still locked: a padlock, its name, and how far along the
// listener is. A tap rattles the padlock; it stays shut.
export function LockedRow({ extra, nameOf, hidden = false }: { extra: FriendExtra; nameOf: (songId: string) => string | null; hidden?: boolean }) {
  const [rattle, setRattle] = useState(0)
  const detail = lockedDetail(extra, nameOf, ownDateTime)
  const share = lockedShare(extra)
  return (
    <button
      type="button"
      data-locked={extra.id}
      onClick={() => setRattle((count) => count + 1)}
      aria-label={`${extraName(extra)}. Locked. ${detail}`}
      className="react react-soft flex w-full items-center gap-4 rounded-xl px-1 py-3.5 text-left"
    >
      <span className="flex w-6 shrink-0 justify-end text-muted">
        <LockIcon size={18} rattle={rattle} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-1.5">
        <span className="flex flex-wrap items-baseline gap-x-2">
          <span className="font-medium break-words text-ink/70" dir="auto">
            {extraName(extra)}
          </span>
          {!hidden && extra.title.trim() !== '' && <span className="text-xs text-muted">{kindLabel(extra.kind)}</span>}
        </span>
        <span data-locked-line="" className="text-sm text-muted">
          {detail}
        </span>
        {share !== null && <Meter part={share} label={detail} />}
      </span>
    </button>
  )
}

// What an open extra holds, by its kind.
export function ExtraContent({ extra }: { extra: FriendExtra }) {
  const links = useMediaLinks([extra.kind === 'audio' || extra.kind === 'video' ? extra.mediaPath : null])
  const link = extra.mediaPath ? links.get(extra.mediaPath) : undefined

  if (extra.kind === 'note') {
    return (
      <p data-extra-note="" className="leading-relaxed break-words whitespace-pre-wrap" dir="auto">
        {extra.body?.trim() || 'Nothing written yet.'}
      </p>
    )
  }
  if (extra.kind === 'audio') {
    if (!extra.mediaPath) return <p className="text-sm text-muted">The sound is not there yet.</p>
    return (
      <audio
        data-extra-audio=""
        src={link}
        controls
        preload="metadata"
        // One sound at a time: the song that is on waits.
        onPlay={() => {
          if (player.store.getState().status === 'playing') player.toggle()
        }}
        className="w-full"
      />
    )
  }
  if (extra.kind === 'images') return <Gallery extra={extra} />
  if (extra.kind === 'video') {
    return (
      <div className="flex flex-col gap-3">
        {link && <video data-extra-video="" src={link} muted loop autoPlay playsInline className="max-h-80 w-full rounded-2xl bg-black object-contain" />}
        <p className="text-sm text-muted">This loop now plays behind the song on its Now Playing screen.</p>
      </div>
    )
  }
  if (extra.kind === 'visualizer') {
    const style = isSetting(extra.body) && extra.body !== 'auto' ? styleLabel(extra.body) : null
    return <p className="text-sm text-muted">{style ? `Now Playing shows this song with the ${style} visualizer.` : 'A visualizer style for this song.'}</p>
  }
  return null
}

// The pictures of a set, side by side: a swipe (or the scroll bar) goes from
// one to the next.
function Gallery({ extra }: { extra: FriendExtra }) {
  const [paths, setPaths] = useState<string[] | null>(null)
  const [at, setAt] = useState(0)
  const links = useMediaLinks(paths ?? [])
  const { id } = extra

  useEffect(() => {
    let cancelled = false
    loadPhotoPaths(id).then(
      (found) => {
        if (!cancelled) setPaths(found)
      },
      () => {
        if (!cancelled) setPaths([])
      },
    )
    return () => {
      cancelled = true
    }
  }, [id])

  if (paths === null) return <p className="text-sm text-muted">Loading…</p>
  if (paths.length === 0) return <p className="text-sm text-muted">No photos yet.</p>
  return (
    <div data-extra-photos={paths.length} className="flex flex-col gap-2">
      <ul
        aria-label={`Photos: ${extraName(extra)}`}
        onScroll={(event) => {
          const strip = event.currentTarget
          setAt(Math.min(paths.length - 1, Math.max(0, Math.round(strip.scrollLeft / Math.max(strip.clientWidth, 1)))))
        }}
        className="flex snap-x snap-mandatory gap-3 overflow-x-auto overscroll-x-contain rounded-2xl"
      >
        {paths.map((path, index) => (
          <li key={path} className="flex aspect-square w-full shrink-0 snap-center items-center justify-center overflow-hidden rounded-2xl bg-ink/5">
            {links.get(path) && <img src={links.get(path)} alt={`Photo ${index + 1} of ${paths.length}`} loading={index === 0 ? 'eager' : 'lazy'} className="h-full w-full object-contain" />}
          </li>
        ))}
      </ul>
      {paths.length > 1 && (
        <p className="text-center text-xs text-muted tabular-nums">
          {at + 1} / {paths.length}
        </p>
      )}
    </div>
  )
}
