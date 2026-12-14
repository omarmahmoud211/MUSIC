import { useEffect, useState, type FormEvent } from 'react'
import { ErrorNote, PrimaryButton, TextField } from '../components/form.tsx'
import { BADGE_ICON_DEFAULT, BADGE_NAME_MAX, BADGE_TEXT_MAX, badgeProblem, tidyBadgeIcon, tidyBadgeName, tidyBadgeText, type Award, type Badge } from '../lib/badgeInfo.ts'
import { addBadge, giveBadge, loadAllAwards, loadBadges, removeBadge, saveBadge, takeBadge } from '../lib/badges.ts'
import { messageOf } from '../lib/errors.ts'
import { loadListeners, type Listener } from '../lib/extras.ts'
import { plural } from '../lib/words.ts'
import { card, Confirm, dangerButton, quietButton } from './parts.tsx'

// The admin's Badges screen. Three badges hand themselves out (Day One,
// First Listener, Front to Back); here the admin sees how often, makes
// badges of his own, and gives those to friends by hand.

interface Loaded {
  badges: Badge[]
  awards: Award[]
  friends: Listener[]
}

export default function Badges() {
  const [data, setData] = useState<Loaded | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [tries, setTries] = useState(0)

  useEffect(() => {
    let cancelled = false
    Promise.all([loadBadges(), loadAllAwards(), loadListeners()]).then(
      ([badges, awards, friends]) => {
        if (cancelled) return
        setData({ badges, awards, friends })
        setLoadError(null)
      },
      (error: unknown) => {
        if (!cancelled) setLoadError(messageOf(error))
      },
    )
    return () => {
      cancelled = true
    }
  }, [tries])

  const change = (next: (now: Loaded) => Loaded) => setData((now) => (now ? next(now) : now))
  const automatic = data?.badges.filter((badge) => !badge.custom) ?? []
  const custom = data?.badges.filter((badge) => badge.custom) ?? []

  return (
    <div className="flex max-w-2xl flex-col gap-8">
      <header className="flex flex-col gap-2">
        <h1 className="text-2xl font-bold">Badges</h1>
        <p className="text-neutral-400">Medals on a friend’s profile. Three hand themselves out; the rest are yours to make and to give.</p>
      </header>

      {loadError && (
        <div className="flex flex-col items-start gap-3">
          <ErrorNote>{loadError}</ErrorNote>
          <button type="button" onClick={() => setTries((count) => count + 1)} className={quietButton}>
            Try again
          </button>
        </div>
      )}
      {!data && !loadError && <p className="text-neutral-400">Loading…</p>}

      {data && (
        <>
          <section aria-labelledby="automatic-heading" className="flex flex-col gap-3">
            <h2 id="automatic-heading" className="text-lg font-semibold">
              Automatic
            </h2>
            <ul className="flex flex-col gap-3">
              {automatic.map((badge) => {
                const times = data.awards.filter((award) => award.badgeId === badge.id).length
                return (
                  <li key={badge.id} data-badge={badge.key} className={`${card} flex items-center gap-4`}>
                    <span aria-hidden="true" className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-neutral-800 text-2xl">
                      {badge.icon}
                    </span>
                    <div className="min-w-0">
                      <p className="font-semibold">{badge.name}</p>
                      <p className="text-sm text-neutral-400">{badge.description}</p>
                      <p data-badge-times="" className="mt-1 text-sm text-neutral-300">
                        {times === 0 ? 'Nobody has earned it yet.' : `Earned ${plural(times, 'time', 'times')}.`}
                      </p>
                    </div>
                  </li>
                )
              })}
            </ul>
            <p className="text-sm text-neutral-400">The hours that count as Day One are on the Rules screen.</p>
          </section>

          <section aria-labelledby="custom-heading" className="flex flex-col gap-3">
            <h2 id="custom-heading" className="text-lg font-semibold">
              Your badges
            </h2>
            {custom.length === 0 && <p className="text-sm text-neutral-400">None yet. Make one below: for the friend who came to every show, who found the hidden track first, anything.</p>}
            <ul className="flex flex-col gap-4">
              {custom.map((badge) => (
                <CustomBadge
                  key={badge.id}
                  badge={badge}
                  friends={data.friends}
                  has={new Set(data.awards.filter((award) => award.badgeId === badge.id).map((award) => award.userId))}
                  onSaved={(saved) => change((now) => ({ ...now, badges: now.badges.map((one) => (one.id === saved.id ? saved : one)) }))}
                  onRemoved={() => change((now) => ({ ...now, badges: now.badges.filter((one) => one.id !== badge.id), awards: now.awards.filter((award) => award.badgeId !== badge.id) }))}
                  onGiven={(userId, given) =>
                    change((now) => ({
                      ...now,
                      awards: given
                        ? [...now.awards, { badgeId: badge.id, userId, releaseId: null, awardedAt: new Date().toISOString() }]
                        : now.awards.filter((award) => !(award.badgeId === badge.id && award.userId === userId)),
                    }))
                  }
                />
              ))}
            </ul>
            <NewBadge onMade={(badge) => change((now) => ({ ...now, badges: [...now.badges, badge] }))} />
          </section>
        </>
      )}
    </div>
  )
}

