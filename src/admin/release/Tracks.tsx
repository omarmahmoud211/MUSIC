import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import { Link } from 'react-router'
import { ErrorNote, TextField } from '../../components/form.tsx'
import { messageOf } from '../../lib/errors.ts'
import { typeLabel, type ReleaseType } from '../../lib/releases.ts'
import { cairoFields, releaseState } from '../../lib/schedule.ts'
import { formatBytes, formatDuration, formatTotal, SONG_BYTES_MAX, suggestType } from '../../lib/songs.ts'
import { cairoDateTime } from '../../lib/time.ts'
import type { Job } from '../../lib/trackQueue.ts'
import type { Track } from '../../lib/tracks.ts'
import { deluxeDrop, isOut } from '../../lib/versionInfo.ts'
import { plural } from '../../lib/words.ts'
import { card, Chip, Choice, Confirm, quietButton, SaveNote, StepLinks } from '../parts.tsx'
import { CreditsEditor } from './Credits.tsx'
import DropTimeBoxes, { type DropFields } from './DropTimeBoxes.tsx'
import LyricCardsSwitch from './LyricCardsSwitch.tsx'
import OlderMixes from './OlderMixes.tsx'
import ShuffleLock from './ShuffleLock.tsx'
import { useReorder, type Reorder } from './useReorder.ts'
import { useSongFields } from './useSongFields.ts'
import { useWizard } from './wizard.ts'

// Wizard step 2: the songs of the release. Songs are added by picking or
// dropping MP3 files; each one is read, uploaded and listed by itself. Titles
// and featured artists save while typing. The order is changed by dragging a
// row by its handle, or with the arrows.
//
// Once the release is out, songs added here are deluxe tracks: each comes out
// right away or at a set time, and friends see them under a Deluxe line.

const TYPE_WORDS: Record<ReleaseType, string> = { single: 'a single', ep: 'an EP', album: 'an album' }
const STAGE_WORDS = { waiting: 'Waiting for its turn…', reading: 'Reading the file…', saving: 'Saving…' }

// "2 - Second.mp3" before "10 - Tenth.mp3".
const byName = (a: File, b: File) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })

const roundButton = 'flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-neutral-800 text-neutral-200 disabled:opacity-30'

