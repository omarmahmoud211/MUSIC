import { Link } from 'react-router'
import { useAuth } from '../auth/AuthContext.ts'
import Avatar from '../components/Avatar.tsx'

// Placeholder until step 1.6 builds the real Home. It shows who is logged in,
// lets them log out, and gives the admin a way into the admin panel.
export default function Home() {
  const { state, signOut } = useAuth()
  if (state.status !== 'signed-in') return null
  const { profile } = state

  return (
    <main className="mx-auto flex min-h-full max-w-sm flex-col items-center justify-center gap-6 p-6 text-center">
      <h1 className="text-5xl font-bold tracking-[0.3em]">MUSIC</h1>

      <div className="flex flex-col items-center gap-2">
        <Avatar emoji={profile.avatar_emoji} color={profile.avatar_color} size="lg" />
        <p className="text-xl font-semibold" dir="auto">
          {profile.display_name}
        </p>
        <p className="text-neutral-400">
          @{profile.username}
          {profile.role === 'admin' && (
            <span className="ml-2 rounded-full bg-emerald-500/15 px-2 py-0.5 text-sm text-emerald-300">admin</span>
          )}
        </p>
      </div>

      <p className="rounded-full bg-emerald-500/15 px-4 py-2 text-emerald-300">
        You are in. Releases will show up here soon.
      </p>

      {profile.role === 'admin' && (
        <Link to="/admin" className="w-full rounded-full bg-emerald-500 px-5 py-3 text-base font-bold text-black">
          Open the admin panel
        </Link>
      )}

      <div className="flex flex-col items-center gap-3 text-sm">
        <button
          type="button"
          onClick={() => void signOut()}
          className="rounded-full bg-neutral-100 px-5 py-2 font-medium text-black"
        >
          Log out
        </button>
        <Link to="/network-test" className="text-neutral-400 underline underline-offset-4">
          Connection test
        </Link>
      </div>
    </main>
  )
}
