import { useEffect, useState, useSyncExternalStore } from 'react'
import { Link } from 'react-router'
import { countSongExtras } from '../../lib/extras.ts'
import { plural } from '../../lib/words.ts'
import { card, StepLinks } from '../parts.tsx'
import ExtrasEditor from './ExtrasEditor.tsx'
import { useWizard } from './wizard.ts'

// The Extras step: what comes with the release besides its tracks. The
// extras of the release itself are edited here; those of a song are on that
// song's page, and this step lists the songs with how many each has.

export default function Extras() {
  const { work } = useWizard()
  const list = useSyncExternalStore(work.tracks.subscribe, work.tracks.state)
  const ids = list.tracks.map((track) => track.songId).join(',')
  const [counts, setCounts] = useState<Map<string, number> | null>(null)

  useEffect(() => {
    if (!ids) return
    let cancelled = false
    countSongExtras(ids.split(',')).then(
      (found) => {
        if (!cancelled) setCounts(found)
      },
      () => {
        // The links to the songs still work without the counts.
      },
    )
    return () => {
      cancelled = true
    }
  }, [ids])

  return (
    <div className="flex flex-col gap-8">
      <section aria-labelledby="extras-heading" className="flex flex-col gap-2">
        <h2 id="extras-heading" className="text-lg font-semibold">
          Extras
        </h2>
        <p className="text-sm text-neutral-400">
          Things that come with the music: a note, a demo, a voice memo, photos. Each one has a rule that says when it opens for a friend, such as after three listens, on a
          date, or when all friends together reach a goal. The tracks themselves are never locked. Everything here is optional.
        </p>
      </section>

      <ExtrasEditor title="Extras of the release" hint="These belong to the release as a whole." />

      <section aria-labelledby="song-extras-heading" data-song-extras="" className="flex flex-col gap-3">
        <h2 id="song-extras-heading" className="text-lg font-semibold">
          Extras of a song
        </h2>
        <p className="text-sm text-neutral-400">
          What belongs to one song (the story behind it, its demo, another loop video) is added on that song&rsquo;s own page.
        </p>
        {list.tracks.length === 0 ? (
          <p className={`text-sm text-neutral-400 ${card}`}>This release has no songs yet. Add them on the Tracks step first.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {list.tracks.map((track, index) => {
              const count = counts?.get(track.songId) ?? 0
              return (
                <li key={track.songId}>
                  <Link to={`../tracks/${track.songId}`} className={`flex items-center gap-3 ${card}`}>
                    <span className="w-6 shrink-0 text-right text-sm text-neutral-500 tabular-nums">{index + 1}</span>
                    <span className="min-w-0 flex-1 truncate font-medium" dir="auto">
                      {track.title.trim() || 'Untitled song'}
                    </span>
                    <span className="shrink-0 text-sm text-neutral-400">{counts === null ? '' : count === 0 ? 'No extras' : plural(count, 'extra', 'extras')}</span>
                  </Link>
                </li>
              )
            })}
          </ul>
        )}
      </section>

      <StepLinks back={{ to: '../look', label: 'Back' }} next={{ to: '../audience', label: 'Next: Audience' }} />
    </div>
  )
}
