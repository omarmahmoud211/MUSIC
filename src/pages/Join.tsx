import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { useAuth } from '../auth/AuthContext.ts'
import { ErrorNote, PasswordField, PrimaryButton, TextField } from '../components/form.tsx'
import {
  callRedeem,
  normalizeUsername,
  PASSWORD_MAX,
  PASSWORD_MIN,
  passwordProblem,
  REDEEM_MESSAGES,
  USERNAME_PATTERN,
  type RedeemError,
} from '../lib/auth.ts'

// The page behind an invite link or a reset link: /join/<code>.
//   Invite link: pick a username and a password, and the account is created.
//   Reset link: pick a new password for an existing account.

type LinkState =
  | { step: 'checking' }
  | { step: 'bad'; error: RedeemError }
  | { step: 'ready'; kind: 'invite' }
  | { step: 'ready'; kind: 'reset'; username: string }

export default function Join() {
  const { code: rawCode = '' } = useParams()
  const code = rawCode.trim().toLowerCase()
  const { state, signIn, signOut } = useAuth()
  const navigate = useNavigate()

  const [link, setLink] = useState<LinkState>({ step: 'checking' })
  const [checkCount, setCheckCount] = useState(0)
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [repeat, setRepeat] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Set once the link has been used, so the page stops reacting to the login that follows.
  const [finished, setFinished] = useState<'opening' | 'login-needed' | null>(null)

  // Ask the server whether the link is still good.
  useEffect(() => {
    let cancelled = false
    callRedeem({ action: 'check', code }).then((result) => {
      if (cancelled) return
      if (!result.ok) setLink({ step: 'bad', error: result.error })
      else if (result.kind === 'reset') setLink({ step: 'ready', kind: 'reset', username: result.username ?? '' })
      else setLink({ step: 'ready', kind: 'invite' })
    })
    return () => {
      cancelled = true
    }
  }, [code, checkCount])

  const checkAgain = useCallback(() => {
    setLink({ step: 'checking' })
    setCheckCount((count) => count + 1)
  }, [])

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (busy || link.step !== 'ready') return
    setError(null)

    const name = link.kind === 'invite' ? normalizeUsername(username) : link.username
    if (link.kind === 'invite' && !USERNAME_PATTERN.test(name)) {
      setError(REDEEM_MESSAGES.username_invalid)
      return
    }
    const weakness = passwordProblem(password)
    if (weakness) {
      setError(weakness)
      return
    }
    if (password !== repeat) {
      setError('The two passwords are not the same.')
      return
    }

    setBusy(true)
    const result = await callRedeem(
      link.kind === 'invite'
        ? { action: 'redeem', code, username: name, password }
        : { action: 'redeem', code, password },
    )
    if (!result.ok) {
      // On a weak connection the first try can succeed without the answer
      // arriving, and the next try then finds the link used. If these details
      // log in, the account is there, so open the app.
      if (result.error === 'invite_used' && !(await signIn(name, password))) {
        setFinished('opening')
        navigate('/', { replace: true })
        return
      }
      setBusy(false)
      // A link that stopped being valid replaces the whole form.
      if (result.error === 'invite_used' || result.error === 'invite_expired' || result.error === 'invite_not_found') {
        setLink({ step: 'bad', error: result.error })
      } else {
        setError(REDEEM_MESSAGES[result.error])
      }
      return
    }

    // The account is ready. Log in with it straight away.
    setFinished('opening')
    const loginProblem = await signIn(result.username ?? name, password)
    if (loginProblem) {
      setFinished('login-needed')
      return
    }
    navigate('/', { replace: true })
  }

  const frame = (content: ReactNode) => (
    <main className="mx-auto flex min-h-full max-w-sm flex-col justify-center gap-6 p-6">
      <h1 className="text-center text-4xl font-bold tracking-[0.3em]">MUSIC</h1>
      {content}
    </main>
  )

  if (finished === 'opening') return frame(<p className="text-center text-neutral-300">Opening MUSIC…</p>)

  if (finished === 'login-needed') {
    return frame(
      <div className="flex flex-col items-center gap-4 text-center">
        <p className="text-neutral-200">Done. Your password is set. Log in with your username and password.</p>
        <Link to="/login" className="rounded-full bg-emerald-500 px-5 py-3 font-bold text-black">
          Go to log in
        </Link>
      </div>,
    )
  }

  if (state.status === 'loading' || link.step === 'checking') {
    return frame(<p className="text-center text-neutral-400">Checking your link…</p>)
  }

  // Someone is already logged in on this device.
  if (state.status !== 'signed-out') {
    return frame(
      <div className="flex flex-col items-center gap-4 text-center">
        <p className="text-neutral-200">
          {state.status === 'signed-in'
            ? `You are already logged in as @${state.profile.username}.`
            : 'You are already logged in on this device.'}{' '}
          To use this link, log out first.
        </p>
        <div className="flex gap-3">
          <button
            type="button"
            onClick={() => void signOut()}
            className="rounded-full bg-neutral-100 px-5 py-2 font-medium text-black"
          >
            Log out and use this link
          </button>
          <Link to="/" className="rounded-full bg-neutral-800 px-5 py-2 font-medium">
            Stay logged in
          </Link>
        </div>
      </div>,
    )
  }

  if (link.step === 'bad') {
    const canRetry = link.error === 'network' || link.error === 'server_error'
    return frame(
      <div className="flex flex-col items-center gap-4 text-center">
        <ErrorNote>{REDEEM_MESSAGES[link.error]}</ErrorNote>
        {canRetry && (
          <button
            type="button"
            onClick={checkAgain}
            className="rounded-full bg-neutral-100 px-5 py-2 font-medium text-black"
          >
            Try again
          </button>
        )}
        <Link to="/login" className="text-sm text-neutral-400 underline underline-offset-4">
          I already have an account
        </Link>
      </div>,
    )
  }

  return frame(
    <form onSubmit={submit} className="flex flex-col gap-4">
      <p className="text-center text-neutral-200">
        {link.kind === 'invite'
          ? 'You are invited. Pick a username and a password.'
          : `Pick a new password for @${link.username}.`}
      </p>

      {link.kind === 'invite' ? (
        <TextField
          label="Username"
          name="username"
          value={username}
          onChange={(event) => setUsername(normalizeUsername(event.target.value))}
          hint="3 to 20 characters: small letters, numbers and _. You log in with it, and it cannot be changed later."
          autoComplete="username"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          maxLength={20}
          required
        />
      ) : (
        // Hidden from view, but lets a password manager save the new password under the right name.
        <input type="text" name="username" value={link.username} autoComplete="username" readOnly hidden />
      )}

      <PasswordField
        label={link.kind === 'invite' ? 'Password' : 'New password'}
        name="new-password"
        value={password}
        onChange={(event) => setPassword(event.target.value)}
        hint={`At least ${PASSWORD_MIN} characters.`}
        autoComplete="new-password"
        maxLength={PASSWORD_MAX}
        required
      />
      <PasswordField
        label="Password again"
        name="repeat-password"
        value={repeat}
        onChange={(event) => setRepeat(event.target.value)}
        autoComplete="new-password"
        maxLength={PASSWORD_MAX}
        required
      />

      {error && <ErrorNote>{error}</ErrorNote>}

      <PrimaryButton type="submit" disabled={busy}>
        {busy ? 'One moment…' : link.kind === 'invite' ? 'Create my account' : 'Save new password'}
      </PrimaryButton>
    </form>,
  )
}
