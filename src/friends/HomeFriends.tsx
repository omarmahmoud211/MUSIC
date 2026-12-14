import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { useStore } from 'zustand'
import { useAuth } from '../auth/AuthContext.ts'
import Avatar from '../components/Avatar.tsx'
import { loadBadges } from '../lib/badges.ts'
import { loadFeed, loadSongTitles } from '../lib/feed.ts'
import { ago, feedLines, type FeedLine } from '../lib/feedInfo.ts'
import { loadPeople, type Person } from '../lib/shelf.ts'
import { ownDate } from '../lib/time.ts'
import { listening } from './listening.ts'

// The two friend parts of Home: the strip of who is listening right now, and
// the feed of what happened. Both keep quiet when there is nothing to say.

function usePeople(): Map<string, Person> {
  const [people, setPeople] = useState<Map<string, Person>>(new Map())
  useEffect(() => {
    let cancelled = false
    loadPeople().then(
      (all) => {
        if (!cancelled) setPeople(new Map(all.map((person) => [person.id, person])))
      },
      () => undefined,
    )
    return () => {
      cancelled = true
    }
  }, [])
  return people
}

export function ListeningStrip({ titleOf }: { titleOf: (releaseId: string) => string | null }) {
  const now = useStore(listening, (state) => state.now)
  const people = usePeople()
  const [songs, setSongs] = useState<Map<string, string>>(new Map())
  const wanted = now.map((one) => one.songId).sort().join(',')
  useEffect(() => {
    let cancelled = false
    void loadSongTitles(wanted ? wanted.split(',') : []).then((titles) => {
      if (!cancelled) setSongs(titles)
    })
    return () => {
      cancelled = true
    }
  }, [wanted])

  const shown = now.flatMap((one) => {
    const person = people.get(one.userId)
    return person ? [{ person, song: songs.get(one.songId) ?? null, release: titleOf(one.releaseId), releaseId: one.releaseId }] : []
  })
  if (shown.length === 0) return null

  return (
    <section aria-labelledby="listening-heading" data-listening={shown.length} className="flex flex-col gap-3">
      <h2 id="listening-heading" className="flex items-center gap-2 text-lg font-semibold">
        <span aria-hidden="true" className="live-dot" />
        Listening now
      </h2>
      <ul className="-mx-4 flex gap-3 overflow-x-auto px-4 pb-1">
        {shown.map(({ person, song, release, releaseId }) => {
          const inside = (
            <>
              <Avatar emoji={person.emoji} color={person.color} size="sm" />
              <span className="flex min-w-0 flex-col">
                <span className="truncate text-sm font-semibold" dir="auto">
                  {person.name}
                </span>
                <span className="truncate text-xs text-muted" dir="auto">
                  {song ? `${song}${release ? ` · ${release}` : ''}` : 'Something you do not have yet'}
                </span>
              </span>
            </>
          )
          const look = 'glass flex w-56 shrink-0 items-center gap-3 rounded-2xl px-3 py-2.5'
          return (
            <li key={person.id} data-listener={person.username}>
              {release ? (
                <Link to={`/release/${releaseId}`} className={`react ${look}`}>
                  {inside}
                </Link>
              ) : (
                <div className={look}>{inside}</div>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}

export function ActivityFeed({ titleOf }: { titleOf: (releaseId: string) => string | null }) {
  const { state } = useAuth()
  const me = state.status === 'signed-in' ? state.profile.id : null
  const people = usePeople()
  const [lines, setLines] = useState<FeedLine[] | null>(null)
  const [now] = useState(() => Date.now())

  useEffect(() => {
    if (people.size === 0) return
    let cancelled = false
    Promise.all([loadFeed(), loadBadges()]).then(
      ([rows, badges]) => {
        if (cancelled) return
        const byId = new Map(badges.map((badge) => [badge.id, badge]))
        setLines(feedLines(rows, { me, titleOf, nameOf: (id) => people.get(id)?.name ?? null, badgeOf: (id) => byId.get(id) ?? null }))
      },
      // Home is whole without the feed.
      () => undefined,
    )
    return () => {
      cancelled = true
    }
    // titleOf changes with every draw of Home; the releases it knows do not.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [people, me])

  if (!lines || lines.length === 0) return null
  return (
    <section aria-labelledby="feed-heading" data-feed={lines.length} className="flex flex-col gap-3">
      <h2 id="feed-heading" className="text-lg font-semibold">
        Lately
      </h2>
      <ul className="glass flex flex-col rounded-2xl px-4">
        {lines.map((line) => {
          const inside = (
            <>
              <span aria-hidden="true" className="w-7 shrink-0 text-center text-xl leading-none">
                {line.icon}
              </span>
              <span className="min-w-0 flex-1 text-sm" dir="auto">
                {line.text}
              </span>
              <span className="shrink-0 text-xs text-muted tabular-nums">{ago(line.at, now, ownDate)}</span>
            </>
          )
          return (
            <li key={line.id} data-feed-line="" className="border-b border-ink/10 last:border-b-0">
              {line.to ? (
                <Link to={line.to} className="react-soft flex items-center gap-3 py-3">
                  {inside}
                </Link>
              ) : (
                <div className="flex items-center gap-3 py-3">{inside}</div>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}
