import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { useAuth } from '../auth/AuthContext.ts'
import RequireMember from '../auth/RequireMember.tsx'

// Wraps the admin panel. Friends who type its address get a polite no. (This
// is only for convenience: the database refuses admin data to everyone else.)
export default function RequireAdmin({ children }: { children: ReactNode }) {
  return (
    <RequireMember>
      <AdminOnly>{children}</AdminOnly>
    </RequireMember>
  )
}

function AdminOnly({ children }: { children: ReactNode }) {
  const { state } = useAuth()
  if (state.status === 'signed-in' && state.profile.role === 'admin') return children

  return (
    <main className="mx-auto flex min-h-full max-w-sm flex-col items-center justify-center gap-4 p-6 text-center">
      <h1 className="text-2xl font-bold">Admin only</h1>
      <p className="text-neutral-300">This part of MUSIC is only for the person who runs it.</p>
      <Link to="/" className="rounded-full bg-neutral-100 px-5 py-2 font-medium text-black">
        Back to the app
      </Link>
    </main>
  )
}
