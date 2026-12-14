import { useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { useAuth } from '../auth/AuthContext.ts'
import { isExpired, isUsed, loadFriends } from '../lib/friends.ts'
import { loadReleases } from '../lib/releases.ts'
import { releaseState } from '../lib/schedule.ts'
import { loadListenStats } from '../lib/stats.ts'
import { totalsOf, type Totals } from '../lib/statsInfo.ts'
import { cairoDateTime, timeLeft } from '../lib/time.ts'
import { plural } from '../lib/words.ts'
import Upkeep from './Upkeep.tsx'

// The admin's first screen. Each later step adds its own card here (latest
// release, next drop, storage used, unread notes). A card shows up only when
// there is something to put in it.

interface FriendCounts {
  friends: number
  waitingLinks: number
}

interface ReleaseCounts {
  all: number
  drafts: number
  // The scheduled release that drops first, if any.
  next: { id: string; title: string; at: string } | null
  // The release that came out last, if any.
  latest: { id: string; title: string } | null
}

export default function Dashboard() {
  const { state } = useAuth()
  const [friends, setFriends] = useState<FriendCounts | null>(null)
  const [releases, setReleases] = useState<ReleaseCounts | null>(null)
  // How friends have listened to the latest release, once known.
  const [listens, setListens] = useState<Totals | null>(null)

  useEffect(() => {
    let cancelled = false
    // When a card cannot load, it keeps its plain wording. Its own screen explains what is wrong.
    loadReleases().then(
      (list) => {
        if (cancelled) return
        const now = Date.now()
        const waiting = list
          .filter((release) => releaseState(release, now) === 'scheduled' && release.release_at)
          .sort((a, b) => new Date(a.release_at ?? 0).getTime() - new Date(b.release_at ?? 0).getTime())
        const first = waiting.at(0)
        const cameOut = (release: (typeof list)[number]) => new Date(release.release_at ?? release.created_at).getTime()
        const latest = list.filter((release) => releaseState(release, now) === 'live').sort((a, b) => cameOut(b) - cameOut(a)).at(0)
        setReleases({
          all: list.length,
          drafts: list.filter((release) => release.status === 'draft').length,
          next: first ? { id: first.id, title: first.title.trim(), at: first.release_at ?? '' } : null,
          latest: latest ? { id: latest.id, title: latest.title.trim() } : null,
        })
        if (!latest) return
        loadListenStats(latest.id).then(
          (rows) => {
            if (!cancelled) setListens(totalsOf(rows))
          },
          () => {},
        )
      },
      () => {},
    )
    loadFriends().then(
      ({ members, links }) => {
        if (cancelled) return
        setFriends({
          friends: members.filter((member) => member.role !== 'admin').length,
          waitingLinks: links.filter((link) => !isUsed(link) && !isExpired(link)).length,
        })
      },
      () => {},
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
        <Card to="/admin/releases" label="Releases" count={releases?.all}>
          {!releases
            ? 'Your singles, EPs and albums'
            : releases.all === 0
              ? 'Nothing yet. Start your first one'
              : releases.drafts === 0
                ? 'No drafts'
                : `${plural(releases.drafts, 'draft', 'drafts')} not published yet`}
        </Card>
        <Card to="/admin/friends" label="Friends" count={friends?.friends}>
          {!friends
            ? 'Invite links and who joined'
            : friends.waitingLinks === 0
              ? 'No invite links waiting'
              : `${plural(friends.waitingLinks, 'link', 'links')} waiting to be used`}
        </Card>
      </div>

      {releases?.latest && (
        <Link
          to={`/admin/stats/${releases.latest.id}`}
          data-latest-release=""
          className="flex flex-col gap-1 rounded-2xl border border-neutral-800 bg-neutral-900/50 p-4 hover:border-neutral-600"
        >
          <span className="text-sm text-neutral-400">Latest release</span>
          <span className="text-xl font-bold break-words" dir="auto">
            {releases.latest.title || 'Untitled release'}
          </span>
          <span className="text-sm text-neutral-300">
            {!listens
              ? 'See how your friends listen to it'
              : listens.starts === 0
                ? 'Nobody has listened yet'
                : `${plural(listens.plays, 'play', 'plays')}, ${plural(listens.fulls, 'full listen', 'full listens')}, ${plural(listens.listeners, 'listener', 'listeners')}`}
          </span>
        </Link>
      )}

      {releases?.next && (
        <Link
          to={`/admin/releases/${releases.next.id}/publish`}
          data-next-drop=""
          className="flex flex-col gap-1 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 hover:border-amber-400/60"
        >
          <span className="text-sm text-amber-200">Next drop</span>
          <span className="text-xl font-bold break-words" dir="auto">
            {releases.next.title || 'Untitled release'}
          </span>
          <span className="text-sm text-neutral-300">
            {cairoDateTime(releases.next.at)} (Cairo time), in {timeLeft(releases.next.at) ?? 'a moment'}
          </span>
        </Link>
      )}

      <Upkeep />
    </div>
  )
}

function Card({ to, label, count, children }: { to: string; label: string; count: number | undefined; children: ReactNode }) {
  return (
    <Link to={to} className="flex flex-col gap-1 rounded-2xl border border-neutral-800 bg-neutral-900/50 p-4 hover:border-neutral-600">
      <span className="text-sm text-neutral-400">{label}</span>
      <span className="text-3xl font-bold">{count ?? '–'}</span>
      <span className="text-sm text-neutral-400">{children}</span>
    </Link>
  )
}
