import { useEffect, useId, useMemo, useState } from 'react'
import { Link } from 'react-router'
import Avatar from '../../components/Avatar.tsx'
import { ErrorNote } from '../../components/form.tsx'
import { messageOf } from '../../lib/errors.ts'
import { loadFriends, type Member } from '../../lib/friends.ts'
import { loadAudience, saveAudience, savePlan, saveTeaser, scheduleRelease, type Release } from '../../lib/releases.ts'
import { createSaver, type SaveState } from '../../lib/saver.ts'
import { cairoFields, cairoInstant, plannedAt, releaseState, SCHEDULE_AHEAD_MS, TEASER_MAX } from '../../lib/schedule.ts'
import { cairoDateTime, timeLeft } from '../../lib/time.ts'
import { plural } from '../../lib/words.ts'
import { card, quietButton, SaveNote, StepLinks } from '../parts.tsx'
import { useFlushOnLeave } from '../useFlushOnLeave.ts'
import { useNow } from '../useNow.ts'
import { useWizard } from './wizard.ts'

// Wizard step 4: who gets the release, when it comes out, and the line
// friends read while they wait. The database enforces all of it: a friend
// outside the audience gets nothing of the release, and before the drop time
// nobody gets more than the waiting page.

const inputClass =
  'rounded-xl border border-neutral-700 bg-neutral-900 px-4 py-3 text-base text-neutral-50 placeholder:text-neutral-500 focus:border-emerald-400 focus:outline-none [color-scheme:dark]'

export default function Audience() {
  return (
    <div className="flex flex-col gap-8">
      <Who />
      <When />
      <Teaser />
      <StepLinks back={{ to: '../look', label: 'Back' }} next={{ to: '../preview', label: 'Next: Preview' }} />
    </div>
  )
}

// One of two choices, as a big tappable row.
function Choice({ name, checked, onPick, title, hint }: { name: string; checked: boolean; onPick: () => void; title: string; hint: string }) {
  return (
    <label className={`flex cursor-pointer items-start gap-3 rounded-xl border px-4 py-3 ${checked ? 'border-emerald-400 bg-emerald-500/10' : 'border-neutral-700'}`}>
      <input type="radio" name={name} checked={checked} onChange={onPick} className="mt-1 h-4 w-4 accent-emerald-400" />
      <span className="flex flex-col">
        <span className="font-medium">{title}</span>
        <span className="text-sm text-neutral-400">{hint}</span>
      </span>
    </label>
  )
}

// --- Who gets it -------------------------------------------------------------------

type People = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; friends: Member[] }

