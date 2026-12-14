import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { ErrorNote } from '../../components/form.tsx'
import { messageOf } from '../../lib/errors.ts'
import { hideTrack, loadHiddenRule, loadListeners, showTrack, type Extra, type Listener } from '../../lib/extras.ts'
import type { Track } from '../../lib/tracks.ts'
import { card, Chip, Confirm, quietButton } from '../parts.tsx'
import { ExtraCard } from './ExtrasEditor.tsx'
import { useWizard } from './wizard.ts'

// On a song's page: whether the song is a hidden track of this release. A
// hidden track is not on the tracklist friends get until its rule passes for
// them: after a number of listens of another song, when they complete the
// release, on a date, when the crew reaches a goal, or when the admin opens
// it by hand. It never counts toward completing the release.

type Load = { status: 'loading' } | { status: 'ready'; rule: Extra | null; listeners: Listener[] } | { status: 'error'; message: string }

const NO_MOVE = () => undefined

export default function SongHidden({ track }: { track: Track }) {
  const { release, work } = useWizard()
  const tracks = useSyncExternalStore(work.tracks.subscribe, work.tracks.state).tracks
  // The songs a rule can count listens of: any but this one, which nobody can hear yet.
  const songs = useMemo(
    () => tracks.filter((one) => one.songId !== track.songId && !one.isHidden).map((one) => ({ id: one.songId, title: one.title.trim() || 'Untitled song' })),
    [tracks, track.songId],
  )
  const home = useMemo(() => ({ releaseId: release.id, songId: null }), [release.id])
  const [load, setLoad] = useState<Load>(track.isHidden ? { status: 'loading' } : { status: 'ready', rule: null, listeners: [] })
  const [tries, setTries] = useState(0)
  const [busy, setBusy] = useState(false)
  const [asking, setAsking] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const { songId, isHidden } = track
  // Always the same function, so the card's saver lives as long as the card.
  const keep = useCallback((rule: Extra) => setLoad((now) => (now.status === 'ready' ? { ...now, rule } : now)), [])

  useEffect(() => {
    if (!isHidden) return
    let cancelled = false
    Promise.all([loadHiddenRule(songId), loadListeners()]).then(
      ([rule, listeners]) => {
        if (!cancelled) setLoad({ status: 'ready', rule, listeners })
      },
      (error: unknown) => {
        if (!cancelled) setLoad({ status: 'error', message: messageOf(error) })
      },
    )
    return () => {
      cancelled = true
    }
  }, [songId, isHidden, tries])

  const hide = async () => {
    setBusy(true)
    setProblem(null)
    try {
      const [rule, listeners] = await Promise.all([hideTrack(release.id, songId), loadListeners()])
      setLoad({ status: 'ready', rule, listeners })
      work.tracks.patch(songId, { isHidden: true })
    } catch (error) {
      setProblem(messageOf(error))
    } finally {
      setBusy(false)
    }
  }

  const show = async () => {
    setBusy(true)
    setProblem(null)
    try {
      await showTrack(release.id, songId)
      setLoad({ status: 'ready', rule: null, listeners: [] })
      work.tracks.patch(songId, { isHidden: false })
    } catch (error) {
      setProblem(messageOf(error))
    } finally {
      setBusy(false)
      setAsking(false)
    }
  }

  return (
    <section aria-labelledby="hidden-heading" data-song-hidden={isHidden ? 'yes' : 'no'} className="flex flex-col gap-3">
      <h2 id="hidden-heading" className="text-lg font-semibold">
        Hidden track
      </h2>

      {!isHidden && (
        <div className={`flex flex-col gap-4 ${card}`}>
          <p className="text-sm text-neutral-400">
            A hidden track is left off the tracklist until its rule passes for a friend, such as after three listens of another song or once they have completed the release.
            Then it joins their tracklist. It never counts toward completing the release.
          </p>
          <button type="button" onClick={() => void hide()} disabled={busy} className={`${quietButton} self-start`}>
            {busy ? 'Hiding…' : 'Make this a hidden track'}
          </button>
        </div>
      )}

      {isHidden && (
        <>
          <div className={`flex flex-col gap-3 ${card}`}>
            <div className="flex flex-wrap items-center gap-2">
              <Chip tone="amber">Hidden</Chip>
              <p className="min-w-0 flex-1 text-sm text-neutral-300">Friends do not get this track until its rule passes for them.</p>
            </div>
            {asking ? (
              <Confirm question="Show this track to everyone? Its rule is deleted, and every friend who can play the release gets the track." yes="Yes, show it" busy={busy} onYes={() => void show()} onNo={() => setAsking(false)} />
            ) : (
              <button type="button" onClick={() => setAsking(true)} className={`${quietButton} self-start`}>
                Stop hiding it
              </button>
            )}
          </div>

          {load.status === 'loading' && <p className="text-neutral-400">Loading…</p>}
          {load.status === 'error' && (
            <>
              <ErrorNote>{load.message}</ErrorNote>
              <button type="button" onClick={() => setTries((count) => count + 1)} className={`${quietButton} self-start`}>
                Try again
              </button>
            </>
          )}
          {load.status === 'ready' && load.rule && (
            <ol aria-label="The rule of this hidden track" className="flex flex-col">
              <ExtraCard
                extra={load.rule}
                number={1}
                count={1}
                songs={songs}
                home={home}
                listeners={load.listeners}
                onSaved={keep}
                onRemoved={NO_MOVE}
                onMove={NO_MOVE}
                fixed
              />
            </ol>
          )}
          {load.status === 'ready' && !load.rule && (
            <p className="text-sm text-amber-200">This track is hidden but has lost its rule, so nobody can open it. Stop hiding it, then hide it again.</p>
          )}
        </>
      )}

      {problem && <ErrorNote>{problem}</ErrorNote>}
    </section>
  )
}
