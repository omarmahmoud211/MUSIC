import { useState } from 'react'
import { ErrorNote } from '../../components/form.tsx'
import { messageOf } from '../../lib/errors.ts'
import { cairoFields } from '../../lib/schedule.ts'
import { cairoDateTime } from '../../lib/time.ts'
import { saveDropTime, type Track } from '../../lib/tracks.ts'
import { deluxeDrop, isOut } from '../../lib/versionInfo.ts'
import { card, Chip, quietButton } from '../parts.tsx'
import DropTimeBoxes, { type DropFields } from './DropTimeBoxes.tsx'
import { useWizard } from './wizard.ts'

// On the page of a deluxe track: when it comes out. While that moment is
// still ahead it can be moved, or the track can be let out right away.

export default function SongDeluxe({ track }: { track: Track }) {
  const { release, work } = useWizard()
  const at = track.availableAt
  const [fields, setFields] = useState<DropFields>(() => cairoFields(at ? new Date(at).getTime() : Date.now()))
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  // Looked at again after each save, so letting a track out shows at once.
  const [checkedAt, setCheckedAt] = useState(() => Date.now())
  const out = isOut(track, checkedAt)

  const save = async (next: string) => {
    setBusy(true)
    setProblem(null)
    setSaved(false)
    try {
      const kept = await saveDropTime(release.id, track.songId, next)
      work.tracks.patch(track.songId, { availableAt: kept })
      setCheckedAt(Date.now())
      setSaved(true)
    } catch (error) {
      setProblem(messageOf(error))
    } finally {
      setBusy(false)
    }
  }

  const saveBoxes = () => {
    const drop = deluxeDrop('later', fields.date, fields.time, Date.now())
    if ('problem' in drop) {
      setSaved(false)
      setProblem(drop.problem)
      return
    }
    if (drop.at) void save(drop.at)
  }

  return (
    <section aria-labelledby="deluxe-heading" data-song-deluxe={out ? 'out' : 'coming'} className="flex flex-col gap-3">
      <h2 id="deluxe-heading" className="text-lg font-semibold">
        Deluxe track
      </h2>
      <div className={`flex flex-col gap-4 ${card}`}>
        <div className="flex flex-wrap items-center gap-2">
          <Chip tone={out ? 'green' : 'amber'}>{out ? 'Out' : 'Coming'}</Chip>
          <p data-drop-words="" className="text-sm text-neutral-300">
            {at ? (out ? `Out since ${cairoDateTime(at)} (Cairo time).` : `Drops ${cairoDateTime(at)} (Cairo time).`) : 'Out.'}
          </p>
        </div>
        <p className="text-sm text-neutral-400">
          This song was added after the release came out. Friends see it under a Deluxe line, with a NEW tag until they have played it. It does not count toward the shuffle
          lock.
        </p>
        {!out && (
          <>
            <DropTimeBoxes
              fields={fields}
              onChange={(next) => {
                setFields(next)
                setSaved(false)
              }}
            />
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={saveBoxes} disabled={busy} className={quietButton}>
                Save the drop time
              </button>
              <button type="button" onClick={() => void save(new Date().toISOString())} disabled={busy} className={quietButton}>
                Let it out right now
              </button>
            </div>
          </>
        )}
        {saved && (
          <p role="status" className="text-sm text-emerald-200">
            Saved.
          </p>
        )}
        {problem && <ErrorNote>{problem}</ErrorNote>}
      </div>
    </section>
  )
}
