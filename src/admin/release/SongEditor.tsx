import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { TextField } from '../../components/form.tsx'
import { lyricsSummary } from '../../lib/lyrics.ts'
import { lyricsOf } from '../../lib/lyricsStore.ts'
import { formatDuration } from '../../lib/songs.ts'
import type { Track } from '../../lib/tracks.ts'
import { card, SaveNote, StepLinks } from '../parts.tsx'
import { CreditsEditor } from './Credits.tsx'
import ExtrasEditor from './ExtrasEditor.tsx'
import SongDeluxe from './SongDeluxe.tsx'
import SongHidden from './SongHidden.tsx'
import SongLook from './SongLook.tsx'
import SongLoop from './SongLoop.tsx'
import SongMixes from './SongMixes.tsx'
import TrackOfRoute, { BackLink } from './TrackOfRoute.tsx'
import { useSongFields } from './useSongFields.ts'

// The page of one song of a release: its title, its featured artists, its
// lyrics, its mixes, its look (the visualizer and the loop video), its
// extras and its credits. A deluxe track also says when it comes out.

const backLink = <BackLink to="../tracks">Tracks</BackLink>

export default function SongEditor() {
  return (
    <TrackOfRoute back={backLink}>
      {/* A fresh copy for each song, so nothing typed for the last one lingers. */}
      {({ track, number, count }) => <Editor key={track.songId} track={track} number={number} count={count} />}
    </TrackOfRoute>
  )
}

// What the song's lyrics are like right now, in one sentence.
function useLyricsSummary(versionId: string | null): string | null {
  const [found, setFound] = useState<{ id: string; summary: string } | null>(null)
  useEffect(() => {
    if (!versionId) return
    let cancelled = false
    lyricsOf(versionId).then(
      (lines) => {
        if (!cancelled) setFound({ id: versionId, summary: lyricsSummary(lines) })
      },
      () => {
        // The link to the lyrics still works.
      },
    )
    return () => {
      cancelled = true
    }
  }, [versionId])
  return found && found.id === versionId ? found.summary : null
}

function Editor({ track, number, count }: { track: Track; number: number; count: number }) {
  const fields = useSongFields(track)
  const lyrics = useLyricsSummary(track.versionId)

  return (
    <div className="flex flex-col gap-8">
      <section aria-labelledby="song-heading" className="flex flex-col gap-4">
        {backLink}
        <div className="flex items-center justify-between gap-4">
          <h2 id="song-heading" className="text-lg font-semibold">
            Track {number} of {count}
          </h2>
          <SaveNote state={fields.saving} onRetry={() => void fields.flush()} />
        </div>

        <div className={`flex flex-col gap-5 ${card}`}>
          <TextField label="Title" placeholder="Song title" {...fields.titleBox} />
          <TextField
            label="Featured artists"
            placeholder="Optional"
            hint="Names separated by commas. They show in the title line of the song."
            {...fields.featuresBox}
          />
          <p className="text-sm text-neutral-400">Length: {formatDuration(track.durationMs)}</p>
        </div>
      </section>

      <section aria-labelledby="lyrics-heading" className="flex flex-col gap-3">
        <h2 id="lyrics-heading" className="text-lg font-semibold">
          Lyrics
        </h2>
        <div className={`flex flex-wrap items-center justify-between gap-3 ${card}`}>
          <p className="min-w-0 flex-1 text-sm text-neutral-400">{lyrics ?? 'The words of the song, and the tool that times them to the music.'}</p>
          <Link to="lyrics" className="shrink-0 rounded-full bg-neutral-800 px-4 py-2 text-sm font-medium text-neutral-100">
            Edit the lyrics
          </Link>
        </div>
      </section>

      {track.edition === 'deluxe' && <SongDeluxe track={track} />}

      <SongHidden track={track} />

      <SongMixes track={track} />

      <SongLook track={track} />

      <SongLoop track={track} />

      <ExtrasEditor
        songId={track.songId}
        title="Behind the song and extras"
        hint="What belongs to this song besides the music: the story behind it, a voice memo, photos, a demo, another loop video. Each has a rule that says when it opens for a friend."
      />

      <CreditsEditor
        owner={{ songId: track.songId }}
        title="Song credits"
        hint="Who did what on this song: producer, writer, mixing and so on. Featured artists go in the box above, not here."
      />

      <StepLinks next={{ to: '../tracks', label: 'Back to the tracks' }} />
    </div>
  )
}