export default function Tracks() {
  const { release, work } = useWizard()
  const list = useSyncExternalStore(work.tracks.subscribe, work.tracks.state)
  const jobs = useSyncExternalStore(work.uploads.subscribe, work.uploads.jobs)
  const reorder = useReorder(work.tracks.move)
  const [dropping, setDropping] = useState(false)
  const [typeError, setTypeError] = useState<string | null>(null)
  // A release that is out takes new songs as deluxe tracks.
  const [live] = useState(() => releaseState(release, Date.now()) === 'live')
  const [when, setWhen] = useState<'now' | 'later'>('now')
  const [drop, setDrop] = useState<DropFields>(() => ({ date: cairoFields(Date.now() + 86_400_000).date, time: '21:00' }))
  const [dropProblem, setDropProblem] = useState<string | null>(null)

  const add = useCallback(
    (files: File[]) => {
      const sorted = files.slice().sort(byName)
      if (!live) {
        work.uploads.add(sorted)
        return
      }
      const picked = deluxeDrop(when, drop.date, drop.time, Date.now())
      if ('problem' in picked) {
        setDropProblem(picked.problem)
        return
      }
      setDropProblem(null)
      work.addDeluxe(sorted, picked.at)
    },
    [work, live, when, drop],
  )

  // Files can be dropped anywhere on this step. (Dropped beside a drop box,
  // a browser would otherwise leave the app to open the file.)
  useEffect(() => {
    let depth = 0
    const withFiles = (event: DragEvent) => event.dataTransfer?.types.includes('Files') ?? false
    const onEnter = (event: DragEvent) => {
      if (!withFiles(event)) return
      depth += 1
      setDropping(true)
    }
    const onOver = (event: DragEvent) => {
      if (withFiles(event)) event.preventDefault()
    }
    const onLeave = (event: DragEvent) => {
      if (!withFiles(event)) return
      depth = Math.max(0, depth - 1)
      if (depth === 0) setDropping(false)
    }
    const onDrop = (event: DragEvent) => {
      if (!withFiles(event)) return
      event.preventDefault()
      depth = 0
      setDropping(false)
      add([...(event.dataTransfer?.files ?? [])])
    }
    window.addEventListener('dragenter', onEnter)
    window.addEventListener('dragover', onOver)
    window.addEventListener('dragleave', onLeave)
    window.addEventListener('drop', onDrop)
    return () => {
      window.removeEventListener('dragenter', onEnter)
      window.removeEventListener('dragover', onOver)
      window.removeEventListener('dragleave', onLeave)
      window.removeEventListener('drop', onDrop)
    }
  }, [add])

  const count = list.tracks.length
  const deluxeCount = list.tracks.filter((track) => track.edition === 'deluxe').length
  const total = list.tracks.reduce((sum, track) => sum + track.durationMs, 0)
  const adding = jobs.some((job) => job.stage !== 'failed')
  // The type goes by the release as it came out, not by what was added later.
  const suggested = suggestType(count - deluxeCount)

  const applySuggested = async () => {
    setTypeError(null)
    try {
      await work.setType(suggested)
    } catch (error) {
      setTypeError(messageOf(error))
    }
  }

  return (
    <div className="flex flex-col gap-8">
      <section aria-labelledby="tracks-heading" className="flex flex-col gap-4">
        <div className="flex items-center justify-between gap-4">
          <h2 id="tracks-heading" className="text-lg font-semibold">
            Tracks
          </h2>
          <span role="status" className="text-sm text-neutral-400">
            {list.savingOrder ? 'Saving the order…' : ''}
          </span>
        </div>

        {list.status === 'loading' && <p className="text-neutral-400">Loading…</p>}
        {list.status === 'failed' && (
          <>
            <ErrorNote>{list.message}</ErrorNote>
            <button type="button" onClick={() => void work.tracks.load()} className={`${quietButton} self-start`}>
              Try again
            </button>
          </>
        )}

        {list.status === 'ready' && (
          <>
            {count > 0 ? (
              <p className="text-sm text-neutral-400">
                {plural(count, 'track', 'tracks')}
                {deluxeCount > 0 && <span> ({deluxeCount} deluxe)</span>} · {formatTotal(total)} · {typeLabel(release.type)}
                {count > 1 && <span> · Drag a track by its dots to move it, or use the arrows.</span>}
              </p>
            ) : (
              jobs.length === 0 && <p className="text-sm text-neutral-400">No tracks yet. Add the first song below.</p>
            )}

            {list.problem && <ErrorNote>{list.problem}</ErrorNote>}

            {count > 0 && (
              <ol ref={reorder.listRef} aria-label="Tracks" className="flex flex-col gap-3">
                {list.tracks.map((track, index) => (
                  <TrackRow key={track.songId} track={track} index={index} count={count} reorder={reorder} />
                ))}
              </ol>
            )}

            {jobs.length > 0 && (
              <ul aria-label="Songs being added" className="flex flex-col gap-3">
                {jobs.map((job) => (
                  <JobRow key={job.id} job={job} />
                ))}
              </ul>
            )}

            <div
              className={`flex flex-col items-start gap-2 rounded-2xl border p-4 ${
                dropping ? 'border-emerald-400 bg-emerald-500/10' : 'border-dashed border-neutral-700'
              }`}
            >
              {live && (
                <div data-deluxe-add="" className="flex w-full flex-col gap-3">
                  <h3 className="font-semibold">Deluxe tracks</h3>
                  <p className="text-sm text-neutral-400">
                    This release is out. Songs you add now become deluxe tracks: friends see them under a Deluxe line with a NEW tag, and they never lock shuffle again.
                  </p>
                  <Choice name="deluxe-when" value="now" checked={when === 'now'} onPick={() => setWhen('now')} title="Out right away" hint="Friends get each song as soon as it is uploaded." />
                  <Choice name="deluxe-when" value="later" checked={when === 'later'} onPick={() => setWhen('later')} title="Out at a set time" hint="Hidden from friends until then." />
                  {when === 'later' && (
                    <DropTimeBoxes
                      fields={drop}
                      onChange={(next) => {
                        setDrop(next)
                        setDropProblem(null)
                      }}
                    />
                  )}
                  {dropProblem && <ErrorNote>{dropProblem}</ErrorNote>}
                </div>
              )}
              <label className={`${quietButton} cursor-pointer has-focus-visible:outline-2 has-focus-visible:outline-emerald-400`}>
                <input
                  type="file"
                  name="songs"
                  accept=".mp3,audio/mpeg"
                  multiple
                  onChange={(event) => {
                    const files = [...(event.target.files ?? [])]
                    // Emptied, so that picking the same file again still counts as a change.
                    event.target.value = ''
                    add(files)
                  }}
                  className="sr-only"
                />
                {live ? 'Add deluxe songs' : 'Add songs'}
              </label>
              <p className="text-sm text-neutral-400">
                MP3 files only (320 kbps sounds best), up to {formatBytes(SONG_BYTES_MAX)} each. You can pick several at once: they are
                added in the order of their names. On a laptop you can also drop them anywhere on this page.
              </p>
            </div>

            {count > deluxeCount && !adding && !live && release.type !== suggested && (
              <div className="flex flex-col items-start gap-2 rounded-xl bg-amber-500/10 px-4 py-3 text-sm text-amber-200">
                <p>
                  A release with {plural(count - deluxeCount, 'track', 'tracks')} is usually {TYPE_WORDS[suggested]}. This one is set to{' '}
                  {typeLabel(release.type)}.
                </p>
                <button type="button" onClick={() => void applySuggested()} className={quietButton}>
                  Make it {TYPE_WORDS[suggested]}
                </button>
              </div>
            )}
            {typeError && <ErrorNote>{typeError}</ErrorNote>}
          </>
        )}
      </section>

      <CreditsEditor
        owner={{ releaseId: release.id }}
        title="Release credits"
        hint="Credits for the whole release, like the cover artist or the studio. Credits for one song go on that song's own page."
      />

      {release.type !== 'single' && <ShuffleLock />}

      <OlderMixes />
      <LyricCardsSwitch />

      <StepLinks back={{ to: '..', label: 'Back' }} next={{ to: '../look', label: 'Next: Look' }} />
    </div>
  )
}