// The three boxes of a badge: its emoji, its name, what it is for.
function BadgeBoxes({ icon, name, text, onIcon, onName, onText }: { icon: string; name: string; text: string; onIcon: (next: string) => void; onName: (next: string) => void; onText: (next: string) => void }) {
  return (
    <div className="flex flex-col gap-3">
      <div className="flex gap-3">
        <div className="w-20 shrink-0">
          <TextField label="Emoji" name="badge-icon" value={icon} onChange={(event) => onIcon(event.target.value)} placeholder={BADGE_ICON_DEFAULT} autoComplete="off" />
        </div>
        <div className="min-w-0 flex-1">
          <TextField label="Name" name="badge-name" value={name} onChange={(event) => onName(event.target.value)} maxLength={BADGE_NAME_MAX} placeholder="Like “Front Row”" autoComplete="off" />
        </div>
      </div>
      <TextField label="What it is for" name="badge-text" value={text} onChange={(event) => onText(event.target.value)} maxLength={BADGE_TEXT_MAX} placeholder="One line friends read under the medal" autoComplete="off" />
    </div>
  )
}

function NewBadge({ onMade }: { onMade: (badge: Badge) => void }) {
  const [icon, setIcon] = useState('')
  const [name, setName] = useState('')
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const make = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const problem = badgeProblem({ name })
    if (problem) {
      setError(problem)
      return
    }
    setBusy(true)
    setError(null)
    try {
      onMade(await addBadge({ name: tidyBadgeName(name), description: tidyBadgeText(text), icon: tidyBadgeIcon(icon) }))
      setIcon('')
      setName('')
      setText('')
    } catch (failure) {
      setError(messageOf(failure))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={(event) => void make(event)} data-new-badge="" className={`${card} flex flex-col gap-4`}>
      <h3 className="font-semibold">A new badge</h3>
      <BadgeBoxes icon={icon} name={name} text={text} onIcon={setIcon} onName={setName} onText={setText} />
      {error && <ErrorNote>{error}</ErrorNote>}
      <PrimaryButton type="submit" disabled={busy}>
        {busy ? 'One moment…' : 'Make the badge'}
      </PrimaryButton>
    </form>
  )
}

function CustomBadge({
  badge,
  friends,
  has,
  onSaved,
  onRemoved,
  onGiven,
}: {
  badge: Badge
  friends: Listener[]
  // The friends who have it.
  has: Set<string>
  onSaved: (badge: Badge) => void
  onRemoved: () => void
  onGiven: (userId: string, given: boolean) => void
}) {
  const [icon, setIcon] = useState(badge.icon)
  const [name, setName] = useState(badge.name)
  const [text, setText] = useState(badge.description)
  const [busy, setBusy] = useState(false)
  const [asking, setAsking] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // The friend whose tick is on its way to the server.
  const [giving, setGiving] = useState<string | null>(null)

  const next = { name: tidyBadgeName(name), description: tidyBadgeText(text), icon: tidyBadgeIcon(icon) }
  const changed = next.name !== badge.name || next.description !== badge.description || next.icon !== badge.icon

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const problem = badgeProblem({ name })
    if (problem) {
      setError(problem)
      return
    }
    setBusy(true)
    setError(null)
    try {
      const saved = await saveBadge(badge.id, next)
      setIcon(saved.icon)
      setName(saved.name)
      setText(saved.description)
      onSaved(saved)
    } catch (failure) {
      setError(messageOf(failure))
    } finally {
      setBusy(false)
    }
  }
  const remove = async () => {
    setBusy(true)
    setError(null)
    try {
      await removeBadge(badge.id)
      onRemoved()
    } catch (failure) {
      setError(messageOf(failure))
      setBusy(false)
      setAsking(false)
    }
  }
  const tick = async (friend: Listener, given: boolean) => {
    setGiving(friend.id)
    setError(null)
    try {
      await (given ? giveBadge(badge.id, friend.id) : takeBadge(badge.id, friend.id))
      onGiven(friend.id, given)
    } catch (failure) {
      setError(messageOf(failure))
    } finally {
      setGiving(null)
    }
  }

  return (
    <li data-badge={badge.id} className={`${card} flex flex-col gap-4`}>
      <form onSubmit={(event) => void save(event)} className="flex flex-col gap-4">
        <BadgeBoxes icon={icon} name={name} text={text} onIcon={setIcon} onName={setName} onText={setText} />
        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" disabled={busy || !changed} className={quietButton}>
            {busy && !asking ? 'Saving…' : changed ? 'Save changes' : 'Saved'}
          </button>
        </div>
      </form>

      <fieldset data-badge-friends="" className="flex flex-col gap-2">
        <legend className="mb-2 text-sm font-medium text-neutral-200">Who has it</legend>
        {friends.length === 0 && <p className="text-sm text-neutral-400">No friends have joined yet.</p>}
        {friends.map((friend) => (
          <label key={friend.id} className="flex items-center gap-3 rounded-xl bg-neutral-900 px-3 py-2.5">
            <input
              type="checkbox"
              name="badge-friend"
              value={friend.id}
              checked={has.has(friend.id)}
              disabled={giving !== null}
              onChange={(event) => void tick(friend, event.target.checked)}
              className="h-5 w-5 accent-emerald-500"
            />
            <span className="min-w-0 truncate" dir="auto">
              {friend.name}
            </span>
          </label>
        ))}
        <p data-badge-given="" className="text-sm text-neutral-400">
          {has.size === 0 ? 'Nobody has it yet. A friend you tick sees the medal pop the next time they open the app.' : `${plural(has.size, 'friend has', 'friends have')} it.`}
        </p>
      </fieldset>

      {error && <ErrorNote>{error}</ErrorNote>}

      {asking ? (
        <Confirm question={`Delete “${badge.name}”? Everyone who has it loses it.`} yes="Yes, delete" busy={busy} onYes={() => void remove()} onNo={() => setAsking(false)} />
      ) : (
        <button type="button" onClick={() => setAsking(true)} className={`${dangerButton} self-start`}>
          Delete this badge
        </button>
      )}
    </li>
  )
}
