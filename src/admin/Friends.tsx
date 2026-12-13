import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { useAuth } from '../auth/AuthContext.ts'
import Avatar from '../components/Avatar.tsx'
import { ErrorNote, PrimaryButton, TextField } from '../components/form.tsx'
import {
  copyText,
  createInviteLink,
  createResetLink,
  deleteLink,
  INVITE_DAYS_CHOICES,
  INVITE_DAYS_DEFAULT,
  isExpired,
  isUsed,
  LABEL_MAX,
  linkUrl,
  loadFriends,
  removeFriend,
  RESET_HOURS,
  type FriendsData,
  type InviteLink,
  type Member,
} from '../lib/friends.ts'
import { cairoDate, cairoDateTime, timeLeft } from '../lib/time.ts'

// The admin's Friends screen: make invite links, see who joined, make a link
// for a forgotten password, and remove a friend.

const messageOf = (error: unknown) => (error instanceof Error ? error.message : 'Something went wrong. Try again.')

const quietButton = 'rounded-full bg-neutral-800 px-4 py-2 text-sm font-medium text-neutral-100 disabled:opacity-50'
const dangerButton = 'rounded-full bg-red-500/15 px-4 py-2 text-sm font-medium text-red-200 disabled:opacity-50'

export default function Friends() {
  const { state } = useAuth()
  const myId = state.status === 'signed-in' ? state.profile.id : null

  const [data, setData] = useState<FriendsData | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [reloadCount, setReloadCount] = useState(0)
  const [actionError, setActionError] = useState<string | null>(null)
  // The link that was just made, so it can be lit up and scrolled to.
  const [freshId, setFreshId] = useState<string | null>(null)
  // The clock, so "expires in 5 minutes" stays true while the screen is open.
  const [now, setNow] = useState(() => Date.now())

  const reload = useCallback(() => setReloadCount((count) => count + 1), [])

  useEffect(() => {
    let cancelled = false
    loadFriends().then(
      (next) => {
        if (cancelled) return
        setData(next)
        setLoadError(null)
        setNow(Date.now())
      },
      (error: unknown) => {
        if (!cancelled) setLoadError(messageOf(error))
      },
    )
    return () => {
      cancelled = true
    }
  }, [reloadCount])

  // Coming back to the screen (for example after sending a link in a chat app)
  // shows who joined in the meantime.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') reload()
    }
    document.addEventListener('visibilitychange', onVisible)
    const timer = window.setInterval(() => setNow(Date.now()), 30_000)
    return () => {
      document.removeEventListener('visibilitychange', onVisible)
      window.clearInterval(timer)
    }
  }, [reload])

  useEffect(() => {
    if (freshId) document.getElementById(`link-${freshId}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }, [freshId])

  const addLink = (link: InviteLink) => {
    setActionError(null)
    setFreshId(link.id)
    setData((current) =>
      current && {
        ...current,
        // A new reset link replaces the person's older unused ones.
        links: [
          link,
          ...current.links.filter(
            (other) => !(link.kind === 'reset' && other.kind === 'reset' && other.user_id === link.user_id && !isUsed(other)),
          ),
        ],
      },
    )
  }

  const dropLink = (id: string) => {
    setActionError(null)
    setData((current) => current && { ...current, links: current.links.filter((link) => link.id !== id) })
  }

  const dropMember = (id: string) => {
    setActionError(null)
    setData(
      (current) =>
        current && {
          members: current.members.filter((member) => member.id !== id),
          links: current.links.filter((link) => link.user_id !== id),
        },
    )
    reload()
  }

  if (!data) {
    return (
      <div className="flex flex-col gap-6">
        <h1 className="text-2xl font-bold">Friends</h1>
        {loadError ? (
          <>
            <ErrorNote>{loadError}</ErrorNote>
            <button type="button" onClick={reload} className={`${quietButton} self-start`}>
              Try again
            </button>
          </>
        ) : (
          <p className="text-neutral-400">Loading…</p>
        )}
      </div>
    )
  }

  const byId = new Map(data.members.map((member) => [member.id, member]))
  // Links nobody has used yet: the ones that still work first, then the expired ones.
  const waiting = data.links
    .filter((link) => !isUsed(link))
    .sort((a, b) => Number(isExpired(a, now)) - Number(isExpired(b, now)))
  // Which invite link each person joined with.
  const joinedWith = new Map<string, string>()
  for (const link of data.links) {
    if (link.kind === 'invite' && link.redeemed_by && link.label) joinedWith.set(link.redeemed_by, link.label)
  }
  const friendCount = data.members.filter((member) => member.role !== 'admin').length

  return (
    <div className="flex flex-col gap-8">
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-2xl font-bold">Friends</h1>
        <button type="button" onClick={reload} className="text-sm text-neutral-400 underline underline-offset-4">
          Refresh
        </button>
      </div>

      {(actionError || loadError) && <ErrorNote>{actionError ?? loadError}</ErrorNote>}

      <section aria-labelledby="invite-heading" className="flex flex-col gap-3">
        <h2 id="invite-heading" className="text-lg font-semibold">
          Invite a friend
        </h2>
        <InviteForm onCreated={addLink} onError={setActionError} />
      </section>

      <section aria-labelledby="links-heading" className="flex flex-col gap-3">
        <h2 id="links-heading" className="text-lg font-semibold">
          Links waiting to be used
        </h2>
        {waiting.length === 0 ? (
          <p className="text-sm text-neutral-400">No links are waiting. A link you create shows up here until it is used.</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {waiting.map((link) => (
              <LinkCard
                key={link.id}
                link={link}
                owner={link.user_id ? byId.get(link.user_id) : undefined}
                now={now}
                fresh={link.id === freshId}
                onDeleted={() => dropLink(link.id)}
                onError={setActionError}
              />
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="joined-heading" className="flex flex-col gap-3">
        <h2 id="joined-heading" className="text-lg font-semibold">
          Who joined <span className="font-normal text-neutral-400">· {friendCount === 1 ? '1 friend' : `${friendCount} friends`}</span>
        </h2>
        {friendCount === 0 && (
          <p className="text-sm text-neutral-400">Nobody has joined yet. Create an invite link and send it to a friend.</p>
        )}
        <ul className="flex flex-col gap-3">
          {data.members.map((member) => (
            <MemberCard
              key={member.id}
              member={member}
              isMe={member.id === myId}
              joinedWith={joinedWith.get(member.id)}
              onResetLink={addLink}
              onRemoved={() => dropMember(member.id)}
              onError={setActionError}
            />
          ))}
        </ul>
      </section>
    </div>
  )
}

function InviteForm({ onCreated, onError }: { onCreated: (link: InviteLink) => void; onError: (message: string) => void }) {
  const [label, setLabel] = useState('')
  const [days, setDays] = useState<number>(INVITE_DAYS_DEFAULT)
  const [busy, setBusy] = useState(false)

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (busy || !label.trim()) return
    setBusy(true)
    try {
      onCreated(await createInviteLink(label, days))
      setLabel('')
    } catch (error) {
      onError(messageOf(error))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4 rounded-2xl border border-neutral-800 bg-neutral-900/50 p-4">
      <TextField
        label="Who is it for?"
        name="label"
        value={label}
        onChange={(event) => setLabel(event.target.value)}
        hint="Only you see this name. It tells the links apart."
        placeholder="Their name"
        maxLength={LABEL_MAX}
        autoComplete="off"
        dir="auto"
        required
      />

      <fieldset className="flex flex-col gap-1.5">
        <legend className="mb-1.5 text-sm font-medium text-neutral-200">The link works for</legend>
        <div className="flex gap-2">
          {INVITE_DAYS_CHOICES.map((choice) => (
            <label
              key={choice}
              className={`flex-1 cursor-pointer rounded-xl border px-3 py-2.5 text-center text-sm font-medium has-focus-visible:outline-2 has-focus-visible:outline-emerald-400 ${
                days === choice ? 'border-emerald-400 bg-emerald-500/10 text-emerald-300' : 'border-neutral-700 text-neutral-300'
              }`}
            >
              <input
                type="radio"
                name="days"
                value={choice}
                checked={days === choice}
                onChange={() => setDays(choice)}
                className="sr-only"
              />
              {choice === 1 ? '1 day' : `${choice} days`}
            </label>
          ))}
        </div>
      </fieldset>

      <PrimaryButton type="submit" disabled={busy || !label.trim()}>
        {busy ? 'Creating…' : 'Create invite link'}
      </PrimaryButton>
    </form>
  )
}

// A yes / no question shown in place, instead of a pop-up window.
function Confirm({
  question,
  yes,
  busy,
  onYes,
  onNo,
}: {
  question: ReactNode
  yes: string
  busy: boolean
  onYes: () => void
  onNo: () => void
}) {
  return (
    <div role="group" className="flex flex-col gap-3 rounded-xl bg-red-500/10 p-3">
      <p className="text-sm text-red-100">{question}</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={onYes} disabled={busy} className="rounded-full bg-red-500 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">
          {busy ? 'One moment…' : yes}
        </button>
        <button type="button" onClick={onNo} disabled={busy} className={quietButton}>
          Cancel
        </button>
      </div>
    </div>
  )
}

function Chip({ tone, children }: { tone: 'green' | 'amber' | 'red' | 'grey'; children: ReactNode }) {
  const tones = {
    green: 'bg-emerald-500/15 text-emerald-300',
    amber: 'bg-amber-500/15 text-amber-300',
    red: 'bg-red-500/15 text-red-300',
    grey: 'bg-neutral-800 text-neutral-300',
  }
  return <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium ${tones[tone]}`}>{children}</span>
}

function LinkCard({
  link,
  owner,
  now,
  fresh,
  onDeleted,
  onError,
}: {
  link: InviteLink
  // The person a reset link belongs to.
  owner: Member | undefined
  now: number
  fresh: boolean
  onDeleted: () => void
  onError: (message: string) => void
}) {
  const [copied, setCopied] = useState(false)
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)

  const url = linkUrl(link.code)
  const expired = isExpired(link, now)
  const left = timeLeft(link.expires_at, now)
  const isReset = link.kind === 'reset'
  const title = isReset ? `New password for @${owner?.username ?? 'a friend'}` : link.label || 'Invite'
  const canShare = typeof navigator.share === 'function'

  const copy = async () => {
    if (await copyText(url)) {
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    } else {
      onError('Could not copy the link. Press and hold it to copy it yourself.')
    }
  }

  const share = async () => {
    try {
      await navigator.share({ title: 'MUSIC', text: isReset ? 'Your link to pick a new MUSIC password:' : 'Your invite to MUSIC:', url })
    } catch {
      // The share sheet was closed. Nothing to do.
    }
  }

  const remove = async () => {
    setBusy(true)
    try {
      await deleteLink(link.id)
      onDeleted()
    } catch (error) {
      onError(messageOf(error))
      setBusy(false)
      setAsking(false)
    }
  }

  return (
    <li
      id={`link-${link.id}`}
      className={`flex flex-col gap-3 rounded-2xl border p-4 ${fresh ? 'border-emerald-400 bg-emerald-500/5' : 'border-neutral-800 bg-neutral-900/50'}`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate font-semibold" dir="auto">
            {title}
          </p>
          <p className="text-sm text-neutral-400">
            {expired ? `Expired ${cairoDateTime(link.expires_at)}` : `Works until ${cairoDateTime(link.expires_at)} (${left} left)`}
          </p>
        </div>
        {expired ? <Chip tone="red">Expired</Chip> : <Chip tone={isReset ? 'amber' : 'green'}>{isReset ? 'Password reset' : 'Invite'}</Chip>}
      </div>

      {!expired && (
        <input
          readOnly
          value={url}
          aria-label="The link"
          onFocus={(event) => event.target.select()}
          className="w-full rounded-xl border border-neutral-800 bg-neutral-950 px-3 py-2 font-mono text-xs text-neutral-300"
        />
      )}

      {asking ? (
        <Confirm
          question={expired ? 'Delete this expired link?' : 'Delete this link? It stops working right away.'}
          yes="Yes, delete"
          busy={busy}
          onYes={() => void remove()}
          onNo={() => setAsking(false)}
        />
      ) : (
        <div className="flex flex-wrap gap-2">
          {!expired && (
            <button type="button" onClick={() => void copy()} className="rounded-full bg-emerald-500 px-4 py-2 text-sm font-bold text-black">
              {copied ? 'Copied' : 'Copy link'}
            </button>
          )}
          {!expired && canShare && (
            <button type="button" onClick={() => void share()} className={quietButton}>
              Share
            </button>
          )}
          <button type="button" onClick={() => setAsking(true)} className={quietButton}>
            Delete
          </button>
        </div>
      )}
    </li>
  )
}

function MemberCard({
  member,
  isMe,
  joinedWith,
  onResetLink,
  onRemoved,
  onError,
}: {
  member: Member
  isMe: boolean
  // The name on the invite link this person joined with.
  joinedWith: string | undefined
  onResetLink: (link: InviteLink) => void
  onRemoved: () => void
  onError: (message: string) => void
}) {
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const isAdmin = member.role === 'admin'

  const resetLink = async () => {
    setBusy(true)
    try {
      onResetLink(await createResetLink(member))
    } catch (error) {
      onError(messageOf(error))
    } finally {
      setBusy(false)
    }
  }

  const remove = async () => {
    setBusy(true)
    try {
      await removeFriend(member.id)
      onRemoved()
    } catch (error) {
      onError(messageOf(error))
      setBusy(false)
      setAsking(false)
    }
  }

  return (
    <li className="flex flex-col gap-3 rounded-2xl border border-neutral-800 bg-neutral-900/50 p-4">
      <div className="flex items-center gap-3">
        <Avatar emoji={member.avatar_emoji} color={member.avatar_color} />
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-2">
            <span className="truncate font-semibold" dir="auto">
              {member.display_name}
            </span>
            {isAdmin && <Chip tone="green">Admin</Chip>}
            {isMe && <Chip tone="grey">You</Chip>}
          </p>
          <p className="truncate text-sm text-neutral-400">@{member.username}</p>
          <p className="text-sm break-words text-neutral-500">
            Joined {cairoDate(member.created_at)}
            {joinedWith && (
              <>
                {' '}
                · link: <span dir="auto">{joinedWith}</span>
              </>
            )}
          </p>
        </div>
      </div>

      {asking ? (
        <Confirm
          question={
            <>
              Remove <strong>@{member.username}</strong>? They lose access right away and their account is deleted. This
              cannot be undone.
            </>
          }
          yes="Yes, remove"
          busy={busy}
          onYes={() => void remove()}
          onNo={() => setAsking(false)}
        />
      ) : (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void resetLink()}
            disabled={busy}
            title={`Makes a link that works for ${RESET_HOURS} hours`}
            className={quietButton}
          >
            {busy ? 'One moment…' : 'New password link'}
          </button>
          {!isAdmin && (
            <button type="button" onClick={() => setAsking(true)} disabled={busy} className={dangerButton}>
              Remove
            </button>
          )}
        </div>
      )}
    </li>
  )
}
