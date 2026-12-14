import { Link, useParams } from 'react-router'
import type { Dropoff } from '../../lib/dropoff.ts'
import type { Member } from '../../lib/friends.ts'
import { loadRelease, type Release } from '../../lib/releases.ts'
import { loadDropoff, loadGetters, loadListenStats } from '../../lib/stats.ts'
import { listenedFor, peopleOf, rateText, totalsOf, type ListenRow } from '../../lib/statsInfo.ts'
import { loadTracks, type Track } from '../../lib/trackRead.ts'
import { plural } from '../../lib/words.ts'
import { card } from '../parts.tsx'
import { useNow } from '../useNow.ts'
import DropoffMap from './DropoffMap.tsx'
import { BackLink, BarLegend, Person, PlaysBar, Tile, Tiles, Waiting } from './parts.tsx'
import { ago, useLoaded } from './tools.ts'

// The numbers of one song on one release: its totals, its drop-off map, and
// what each friend did with it.

interface Loaded {
  release: Release
  track: Track
  // Its place on the release, from 1.
  number: number
  of: number
  rows: ListenRow[]
  dropoff: Dropoff
  getters: Member[]
}

async function load(releaseId: string, songId: string): Promise<Loaded | null> {
  const release = await loadRelease(releaseId)
  if (!release) return null
  const [tracks, rows, getters, dropoff] = await Promise.all([loadTracks(releaseId), loadListenStats(releaseId), loadGetters(release), loadDropoff(releaseId, songId)])
  const at = tracks.findIndex((track) => track.songId === songId)
  if (at < 0) return null
  return { release, track: tracks[at], number: at + 1, of: tracks.length, rows: rows.filter((row) => row.songId === songId), dropoff, getters }
}

export default function SongStats() {
  const { releaseId = '', songId = '' } = useParams()
  const loaded = useLoaded(() => load(releaseId, songId), `${releaseId}/${songId}`)
  const now = useNow()
  if (loaded.status !== 'ready') return <Waiting title="Stats" loaded={loaded} />
  if (!loaded.value) {
    return (
      <div className="flex flex-col items-start gap-4">
        <h1 className="text-2xl font-bold">No such song</h1>
        <Link to="/admin/stats" className="text-sm text-neutral-400 underline underline-offset-4">
          Go to Stats
        </Link>
      </div>
    )
  }

  const { release, track, number, of, rows, dropoff, getters } = loaded.value
  const title = track.title.trim()
  const releaseTitle = release.title.trim() || 'Untitled release'
  const totals = totalsOf(rows)
  const members = new Map(getters.map((member) => [member.id, member]))
  const people = peopleOf(rows, getters.map((member) => member.id)).filter((line) => members.has(line.userId))
  const longest = Math.max(0, ...people.map((line) => line.plays))

  return (
    <div className="flex flex-col gap-6">
      <BackLink to={`/admin/stats/${release.id}`}>
        <span dir="auto">{releaseTitle}</span>
      </BackLink>

      <div>
        <h1 className={`text-2xl font-bold break-words ${title ? '' : 'text-neutral-500'}`} dir="auto">
          {title || 'Untitled song'}
        </h1>
        <p className="text-neutral-400">
          Track {number} of {of}
          {track.features.length > 0 && (
            <>
              , with <span dir="auto">{track.features.join(', ')}</span>
            </>
          )}
        </p>
      </div>

      <Tiles>
        <Tile label="Plays" value={totals.plays} />
        <Tile label="Full listens" value={totals.fulls} />
        <Tile label="Finish rate" value={rateText(totals)} note={totals.starts === 0 ? undefined : `of ${plural(totals.starts, 'start', 'starts')}`} />
        <Tile label="Skips" value={totals.skips} note={totals.starts === 0 ? undefined : 'moved on to another song'} />
      </Tiles>

      {totals.starts > 0 && (
        <p className="text-sm text-neutral-400" data-song-summary="">
          {plural(totals.listeners, 'friend has', 'friends have')} played it, for {listenedFor(totals.heardMs)} of listening in all.
          {totals.lastAt && ` Last listen ${ago(totals.lastAt, now)}.`}
        </p>
      )}

      <DropoffMap map={dropoff} durationMs={track.durationMs} />

      <section aria-labelledby="stats-friends" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h2 id="stats-friends" className="text-lg font-semibold">
            Friends
          </h2>
          <BarLegend />
        </div>
        {people.length === 0 ? (
          <p className="text-sm text-neutral-400">No friend gets this release yet.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {people.map((line) => {
              const member = members.get(line.userId)
              if (!member) return null
              return (
                <li key={line.userId} data-friend-stats={member.username} className={`flex flex-col gap-2 ${card}`}>
                  <div className="flex items-center justify-between gap-3">
                    <Person member={member} />
                    <p className="shrink-0 text-right text-sm text-neutral-200 tabular-nums">{plural(line.plays, 'play', 'plays')}</p>
                  </div>
                  <PlaysBar plays={line.plays} fulls={line.fulls} longest={longest} />
                  <p className="text-sm text-neutral-400">
                    {line.starts === 0 || !line.lastAt
                      ? 'Has not listened yet'
                      : `${plural(line.fulls, 'full listen', 'full listens')}, ${listenedFor(line.heardMs)} of listening, last listened ${ago(line.lastAt, now)}`}
                  </p>
                </li>
              )
            })}
          </ul>
        )}
      </section>
    </div>
  )
}