function TrackRow({ track, index, count, reorder }: { track: Track; index: number; count: number; reorder: Reorder }) {
  const { work } = useWizard()
  const fields = useSongFields(track)
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const number = index + 1
  const [openedAt] = useState(() => Date.now())
  const name = fields.title.trim()
  const held = reorder.held === index

  const remove = async () => {
    setBusy(true)
    setError(null)
    try {
      // The row goes away with the track.
      await work.removeTrack(track.songId)
    } catch (problem) {
      setError(messageOf(problem))
      setBusy(false)
      setAsking(false)
    }
  }

  return (
    <li
      data-edition={track.edition}
      data-hidden={track.isHidden ? 'yes' : undefined}
      className={`flex gap-3 rounded-2xl border p-3 ${held ? 'border-emerald-400 bg-neutral-900 shadow-xl shadow-black/60' : 'border-neutral-800 bg-neutral-900/50'}`}
    >
      <div className="flex shrink-0 flex-col items-center gap-1">
        <span className="text-sm font-medium tabular-nums text-neutral-400">{number}</span>
        <button type="button" onClick={() => work.tracks.move(index, index - 1)} disabled={index === 0} className={roundButton}>
          <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="m6 14 6-6 6 6" />
          </svg>
          <span className="sr-only">Move up</span>
        </button>
        {/* For a finger or a mouse only: the arrows do the same for everyone else. */}
        <div
          {...reorder.handle(index)}
          data-handle
          aria-hidden="true"
          className={`flex h-10 w-10 touch-none items-center justify-center rounded-full text-neutral-500 select-none ${
            count < 2 ? 'opacity-30' : held ? 'cursor-grabbing text-emerald-300' : 'cursor-grab'
          }`}
        >
          <svg viewBox="0 0 24 24" className="h-6 w-6" fill="currentColor" aria-hidden="true">
            <circle cx="9" cy="6" r="1.6" />
            <circle cx="15" cy="6" r="1.6" />
            <circle cx="9" cy="12" r="1.6" />
            <circle cx="15" cy="12" r="1.6" />
            <circle cx="9" cy="18" r="1.6" />
            <circle cx="15" cy="18" r="1.6" />
          </svg>
        </div>
        <button type="button" onClick={() => work.tracks.move(index, index + 1)} disabled={index === count - 1} className={roundButton}>
          <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="m6 10 6 6 6-6" />
          </svg>
          <span className="sr-only">Move down</span>
        </button>
      </div>

      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <TextField hideLabel label={`Title of track ${number}`} placeholder="Song title" {...fields.titleBox} />
        <TextField hideLabel label={`Featured artists on track ${number}`} placeholder="Featuring (optional)" {...fields.featuresBox} />
        {track.edition === 'deluxe' && (
          <p data-deluxe-line="" className="flex flex-wrap items-center gap-2 text-sm text-neutral-400">
            <Chip tone="green">Deluxe</Chip>
            {track.availableAt && (isOut(track, openedAt) ? `Out since ${cairoDateTime(track.availableAt)}` : `Drops ${cairoDateTime(track.availableAt)} (Cairo time)`)}
          </p>
        )}
        {track.isHidden && (
          <p data-hidden-line="" className="flex flex-wrap items-center gap-2 text-sm text-neutral-400">
            <Chip tone="amber">Hidden</Chip>
            Friends get it once its rule passes. Set the rule in Song details.
          </p>
        )}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <span className="text-sm tabular-nums text-neutral-400">{formatDuration(track.durationMs)}</span>
          <SaveNote state={fields.saving} onRetry={() => void fields.flush()} />
          <span className="flex-1" />
          <Link to={track.songId} className={quietButton}>
            Song details
          </Link>
          <button type="button" onClick={() => setAsking(true)} disabled={asking} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-red-500/15 text-red-200 disabled:opacity-50">
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-12M9 7V4h6v3" />
            </svg>
            <span className="sr-only">Remove</span>
          </button>
        </div>
        {asking && (
          <Confirm
            question={
              <>
                Remove {name ? <strong dir="auto">{name}</strong> : `track ${number}`} from this release? The song and its file are deleted.
                This cannot be undone.
              </>
            }
            yes="Yes, remove"
            busy={busy}
            onYes={() => void remove()}
            onNo={() => setAsking(false)}
          />
        )}
        {error && <ErrorNote>{error}</ErrorNote>}
      </div>
    </li>
  )
}

