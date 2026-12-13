import { useState, type FormEvent } from 'react'
import { Link, Navigate, useLocation } from 'react-router'
import { useAuth } from '../auth/AuthContext.ts'
import { ErrorNote, PasswordField, PrimaryButton, TextField } from '../components/form.tsx'
import { normalizeUsername } from '../lib/auth.ts'

export default function Login() {
  const { state, signIn } = useAuth()
  const location = useLocation()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Where the person was heading before they were asked to log in.
  const from = (location.state as { from?: unknown } | null)?.from
  const target = typeof from === 'string' && from.startsWith('/') ? from : '/'

  if (state.status === 'loading') {
    return (
      <main className="flex min-h-full items-center justify-center p-6">
        <p className="text-neutral-400">Loading…</p>
      </main>
    )
  }
  // Already logged in (or just logged in): go on to the app.
  if (state.status !== 'signed-out') return <Navigate to={target} replace />

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setError(null)
    const message = await signIn(username, password)
    setBusy(false)
    if (message) setError(message)
  }

  return (
    <main className="mx-auto flex min-h-full max-w-sm flex-col justify-center gap-8 p-6">
      <h1 className="text-center text-5xl font-bold tracking-[0.3em]">MUSIC</h1>

      <form onSubmit={submit} className="flex flex-col gap-4">
        <TextField
          label="Username"
          name="username"
          value={username}
          onChange={(event) => setUsername(normalizeUsername(event.target.value))}
          autoComplete="username"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          required
        />
        <PasswordField
          label="Password"
          name="password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          autoComplete="current-password"
          required
        />
        {error && <ErrorNote>{error}</ErrorNote>}
        <PrimaryButton type="submit" disabled={busy || !username || !password}>
          {busy ? 'Logging in…' : 'Log in'}
        </PrimaryButton>
      </form>

      <div className="flex flex-col items-center gap-2 text-center text-sm text-neutral-400">
        <p>No account yet? You need an invite link. Forgot your password? Ask for a reset link.</p>
        <Link to="/network-test" className="underline underline-offset-4">
          Connection test
        </Link>
      </div>
    </main>
  )
}
