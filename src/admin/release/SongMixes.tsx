import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { ErrorNote, TextField } from '../../components/form.tsx'
import { prepareSong } from '../../lib/audio.ts'
import { messageOf } from '../../lib/errors.ts'
import { formatBytes, formatDuration, SONG_BYTES_MAX } from '../../lib/songs.ts'
import { cairoDate } from '../../lib/time.ts'
import { discardSong, loadVersions, makeCurrent, registerMix, removeMix, saveMixName, uploadSong, type SongVersion, type Track } from '../../lib/tracks.ts'
import { UploadStopped } from '../../lib/upload.ts'
import { listMixes, MIX_NAME_MAX, tidyMixName, type NamedMix } from '../../lib/versionInfo.ts'
import { card, Chip, Confirm, dangerButton, quietButton } from '../parts.tsx'
import { useWizard } from './wizard.ts'

// The mixes of a song, on its page. A new mix is uploaded here: from then on
// it is what friends hear, with the lyrics of the mix before it. The older
// mixes stay listed: one of them can be made the current one again, be given
// a name, or be deleted. Listens are counted for the song, whichever mix was
// playing.

type Load = { status: 'loading' } | { status: 'ready' } | { status: 'error'; message: string }
type Job = { stage: 'reading' | 'uploading' | 'saving'; progress: number }

const STAGE_WORDS = { reading: 'Reading the file…', uploading: 'Uploading…', saving: 'Saving…' }

