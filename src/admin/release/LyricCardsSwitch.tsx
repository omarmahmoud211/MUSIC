import { useId, useMemo, useState } from 'react'
import { saveLyricCards } from '../../lib/releases.ts'
import { createSaver, type SaveState } from '../../lib/saver.ts'
import { card, Choice, SaveNote } from '../parts.tsx'
import { useFlushOnLeave } from '../useFlushOnLeave.ts'
import { useWizard } from './wizard.ts'

// On the Tracks step: whether friends can make lyric cards (pictures of a
// few lines to save or share) from the songs of this release. Off unless the
// admin turns it on, so nothing leaves the group by itself.
export default function LyricCardsSwitch() {
  const { release, update } = useWizard()
  const group = useId()
  const [on, setOn] = useState(release.allow_lyric_cards)
  const [saving, setSaving] = useState<SaveState>({ status: 'idle' })
  const id = release.id

  const saver = useMemo(
    () =>
      createSaver<{ on?: boolean }>(async (changes) => {
        if (changes.on === undefined) return
        const saved = await saveLyricCards(id, changes.on)
        update({ allow_lyric_cards: saved.allow_lyric_cards })
      }, setSaving, 300),
    [id, update],
  )
  useFlushOnLeave(saver)

  const pick = (next: boolean) => {
    setOn(next)
    saver.change({ on: next })
  }

  return (
    <section aria-labelledby="lyric-cards-heading" className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-4">
        <h2 id="lyric-cards-heading" className="text-lg font-semibold">
          Lyric cards
        </h2>
        <SaveNote state={saving} onRetry={() => void saver.flush()} />
      </div>
      <div className={`flex flex-col gap-3 ${card}`}>
        <p className="text-sm text-neutral-400">A lyric card is a picture of up to four lines of a song in this release&rsquo;s colors, which a friend can save or share outside the app.</p>
        <Choice name={group} value="off" checked={!on} onPick={() => pick(false)} title="Off" hint="Nothing of this release leaves the group." />
        <Choice name={group} value="on" checked={on} onPick={() => pick(true)} title="Friends can make lyric cards" hint="A song with lyrics gets a “Make a lyric card” button on its Now Playing screen." />
      </div>
    </section>
  )
}
