import { useEffect, useId, useMemo, useState } from 'react'
import { Link } from 'react-router'
import { lockChoiceOf, shuffleLockOf, type LockChoice } from '../../lib/progressInfo.ts'
import { saveShuffle, type Release } from '../../lib/releases.ts'
import { loadRules } from '../../lib/rules.ts'
import { createSaver, type SaveState } from '../../lib/saver.ts'
import { card, Choice, SaveNote } from '../parts.tsx'
import { useFlushOnLeave } from '../useFlushOnLeave.ts'
import { useWizard } from './wizard.ts'

// On the Tracks step of an EP or an album: whether friends have to hear the
// release through before they can shuffle it, and what "through" means. A
// release starts out following the Rules screen. The database applies the
// choice each time a friend asks how far they are.

type Mode = Release['shuffle_lock_mode']

export default function ShuffleLock() {
  const { release, update } = useWizard()
  const group = useId()
  const [choice, setChoice] = useState<LockChoice>(lockChoiceOf(release.shuffle_lock))
  const [mode, setMode] = useState<Mode>(release.shuffle_lock_mode)
  const [saving, setSaving] = useState<SaveState>({ status: 'idle' })
  // What the Rules screen says right now, or null while that is not known.
  const [rules, setRules] = useState<boolean | null>(null)
  const id = release.id

  useEffect(() => {
    let cancelled = false
    loadRules().then(
      (settings) => {
        if (!cancelled) setRules(settings.default_shuffle_lock)
      },
      () => undefined,
    )
    return () => {
      cancelled = true
    }
  }, [])

  const saver = useMemo(
    () =>
      createSaver<{ shuffle_lock?: boolean | null; shuffle_lock_mode?: Mode }>(async (changes) => {
        const saved = await saveShuffle(id, changes)
        update({ shuffle_lock: saved.shuffle_lock, shuffle_lock_mode: saved.shuffle_lock_mode })
      }, setSaving, 300),
    [id, update],
  )
  useFlushOnLeave(saver)

  const pick = (next: LockChoice) => {
    setChoice(next)
    saver.change({ shuffle_lock: shuffleLockOf(next) })
  }
  const pickMode = (next: Mode) => {
    setMode(next)
    saver.change({ shuffle_lock_mode: next })
  }
  // Whether the lock is on as things stand. Not known while the Rules screen
  // has not answered and the release follows it.
  const on = choice === 'rules' ? rules : choice === 'on'

  return (
    <section aria-labelledby="shuffle-heading" data-shuffle-lock="" className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-4">
        <h2 id="shuffle-heading" className="text-lg font-semibold">
          Shuffle lock
        </h2>
        <SaveNote state={saving} onRetry={() => void saver.flush()} />
      </div>

      <div className={`flex flex-col gap-3 ${card}`}>
        <p className="text-sm text-neutral-400">
          With the lock, a friend cannot shuffle this release until they have heard it through, so their first listen is in your order. Their shuffle button
          shows a padlock and how far they are, like "4 of 7 heard".
        </p>
        <Choice
          name={group}
          value="rules"
          checked={choice === 'rules'}
          onPick={() => pick('rules')}
          title="As the Rules screen says"
          hint={rules === null ? 'Whatever the Rules screen is set to.' : `Right now the Rules screen says: ${rules ? 'locked' : 'not locked'}.`}
        />
        <Choice name={group} value="on" checked={choice === 'on'} onPick={() => pick('on')} title="Locked" hint="Whatever the Rules screen says." />
        <Choice name={group} value="off" checked={choice === 'off'} onPick={() => pick('off')} title="Not locked" hint="Friends can shuffle this release from the start." />
        <p className="text-sm text-neutral-500">
          <Link to="/admin/rules" className="underline underline-offset-4">
            Open the Rules screen
          </Link>
        </p>
      </div>

      {on !== false && (
        <div className={`flex flex-col gap-3 ${card}`} data-shuffle-mode="">
          <h3 className="font-medium">What opens it</h3>
          <Choice
            name={`${group}-mode`}
            value="all_tracks"
            checked={mode === 'all_tracks'}
            onPick={() => pickMode('all_tracks')}
            title="Every track heard in full once"
            hint="In any order, on any day."
          />
          <Choice
            name={`${group}-mode`}
            value="in_order"
            checked={mode === 'in_order'}
            onPick={() => pickMode('in_order')}
            title="Every track heard in full, in order"
            hint="Track 1, then track 2 after it, and so on. Other listens in between do not hurt, and it need not be in one sitting."
          />
        </div>
      )}

      <p className="text-sm text-neutral-400">
        A friend who has heard the release through keeps shuffle for good: tracks you add later do not lock it again. You are never locked yourself.
      </p>
    </section>
  )
}