export default function SongMixes({ track }: { track: Track }) {
  const { release, work } = useWizard()
  const { songId } = track
  const [load, setLoad] = useState<Load>({ status: 'loading' })
  const [mixes, setMixes] = useState<SongVersion[]>([])
  const [tries, setTries] = useState(0)
  const [job, setJob] = useState<Job | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  // True once a mix was added on this visit: the note about its lyrics shows.
  const [added, setAdded] = useState(false)
  const [asking, setAsking] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const stopper = useRef<AbortController | null>(null)

  useEffect(() => {
    let cancelled = false
    loadVersions([songId]).then(
      (found) => {
        if (cancelled) return
        setMixes(found)
        setLoad({ status: 'ready' })
      },
      (error: unknown) => {
        if (!cancelled) setLoad({ status: 'error', message: messageOf(error) })
      },
    )
    return () => {
      cancelled = true
    }
  }, [songId, tries])

  // An upload that is still going stops when the page is left.
  useEffect(() => () => stopper.current?.abort(), [])

  // The track on the wizard's list follows the mix friends hear.
  const show = (mix: SongVersion) => work.tracks.patch(songId, { versionId: mix.id, durationMs: mix.durationMs, audioPath: mix.audioPath, analysisPath: mix.analysisPath })

  const add = async (file: File) => {
    setProblem(null)
    setAdded(false)
    const stop = new AbortController()
    stopper.current = stop
    try {
      setJob({ stage: 'reading', progress: 0 })
      const prepared = await prepareSong(file)
      if (stop.signal.aborted) throw new UploadStopped()
      setJob({ stage: 'uploading', progress: 0 })
      const place = await uploadSong(file, prepared, { onProgress: (done) => setJob({ stage: 'uploading', progress: done }), signal: stop.signal }, songId)
      if (stop.signal.aborted) {
        await discardSong(place)
        throw new UploadStopped()
      }
      setJob({ stage: 'saving', progress: 1 })
      let mix: SongVersion
      try {
        mix = await registerMix(place, prepared.durationMs, '')
      } catch (error) {
        // The answer may have been lost on its way back: look before deleting
        // the files of what may be the song's mix by now.
        const now = await loadVersions([songId]).catch(() => null)
        const found = now?.find((version) => version.id === place.versionId)
        if (!found) {
          if (now) await discardSong(place)
          throw error
        }
        mix = found
      }
      setMixes((before) => [...before.filter((one) => one.id !== mix.id), mix])
      show(mix)
      setAdded(true)
    } catch (error) {
      if (!(error instanceof UploadStopped)) setProblem(messageOf(error))
    } finally {
      stopper.current = null
      setJob(null)
    }
  }

  const use = async (mix: SongVersion) => {
    setBusy(mix.id)
    setProblem(null)
    // What the note says of the new mix stops being true here.
    setAdded(false)
    try {
      await makeCurrent(songId, mix.id)
      show(mix)
    } catch (error) {
      setProblem(messageOf(error))
    } finally {
      setBusy(null)
    }
  }

  const remove = async (mix: SongVersion) => {
    setBusy(mix.id)
    setProblem(null)
    try {
      await removeMix(songId, mix.id)
      setMixes((before) => before.filter((one) => one.id !== mix.id))
    } catch (error) {
      setProblem(messageOf(error))
    } finally {
      setBusy(null)
      setAsking(null)
    }
  }

  const listed = listMixes(mixes, track.versionId)
  const percent = job ? Math.round(job.progress * 100) : 0

  return (
    <section aria-labelledby="mixes-heading" data-mixes="" className="flex flex-col gap-3">
      <h2 id="mixes-heading" className="text-lg font-semibold">
        Mixes
      </h2>

      {load.status === 'loading' && <p className="text-neutral-400">Loading…</p>}
      {load.status === 'error' && (
        <>
          <ErrorNote>{load.message}</ErrorNote>
          <button type="button" onClick={() => setTries((count) => count + 1)} className={`${quietButton} self-start`}>
            Try again
          </button>
        </>
      )}

      {load.status === 'ready' && (
        <>
          <ul aria-label="Mixes of this song" className="flex flex-col gap-3">
            {listed.map((named) => (
              <MixRow
                key={named.mix.id}
                named={named}
                busy={busy === named.mix.id}
                locked={busy !== null || job !== null}
                asking={asking === named.mix.id}
                onUse={() => void use(named.mix)}
                onAsk={() => setAsking(named.mix.id)}
                onNo={() => setAsking(null)}
                onRemove={() => void remove(named.mix)}
                onNamed={(label) => setMixes((before) => before.map((one) => (one.id === named.mix.id ? { ...one, label } : one)))}
              />
            ))}
          </ul>

          {added && (
            <div role="status" data-mix-added="" className="flex flex-col items-start gap-2 rounded-xl bg-emerald-500/10 px-4 py-3 text-sm text-emerald-100">
              <p>Friends hear the new mix from now on. Its lyrics, with their times, were copied from the mix before it.</p>
              <p>If the new mix starts earlier or later than the old one, open the lyrics and use “Move all lines” on the Timing tab.</p>
              <Link to="lyrics" className={quietButton}>
                Check the lyrics
              </Link>
            </div>
          )}

          {job ? (
            <div data-mix-job={job.stage} className={`flex flex-col gap-3 ${card}`}>
              <div className="flex items-center justify-between gap-3">
                <p className="text-sm text-neutral-300">{job.stage === 'uploading' ? `Uploading… ${percent}%` : STAGE_WORDS[job.stage]}</p>
                {/* Once the server is being told about the mix, there is no stopping it. */}
                {job.stage !== 'saving' && (
                  <button type="button" onClick={() => stopper.current?.abort()} className={quietButton}>
                    Cancel
                  </button>
                )}
              </div>
              {job.stage === 'uploading' && (
                <div role="progressbar" aria-label="Upload of the new mix" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} className="h-1.5 overflow-hidden rounded-full bg-neutral-800">
                  <div className="h-full rounded-full bg-emerald-400 transition-[width] duration-300" style={{ width: `${percent}%` }} />
                </div>
              )}
              <p className="text-sm text-neutral-400">Stay on this page until it is done.</p>
            </div>
          ) : (
            <div className="flex flex-col items-start gap-2 rounded-2xl border border-dashed border-neutral-700 p-4">
              <label className={`${quietButton} cursor-pointer has-focus-visible:outline-2 has-focus-visible:outline-emerald-400`}>
                <input
                  type="file"
                  name="mix"
                  accept=".mp3,audio/mpeg"
                  onChange={(event) => {
                    const file = event.target.files?.[0]
                    // Emptied, so that picking the same file again still counts as a change.
                    event.target.value = ''
                    if (file) void add(file)
                  }}
                  className="sr-only"
                />
                Upload a new mix
              </label>
              <p className="text-sm text-neutral-400">
                An MP3 file, up to {formatBytes(SONG_BYTES_MAX)}. The new mix takes the place of the current one for every friend, on every release this song is on. The plays and
                listens of the song stay as they are.
              </p>
            </div>
          )}

          {problem && <ErrorNote>{problem}</ErrorNote>}

          {mixes.length > 1 && (
            <p className="text-sm text-neutral-400">
              {release.show_versions
                ? 'Friends can pick the older mixes of this release too: “Older mixes” on the Tracks step is on.'
                : 'Friends hear only the current mix. To let them pick the older ones too, turn on “Older mixes” on the Tracks step.'}
            </p>
          )}
        </>
      )}
    </section>
  )
}