// A song that was picked and is not a track yet.
function JobRow({ job }: { job: Job }) {
  const { work } = useWizard()
  const percent = Math.round(job.progress * 100)

  return (
    <li className={`flex flex-col gap-3 ${card}`}>
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium" dir="auto">
            {job.name}
          </p>
          {job.stage !== 'failed' && (
            <p className="text-sm text-neutral-400">{job.stage === 'uploading' ? `Uploading… ${percent}%` : STAGE_WORDS[job.stage]}</p>
          )}
        </div>
        {job.stage === 'failed' && (
          <button type="button" onClick={() => work.uploads.retry(job.id)} className={quietButton}>
            Try again
          </button>
        )}
        {/* Once the server is being told about the track, there is no stopping it. */}
        {job.stage !== 'saving' && (
          <button type="button" onClick={() => work.uploads.dismiss(job.id)} className={quietButton}>
            {job.stage === 'failed' ? 'Dismiss' : 'Cancel'}
          </button>
        )}
      </div>
      {job.stage === 'uploading' && (
        <div
          role="progressbar"
          aria-label={`Upload of ${job.name}`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
          className="h-1.5 overflow-hidden rounded-full bg-neutral-800"
        >
          <div className="h-full rounded-full bg-emerald-400 transition-[width] duration-300" style={{ width: `${percent}%` }} />
        </div>
      )}
      {job.stage === 'failed' && <ErrorNote>{job.message}</ErrorNote>}
    </li>
  )
}
