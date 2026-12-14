import { Link } from 'react-router'
import { mediaLinks } from '../../lib/media.ts'
import { loadReleases, typeLabel, type ReleaseSummary } from '../../lib/releases.ts'
import { releaseState } from '../../lib/schedule.ts'
import { loadListenStats } from '../../lib/stats.ts'
import { listenedFor, pilesBy, rateText, totalsOf, type ListenRow } from '../../lib/statsInfo.ts'
import { plural } from '../../lib/words.ts'
import { card } from '../parts.tsx'
import { useNow } from '../useNow.ts'
import { Tile, Tiles, Waiting } from './parts.tsx'
import { ago, useLoaded } from './tools.ts'

// The Stats screen: how every release is doing, added up, and one row per
// release that leads to its own numbers. Only friends' listens are counted.

interface Loaded {
  releases: ReleaseSummary[]
  rows: ListenRow[]
  // Addresses of the covers, by their place in storage.
  covers: Map<string, string>
}

async function load(): Promise<Loaded> {
  const [releases, rows] = await Promise.all([loadReleases(), loadListenStats()])
  const paths = releases.flatMap((release) => (release.cover_path ? [release.cover_path] : []))
  // The list works without pictures.
  const covers = paths.length === 0 ? new Map<string, string>() : await mediaLinks(paths).catch(() => new Map<string, string>())
  return { releases, rows, covers }
}

export default function Stats() {
  const loaded = useLoaded(load, 'all')
  const now = useNow()
  if (loaded.status !== 'ready') return <Waiting title="Stats" loaded={loaded} />

  const { releases, rows, covers } = loaded.value
  const piles = pilesBy(rows, 'releaseId')
  // A release is listed once it is out, and for as long as it has listens.
  const listed = releases.filter((release) => releaseState(release, now) === 'live' || piles.has(release.id))
  const all = totalsOf(rows.filter((row) => listed.some((release) => release.id === row.releaseId)))

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold">Stats</h1>
        <p className="text-neutral-400">How your friends listen. Your own listens are left out.</p>
      </div>

      {listed.length === 0 ? (
        <p className="text-sm text-neutral-400">Nothing is out yet. Once a release is out and a friend presses play, the numbers show up here.</p>
      ) : (
        <>
          <Tiles>
            <Tile label="Plays" value={all.plays} />
            <Tile label="Full listens" value={all.fulls} />
            <Tile label="Finish rate" value={rateText(all)} note={all.starts === 0 ? undefined : `of ${plural(all.starts, 'start', 'starts')}`} />
            <Tile label="Time listened" value={listenedFor(all.heardMs)} />
          </Tiles>

          <section aria-labelledby="stats-releases" className="flex flex-col gap-3">
            <h2 id="stats-releases" className="text-lg font-semibold">
              Releases
            </h2>
            <ul className="flex flex-col gap-3">
              {listed.map((release) => {
                const totals = totalsOf(piles.get(release.id) ?? [])
                const cover = release.cover_path ? covers.get(release.cover_path) : undefined
                const title = release.title.trim()
                return (
                  <li key={release.id}>
                    <Link to={`/admin/stats/${release.id}`} data-release-stats="" className={`flex items-center gap-3 hover:border-neutral-600 ${card}`}>
                      <span className="h-16 w-16 shrink-0 overflow-hidden rounded-lg border border-neutral-800 bg-neutral-950">
                        {cover && <img src={cover} alt="" className="h-full w-full object-cover" />}
                      </span>
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className={`truncate font-semibold ${title ? '' : 'text-neutral-500'}`} dir="auto">
                          {title || 'Untitled release'}
                        </span>
                        <span className="text-sm text-neutral-300">
                          {totals.starts === 0 ? 'Nobody has listened yet' : `${plural(totals.plays, 'play', 'plays')}, ${plural(totals.fulls, 'full listen', 'full listens')}`}
                        </span>
                        <span className="text-sm text-neutral-400">
                          {typeLabel(release.type)}
                          {totals.lastAt && `, ${plural(totals.listeners, 'listener', 'listeners')}, last listen ${ago(totals.lastAt, now)}`}
                        </span>
                      </span>
                      <span className="shrink-0 text-right">
                        <span className="block text-xl font-bold">{rateText(totals)}</span>
                        <span className="block text-xs text-neutral-400">finished</span>
                      </span>
                    </Link>
                  </li>
                )
              })}
            </ul>
          </section>

          <p className="text-sm text-neutral-500">
            A play and a full listen are what the Rules screen says they are. The finish rate is how often a song that was started got heard in full.
          </p>
        </>
      )}
    </div>
  )
}
