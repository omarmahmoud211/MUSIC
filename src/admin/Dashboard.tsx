import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { useAuth } from '../auth/AuthContext.ts'
import { isExpired, isUsed, loadFriends } from '../lib/friends.ts'

// The admin's first screen. Each later step adds its own card here (latest
// release, next drop, storage used, unread notes). A card shows up only when
// there is something to put in it.

interface FriendCounts {
  friends: number
  waitingLinks: number
}

export default function Dashboard() {
  const { state } = useAuth()
  const [counts, setCounts] = useState<FriendCounts | null>(null)

  useEffect(() => {
    let cancelled = false
    loadFriends().then(
      ({ members, links }) => {
        if (cancelled) return
        setCounts({
          friends: members.filter((member) => member.role !== 'admin').length,
          waitingLinks: links.filter((link) => !isUsed(link) && !isExpired(link)).length,
        })
      },
      () => {
        // The card simply stays out. The Friends screen explains what is wrong.
      },
    )
    return () => {
      cancelled = true
    }
  }, [])

  const name = state.status === 'signed-in' ? state.profile.display_name : ''

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold">Dashboard</h1>
        {name && (
          <p className="text-neutral-400">
            Hi, <span dir="auto">{name}</span>.
          </p>
        )}
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <Link
          to="/admin/friends"
          className="flex flex-col gap-1 rounded-2xl border border-neutral-800 bg-neutral-900/50 p-4 hover:border-neutral-600"
        >
          <span className="text-sm text-neutral-400">Friends</span>
          <span className="text-3xl font-bold">{counts ? counts.friends : '–'}</span>
          <span className="text-sm text-neutral-400">
            {!counts
              ? 'Invite links and who joined'
              : counts.waitingLinks === 0
                ? 'No invite links waiting'
                : counts.waitingLinks === 1
                  ? '1 link waiting to be used'
                  : `${counts.waitingLinks} links waiting to be used`}
          </span>
        </Link>
      </div>
    </div>
  )
}
