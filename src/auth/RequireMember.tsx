import type { ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router'
import Onboarding from '../pages/Onboarding.tsx'
import { useAuth } from './AuthContext.ts'

// Wraps every page that needs a logged-in member. Everyone else is sent to the
// login page. (This is only for convenience: the database is what actually
// refuses data to people who are not members.)
export default function RequireMember({ children }: { children: ReactNode }) {
  const { state, signOut, reloadProfile } = useAuth()
  const location = useLocation()

  if (state.status === 'loading') {
    return (
      <main className="flex min-h-full items-center justify-center p-6">
        <p className="text-neutral-400">Loading…</p>
      </main>
    )
  }

  if (state.status === 'signed-out') {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />
  }

  if (state.status === 'no-profile') {
    return (
      <main className="mx-auto flex min-h-full max-w-sm flex-col items-center justify-center gap-4 p-6 text-center">
        <h1 className="text-2xl font-bold">No access</h1>
        <p className="text-neutral-300">This account is not part of MUSIC any more.</p>
        <button
          type="button"
          onClick={() => void signOut()}
          className="rounded-full bg-neutral-100 px-5 py-2 font-medium text-black"
        >
          Log out
        </button>
      </main>
    )
  }

  if (state.status === 'error') {
    return (
      <main className="mx-auto flex min-h-full max-w-sm flex-col items-center justify-center gap-4 p-6 text-center">
        <h1 className="text-2xl font-bold">Could not load your profile</h1>
        <p className="text-neutral-300">Check your connection, then try again.</p>
        <div className="flex gap-3">
          <button
            type="button"
            onClick={reloadProfile}
            className="rounded-full bg-neutral-100 px-5 py-2 font-medium text-black"
          >
            Try again
          </button>
          <button
            type="button"
            onClick={() => void signOut()}
            className="rounded-full bg-neutral-800 px-5 py-2 font-medium"
          >
            Log out
          </button>
        </div>
      </main>
    )
  }

  // Once, before anything else: the name and the face friends will see.
  if (!state.profile.onboarded_at) return <Onboarding profile={state.profile} />

  return children
}