function Who() {
  const { release, update } = useWizard()
  const group = useId()
  const now = useNow()
  const [people, setPeople] = useState<People>({ status: 'loading' })
  const [picked, setPicked] = useState<string[]>([])
  const [mode, setMode] = useState(release.audience_mode)
  const [saving, setSaving] = useState<SaveState>({ status: 'idle' })
  const [tries, setTries] = useState(0)
  const id = release.id

  useEffect(() => {
    let cancelled = false
    Promise.all([loadFriends(), loadAudience(id)]).then(
      ([{ members }, audience]) => {
        if (cancelled) return
        const friends = members.filter((member) => member.role !== 'admin')
        setPeople({ status: 'ready', friends })
        // Someone who was removed since is not on the list any more.
        setPicked(audience.filter((userId) => friends.some((friend) => friend.id === userId)))
      },
      (error: unknown) => {
        if (!cancelled) setPeople({ status: 'error', message: messageOf(error) })
      },
    )
    return () => {
      cancelled = true
    }
  }, [id, tries])

  // Mode and list travel together, and the newest choice wins.
  const saver = useMemo(
    () =>
      createSaver<{ mode: Release['audience_mode']; picked: string[] }>(async (changes) => {
        if (!changes.mode || !changes.picked) return
        await saveAudience(id, changes.mode, changes.picked)
        update({ audience_mode: changes.mode })
      }, setSaving, 400),
    [id, update],
  )
  useFlushOnLeave(saver)

  const change = (nextMode: Release['audience_mode'], nextPicked: string[]) => {
    setMode(nextMode)
    setPicked(nextPicked)
    saver.change({ mode: nextMode, picked: nextPicked })
  }
  const toggle = (userId: string) => change(mode, picked.includes(userId) ? picked.filter((other) => other !== userId) : [...picked, userId])

  const friends = people.status === 'ready' ? people.friends : []
  const visible = releaseState(release, now) !== 'draft'

  return (
    <section aria-labelledby="who-heading" className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-4">
        <h2 id="who-heading" className="text-lg font-semibold">
          Who gets it
        </h2>
        <SaveNote state={saving} onRetry={() => void saver.flush()} />
      </div>

      <div className={`flex flex-col gap-3 ${card}`}>
        <Choice name={group} checked={mode === 'everyone'} onPick={() => change('everyone', picked)} title="Everyone" hint="Every friend, and friends who join later." />
        <Choice
          name={group}
          checked={mode === 'selected'}
          onPick={() => change('selected', picked)}
          title="Selected friends"
          hint="Only the friends you tick. Everyone else sees nothing of this release."
        />

        {mode === 'selected' && (
          <div className="flex flex-col gap-2 pt-1">
            {people.status === 'loading' && <p className="text-neutral-400">Loading your friends…</p>}
            {people.status === 'error' && (
              <>
                <ErrorNote>{people.message}</ErrorNote>
                <button type="button" onClick={() => setTries((count) => count + 1)} className={`${quietButton} self-start`}>
                  Try again
                </button>
              </>
            )}
            {people.status === 'ready' && friends.length === 0 && (
              <p className="text-sm text-neutral-400">
                Nobody has joined yet.{' '}
                <Link to="/admin/friends" className="underline underline-offset-4">
                  Invite a friend
                </Link>
                , then come back to tick them.
              </p>
            )}
            {friends.length > 0 && (
              <>
                <ul aria-label="Friends" className="flex flex-col">
                  {friends.map((friend) => (
                    <li key={friend.id}>
                      <label className="flex cursor-pointer items-center gap-3 rounded-xl px-1 py-2">
                        <input type="checkbox" checked={picked.includes(friend.id)} onChange={() => toggle(friend.id)} className="h-5 w-5 accent-emerald-400" />
                        <Avatar emoji={friend.avatar_emoji} color={friend.avatar_color} size="sm" />
                        <span className="flex min-w-0 flex-col">
                          <span className="truncate font-medium" dir="auto">
                            {friend.display_name}
                          </span>
                          <span className="truncate text-sm text-neutral-400">@{friend.username}</span>
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>
                <div className="flex flex-wrap items-center gap-2">
                  <button type="button" onClick={() => change(mode, friends.map((friend) => friend.id))} disabled={picked.length === friends.length} className={quietButton}>
                    Tick all
                  </button>
                  <button type="button" onClick={() => change(mode, [])} disabled={picked.length === 0} className={quietButton}>
                    Tick none
                  </button>
                  <p data-picked="" className={`text-sm ${picked.length === 0 ? 'text-amber-300' : 'text-neutral-400'}`}>
                    {picked.length === 0 ? 'Nobody is ticked: no friend will see this release.' : `${plural(picked.length, 'friend', 'friends')} ticked.`}
                  </p>
                </div>
              </>
            )}
          </div>
        )}

        {visible && <p className="text-sm text-neutral-400">This release is already with friends, so a change here counts at once: a friend you take off loses it right away.</p>}
      </div>
    </section>
  )
}

// --- When it comes out --------------------------------------------------------------

function When() {
  const { release, update } = useWizard()
  const group = useId()
  const now = useNow()
  const state = releaseState(release, now)
  const planned = plannedAt(release, now)
  // What the two boxes show: the planned or scheduled time, else tomorrow at 21:00.
  const start = state === 'scheduled' && release.release_at ? release.release_at : planned
  const [later, setLater] = useState(start !== null)
  const [fields, setFields] = useState(() => (start ? cairoFields(new Date(start).getTime()) : { date: cairoFields(now + 86_400_000).date, time: '21:00' }))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)

  const instant = cairoInstant(fields.date, fields.time)
  const tooSoon = instant !== null && instant < now + SCHEDULE_AHEAD_MS
  const current = state === 'scheduled' ? release.release_at : planned
  const changed = instant !== null && (current === null || new Date(current).getTime() !== instant)

  const run = async (work: () => Promise<Release>) => {
    setBusy(true)
    setError(null)
    setSaved(false)
    try {
      update(await work())
      setSaved(true)
    } catch (problem) {
      setError(messageOf(problem))
    } finally {
      setBusy(false)
    }
  }

  if (state === 'live') {
    return (
      <section aria-labelledby="when-heading" className="flex flex-col gap-4">
        <h2 id="when-heading" className="text-lg font-semibold">
          When it comes out
        </h2>
        <p className={`text-sm text-neutral-400 ${card}`}>
          It is out{release.release_at ? ` since ${cairoDateTime(release.release_at)} (Cairo time)` : ''}. To give it a new time, take it back to a draft on the Publish step first.
        </p>
      </section>
    )
  }

  return (
    <section aria-labelledby="when-heading" className="flex flex-col gap-4">
      <h2 id="when-heading" className="text-lg font-semibold">
        When it comes out
      </h2>

      <div className={`flex flex-col gap-3 ${card}`}>
        {state === 'scheduled' ? (
          <p className="text-emerald-300">
            Scheduled for <strong>{cairoDateTime(release.release_at ?? '')}</strong> (Cairo time). Friends see the countdown now.
          </p>
        ) : (
          <>
            <Choice
              name={group}
              checked={!later}
              onPick={() => {
                setLater(false)
                setSaved(false)
                // A time that was planned is taken away again.
                if (planned) void run(() => savePlan(release.id, null))
              }}
              title="When I publish it"
              hint="It goes out the moment you press Publish."
            />
            <Choice name={group} checked={later} onPick={() => setLater(true)} title="At a set time" hint="Friends get a countdown page until then." />
          </>
        )}

        {(later || state === 'scheduled') && (
          <div className="flex flex-col gap-3 pt-1">
            <div className="flex flex-wrap gap-3">
              <label className="flex flex-col gap-1.5 text-sm font-medium text-neutral-200">
                Day
                <input
                  type="date"
                  name="drop-date"
                  value={fields.date}
                  onChange={(event) => {
                    setFields({ ...fields, date: event.target.value })
                    setSaved(false)
                  }}
                  className={inputClass}
                />
              </label>
              <label className="flex flex-col gap-1.5 text-sm font-medium text-neutral-200">
                Time (Cairo)
                <input
                  type="time"
                  name="drop-time"
                  value={fields.time}
                  onChange={(event) => {
                    setFields({ ...fields, time: event.target.value })
                    setSaved(false)
                  }}
                  className={inputClass}
                />
              </label>
            </div>
            <p data-time-note="" className={`text-sm ${instant === null || tooSoon ? 'text-amber-300' : 'text-neutral-400'}`}>
              {instant === null
                ? 'Pick a day and a time.'
                : tooSoon
                  ? 'That time has passed, or is only a moment away. Pick a later one.'
                  : `${cairoDateTime(new Date(instant).toISOString())}, Cairo time. That is in ${timeLeft(new Date(instant).toISOString(), now)}.`}
            </p>
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                disabled={busy || instant === null || tooSoon || !changed}
                onClick={() => {
                  if (instant === null) return
                  const iso = new Date(instant).toISOString()
                  void run(() => (state === 'scheduled' ? scheduleRelease(release.id, iso) : savePlan(release.id, iso)))
                }}
                className={quietButton}
              >
                {busy ? 'One moment…' : state === 'scheduled' ? 'Move the drop to this time' : 'Keep this time'}
              </button>
              {saved && !changed && (
                <span role="status" className="text-sm text-neutral-400">
                  Saved
                </span>
              )}
            </div>
            {state === 'draft' && (
              <p className="text-sm text-neutral-400">
                Nothing goes out yet. On the Publish step you then schedule the release for this time, and from that moment friends see the countdown.
              </p>
            )}
          </div>
        )}
        {error && <ErrorNote>{error}</ErrorNote>}
      </div>
    </section>
  )
}

// --- The teaser ------------------------------------------------------------------------

function Teaser() {
  const { release, update } = useWizard()
  const id = useId()
  const [text, setText] = useState(release.teaser_text ?? '')
  const [saving, setSaving] = useState<SaveState>({ status: 'idle' })
  const releaseId = release.id

  const saver = useMemo(
    () =>
      createSaver<{ text: string }>(async (changes) => {
        if (changes.text === undefined) return
        const saved = await saveTeaser(releaseId, changes.text)
        update({ teaser_text: saved.teaser_text })
      }, setSaving),
    [releaseId, update],
  )
  useFlushOnLeave(saver)

  return (
    <section aria-labelledby="teaser-heading" className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-4">
        <h2 id="teaser-heading" className="text-lg font-semibold">
          Teaser
        </h2>
        <SaveNote state={saving} onRetry={() => void saver.flush()} />
      </div>
      <div className={`flex flex-col gap-2 ${card}`}>
        <label htmlFor={id} className="text-sm font-medium text-neutral-200">
          A line for the countdown page
        </label>
        <textarea
          id={id}
          name="teaser"
          dir="auto"
          rows={3}
          maxLength={TEASER_MAX}
          value={text}
          onChange={(event) => {
            setText(event.target.value)
            saver.change({ text: event.target.value })
          }}
          onBlur={() => void saver.flush()}
          placeholder="Optional"
          className="w-full rounded-xl border border-neutral-700 bg-neutral-900 px-4 py-3 text-base text-neutral-50 placeholder:text-neutral-500 focus:border-emerald-400 focus:outline-none"
        />
        <p className="text-sm text-neutral-400">
          Friends read this while they wait for the drop. The countdown page shows the blurred cover, the countdown and the number of tracks. It does not show
          the title of the release or the names of the tracks, so anything you want known before the drop goes here. {text.length} of {TEASER_MAX} letters.
        </p>
      </div>
    </section>
  )
}
