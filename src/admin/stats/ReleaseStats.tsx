import { Link, useParams } from 'react-router'
import type { Member } from '../../lib/friends.ts'
import { mediaLinks } from '../../lib/media.ts'
import { loadRelease, typeLabel, type Release } from '../../lib/releases.ts'
import { releaseState } from '../../lib/schedule.ts'
import { loadCompletions, loadGetters, loadListenStats, type Completion } from '../../lib/stats.ts'
import { finishRate, peopleOf, pilesBy, rateText, totalsOf, type ListenRow } from '../../lib/statsInfo.ts'
import { cairoDate } from '../../lib/time.ts'
import { loadTracks, type Track } from '../../lib/trackRead.ts'
import { plural } from '../../lib/words.ts'
import { card, Chip } from '../parts.tsx'
import { useNow } from '../useNow.ts'
import { BackLink, BarLegend, Meter, Person, PlaysBar, Tile, Tiles, Waiting } from './parts.tsx'
import { ago, useLoaded } from './tools.ts'

// The numbers of one release: its totals, one row per track (which leads to
// the song's own screen), and what each friend who gets it has heard.

interface Loaded {
  release: Release
  cover: string | undefined
  tracks: Track[]
  rows: ListenRow[]
  // The friends this release is for.
  getters: Member[]
  // The friends who have heard it through, first finisher first.
  completions: Completion[]
}

async function load(id: string): Promise<Loaded | null> {
  const release = await loadRelease(id)
  if (!release) return null
  const [tracks, rows, getters, completions, covers] = await Promise.all([
    loadTracks(id),
    loadListenStats(id),
    loadGetters(release),
    loadCompletions(id),
    // The screen works without the picture.
    release.cover_path ? mediaLinks([release.cover_path]).catch(() => new Map<string, string>()) : new Map<string, string>(),
  ])
  return { release, cover: release.cover_path ? covers.get(release.cover_path) : undefined, tracks, rows, getters, completions }
}

