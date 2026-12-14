import { useState, type FormEvent, type ReactNode } from 'react'
import type { Profile } from '../auth/AuthContext.ts'
import { messageOf } from '../lib/errors.ts'
import { finishOnboarding } from '../lib/profile.ts'
import { AVATAR_COLORS, AVATAR_EMOJI, NAME_MAX, nameProblem } from '../lib/profileRules.ts'

// Choosing the name and the face friends see: a name, an emoji and a color,
// with the avatar drawn large as it will look. Used on the welcome page and
// from the account menu.
//
// action is the word on the button; children sit next to it.
export default function ProfileForm({ profile, action, onSaved, children }: { profile: Profile; action: string; onSaved: (saved: Profile) => void; children?: ReactNode }) {
  // A new account's name is its username until the person picks one.
  const [name, setName] = useState(profile.display_name === profile.username ? '' : profile.display_name)
  const [emoji, setEmoji] = useState(profile.avatar_emoji)
  const [color, setColor] = useState(profile.avatar_color.toLowerCase())
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (busy) return
    const problem = nameProblem(name)
    if (problem) {
      setError(problem)
      return
    }
    setBusy(true)
    setError(null)
    try {
      onSaved(await finishOnboarding(name, emoji, color))
    } catch (problemSaving) {
      setError(messageOf(problemSaving))
      setBusy(false)
    }
  }

  // An avatar from before the choices were set stays on offer.
  const faces = AVATAR_EMOJI.some((choice) => choice.emoji === profile.avatar_emoji) ? AVATAR_EMOJI : [{ emoji: profile.avatar_emoji, name: 'Your face now' }, ...AVATAR_EMOJI]
  const colors = AVATAR_COLORS.some((choice) => choice.color === profile.avatar_color.toLowerCase())
    ? AVATAR_COLORS
    : [{ color: profile.avatar_color.toLowerCase(), name: 'Your color now' }, ...AVATAR_COLORS]
  const ring = 'peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-ink'

  return (
    <form onSubmit={(event) => void save(event)} className="flex flex-col gap-7" noValidate>
      {/* The avatar as it will look, changing with every choice. */}
      <div className="flex items-center gap-4">
        <span
          data-avatar-preview=""
          aria-hidden="true"
          className="flex h-24 w-24 shrink-0 items-center justify-center rounded-full text-5xl shadow-xl shadow-black/40 ring-1 ring-white/25 transition-colors duration-300"
          style={{ backgroundColor: color }}
        >
          {emoji}
        </span>
        <p className="min-w-0">
          <span data-name-preview="" className="block truncate text-2xl font-bold" dir="auto">
            {name.trim() || `@${profile.username}`}
          </span>
          <span className="block truncate text-muted">@{profile.username}</span>
        </p>
      </div>

      <label className="flex flex-col gap-2">
        <span className="font-semibold">Your name</span>
        <input
          type="text"
          name="display-name"
          dir="auto"
          value={name}
          maxLength={NAME_MAX}
          autoComplete="nickname"
          enterKeyHint="done"
          placeholder={profile.username}
          onChange={(event) => {
            setName(event.target.value)
            setError(null)
          }}
          className="rounded-2xl border border-ink/15 bg-ink/10 px-4 py-3 text-lg text-ink placeholder:text-muted focus:border-accent focus:outline-none"
        />
      </label>

      <fieldset>
        <legend className="mb-3 font-semibold">Your face</legend>
        <div className="grid grid-cols-6 gap-2">
          {faces.map((choice) => (
            <label key={choice.emoji} className="relative cursor-pointer">
              <input type="radio" name="avatar-emoji" value={choice.emoji} checked={emoji === choice.emoji} onChange={() => setEmoji(choice.emoji)} className="peer sr-only" />
              <span
                aria-hidden="true"
                className={`react flex aspect-square items-center justify-center rounded-2xl bg-ink/5 text-2xl peer-checked:bg-ink/20 peer-checked:ring-2 peer-checked:ring-accent peer-focus-visible:outline-offset-2 ${ring}`}
              >
                {choice.emoji}
              </span>
              <span className="sr-only">{choice.name}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset>
        <legend className="mb-3 font-semibold">Your color</legend>
        <div className="flex flex-wrap gap-3">
          {colors.map((choice) => (
            <label key={choice.color} className="relative cursor-pointer">
              <input type="radio" name="avatar-color" value={choice.color} checked={color === choice.color} onChange={() => setColor(choice.color)} className="peer sr-only" />
              <span
                aria-hidden="true"
                className={`react block h-10 w-10 rounded-full ring-1 ring-white/25 peer-checked:ring-[3px] peer-checked:ring-ink peer-focus-visible:outline-offset-4 ${ring}`}
                style={{ backgroundColor: choice.color }}
              />
              <span className="sr-only">{choice.name}</span>
            </label>
          ))}
        </div>
      </fieldset>

      {error && (
        <p role="alert" className="rounded-2xl bg-red-500/15 px-4 py-3 text-sm text-red-100">
          {error}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-4">
        <button type="submit" disabled={busy} className="react metal rounded-full px-8 py-3 text-base font-bold">
          {busy ? 'Saving…' : action}
        </button>
        {children}
      </div>
    </form>
  )
}