function MixRow({
  named,
  busy,
  locked,
  asking,
  onUse,
  onAsk,
  onNo,
  onRemove,
  onNamed,
}: {
  named: NamedMix<SongVersion>
  busy: boolean
  locked: boolean
  asking: boolean
  onUse: () => void
  onAsk: () => void
  onNo: () => void
  onRemove: () => void
  onNamed: (label: string) => void
}) {
  const { mix, name, current } = named
  const [text, setText] = useState(mix.label)
  const [note, setNote] = useState<{ kind: 'saved' } | { kind: 'failed'; message: string } | null>(null)

  const save = async () => {
    const label = tidyMixName(text)
    setText(label)
    if (label === mix.label) return
    try {
      onNamed(await saveMixName(mix.id, label))
      setNote({ kind: 'saved' })
    } catch (error) {
      setNote({ kind: 'failed', message: messageOf(error) })
    }
  }

  return (
    <li data-mix={mix.id} data-current={current ? 'yes' : 'no'} className={`flex flex-col gap-3 ${card}`}>
      <div className="flex flex-wrap items-center gap-2">
        <p className="min-w-0 flex-1 font-medium" dir="auto">
          {name}
        </p>
        {current && <Chip tone="green">Friends hear this one</Chip>}
      </div>
      <TextField
        label="Name of this mix"
        placeholder="Optional, like “Original” or “2027 remaster”"
        name="mix-name"
        value={text}
        maxLength={MIX_NAME_MAX}
        autoComplete="off"
        enterKeyHint="done"
        dir="auto"
        onChange={(event) => {
          setText(event.target.value)
          setNote(null)
        }}
        onBlur={() => void save()}
        onKeyDown={(event) => {
          if (event.key === 'Enter') event.currentTarget.blur()
        }}
      />
      <p className="text-sm text-neutral-400">
        Added {cairoDate(mix.createdAt)} · {formatDuration(mix.durationMs)}
        {note?.kind === 'saved' && <span role="status"> · Name saved</span>}
      </p>
      {note?.kind === 'failed' && <ErrorNote>{note.message}</ErrorNote>}
      {!current && (
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={onUse} disabled={locked} className={quietButton}>
            {busy && !asking ? 'Changing…' : 'Make this the current mix'}
          </button>
          <button type="button" onClick={onAsk} disabled={locked || asking} className={dangerButton}>
            Delete this mix
          </button>
        </div>
      )}
      {asking && (
        <Confirm
          question={
            <>
              Delete <strong dir="auto">{name}</strong> for good? Its file is deleted. The listens it got stay counted for the song.
            </>
          }
          yes="Yes, delete"
          busy={busy}
          onYes={onRemove}
          onNo={onNo}
        />
      )}
    </li>
  )
}