export default function ReleaseStats() {
  const { releaseId = '' } = useParams()
  const loaded = useLoaded(() => load(releaseId), releaseId)
  const now = useNow()
  if (loaded.status !== 'ready') return <Waiting title="Stats" loaded={loaded} />
  if (!loaded.value) {
    return (
      <div className="flex flex-col items-start gap-4">
        <h1 className="text-2xl font-bold">No such release</h1>
        <Link to="/admin/stats" className="text-sm text-neutral-400 underline underline-offset-4">
          Go to Stats
        </Link>
      </div>
    )
  }

  const { release, cover, tracks, rows, getters, completions } = loaded.value
  const title = release.title.trim()
  const state = releaseState(release, now)
  const totals = totalsOf(rows)
  const bySong = pilesBy(rows, 'songId')
  const perTrack = tracks.map((track) => ({ track, totals: totalsOf(bySong.get(track.songId) ?? []) }))
  const longest = Math.max(0, ...perTrack.map((one) => one.totals.plays))
  const members = new Map(getters.map((member) => [member.id, member]))
  const people = peopleOf(rows, getters.map((member) => member.id)).filter((line) => members.has(line.userId))
  const finished = new Map(completions.map((completion) => [completion.userId, completion]))
  const finishers = people.filter((line) => finished.has(line.userId)).length

  return (
    <div className="flex flex-col gap-6">
      <BackLink to="/admin/stats">All stats</BackLink>

      <div className="flex items-center gap-4">
        <span className="h-20 w-20 shrink-0 overflow-hidden rounded-xl border border-neutral-800 bg-neutral-950">
          {cover && <img src={cover} alt="" className="h-full w-full object-cover" />}
        </span>
        <div className="min-w-0">
          <h1 className={`text-2xl font-bold break-words ${title ? '' : 'text-neutral-500'}`} dir="auto">
            {title || 'Untitled release'}
          </h1>
          <p className="text-neutral-400">
            {typeLabel(release.type)},{' '}
            {state === 'live' ? (release.release_at ? `out since ${cairoDate(release.release_at)}` : 'out now') : state === 'scheduled' ? 'not out yet' : 'taken back to a draft'}
          </p>
        </div>
      </div>

      <Tiles>
        <Tile label="Plays" value={totals.plays} />
        <Tile label="Full listens" value={totals.fulls} />
        <Tile label="Finish rate" value={rateText(totals)} note={totals.starts === 0 ? undefined : `of ${plural(totals.starts, 'start', 'starts')}`} />
        <Tile label="Listeners" value={`${totals.listeners} of ${people.length}`} note={people.length === 0 ? 'No friends get this yet' : undefined} />
      </Tiles>

      <section aria-labelledby="stats-tracks" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h2 id="stats-tracks" className="text-lg font-semibold">
            Tracks
          </h2>
          <BarLegend />
        </div>
        {tracks.length === 0 ? (
          <p className="text-sm text-neutral-400">This release has no tracks.</p>
        ) : (
          <ol className="flex flex-col gap-2">
            {perTrack.map(({ track, totals: song }, index) => (
              <li key={track.songId}>
                <Link to={`/admin/stats/${release.id}/${track.songId}`} data-track-stats="" className={`flex flex-col gap-2 hover:border-neutral-600 ${card}`}>
                  <span className="flex items-baseline gap-3">
                    <span className="w-5 shrink-0 text-right text-sm text-neutral-500 tabular-nums">{index + 1}</span>
                    <span className="min-w-0 flex-1 truncate font-medium" dir="auto">
                      {track.title.trim() || 'Untitled song'}
                    </span>
                    <span className="shrink-0 text-sm text-neutral-200 tabular-nums">{plural(song.plays, 'play', 'plays')}</span>
                  </span>
                  <span className="block pl-8">
                    <PlaysBar plays={song.plays} fulls={song.fulls} longest={longest} />
                  </span>
                  <span className="pl-8 text-sm text-neutral-400">
                    {song.starts === 0
                      ? 'Nobody has started it yet'
                      : `${plural(song.fulls, 'full listen', 'full listens')}, finished ${finishRate(song) ?? 0}% of ${plural(song.starts, 'start', 'starts')}`}
                  </span>
                </Link>
              </li>
            ))}
          </ol>
        )}
      </section>

      <section aria-labelledby="stats-friends" className="flex flex-col gap-3">
        <h2 id="stats-friends" className="text-lg font-semibold">
          Friends
        </h2>
        {people.length > 0 && (
          <p className="text-sm text-neutral-400" data-completions="">
            {finishers === 0
              ? 'Nobody has heard the whole release yet.'
              : finishers === people.length
                ? people.length === 1
                  ? 'The one friend who gets it has heard the whole release.'
                  : `All ${people.length} friends have heard the whole release.`
                : `${finishers} of ${plural(people.length, 'friend', 'friends')} ${finishers === 1 ? 'has' : 'have'} heard the whole release.`}
          </p>
        )}
        {people.length === 0 ? (
          <p className="text-sm text-neutral-400">No friend gets this release yet.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {people.map((line) => {
              const member = members.get(line.userId)
              if (!member) return null
              const done = finished.get(line.userId)
              return (
                <li key={line.userId} data-friend-stats={member.username} className={`flex flex-col gap-2 ${card}`}>
                  <div className="flex items-center justify-between gap-3">
                    <Person member={member} />
                    <p className="flex shrink-0 flex-col items-end gap-1 text-right text-sm text-neutral-200 tabular-nums">
                      {line.songsFull} of {plural(tracks.length, 'track', 'tracks')}
                      {done && <Chip tone="green">Listener #{done.listenerNumber}</Chip>}
                    </p>
                  </div>
                  <Meter value={line.songsFull} whole={tracks.length} label={`Heard ${line.songsFull} of ${plural(tracks.length, 'track', 'tracks')} in full`} />
                  <p className="text-sm text-neutral-400">
                    {line.starts === 0 || !line.lastAt
                      ? 'Has not listened yet'
                      : `${plural(line.plays, 'play', 'plays')}, ${plural(line.fulls, 'full listen', 'full listens')}, last listened ${ago(line.lastAt, now)}`}
                  </p>
                  {done && (
                    <p className="text-sm text-neutral-400" data-finished="">
                      Heard the whole release {ago(done.completedAt, now)}
                      {done.inOrder ? ', in order.' : '.'}
                    </p>
                  )}
                </li>
              )
            })}
          </ul>
        )}
        {people.length > 0 && <p className="text-sm text-neutral-500">The bar is how many of the tracks each friend has heard in full.</p>}
      </section>
    </div>
  )
}
