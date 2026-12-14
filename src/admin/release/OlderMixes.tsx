import { useId, useMemo, useState } from 'react'
import { saveShowVersions } from '../../lib/releases.ts'
import { createSaver, type SaveState } from '../../lib/saver.ts'
import { card, Choice, SaveNote } from '../parts.tsx'
import { useFlushOnLeave } from '../useFlushOnLeave.ts'
import { useWizard } from './wizard.ts'

// On the Tracks step: whether friends can also hear the older mixes of the
// songs on this release. The database applies the choice each time a friend
// asks for a mix.

export default function OlderMixes() {
  const { release, update } = useWizard()
  const group = useId()
  const [on, setOn] = useState(release.show_versions)
  const [saving, setSaving] = useState<SaveState>({ status: 'idle' })
  const id = release.id

  const saver = useMemo(
    () =>
      createSaver<{ on?: boolean }>(async (changes) => {
        if (changes.on === undefined) return
        const saved = await saveShowVersions(id, changes.on)
        update({ show_versions: saved.show_versions })
      }, setSaving, 300),
    [id, update],
  )
  useFlushOnLeave(saver)

  const pick = (next: boolean) => {
    setOn(next)
    saver.change({ on: next })
  }

  return (
    <section aria-labelledby="older-mixes-heading" data-older-mixes="" className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-4">
        <h2 id="older-mixes-heading" className="text-lg font-semibold">
          Older mixes
        </h2>
        <SaveNote state={saving} onRetry={() => void saver.flush()} />
      </div>
      <div className={`flex flex-col gap-3 ${card}`}>
        <p className="text-sm text-neutral-400">
          When you upload a new mix of a song (on the song&rsquo;s own page), friends hear the new one. Here you choose whether they can also go back to the mixes before it.
        </p>
        <Choice name={group} value="off" checked={!on} onPick={() => pick(false)} title="Only the current mix" hint="Friends never see that a song had other mixes." />
        <Choice
          name={group}
          value="on"
          checked={on}
          onPick={() => pick(true)}
          title="Older mixes too"
          hint="A song with more than one mix shows how many it has. A tap lists them, and a friend can play any of them."
        />
      </div>
    </section>
  )
}
