import { useSyncExternalStore } from 'react'
import { Link, useParams } from 'react-router'
import { ErrorNote, TextField } from '../../components/form.tsx'
import { formatDuration } from '../../lib/songs.ts'
import type { Track } from '../../lib/tracks.ts'
import { card, quietButton, SaveNote, StepLinks } from '../parts.tsx'
import { CreditsEditor } from './Credits.tsx'
import { useSongFields } from './useSongFields.ts'
import { useWizard } from './wizard.ts'

// The page of one song of a release: its title, its featured artists and its
// credits. Later steps add the rest here (lyrics, other mixes, the look).

const backLink = (
  <Link to="../tracks" className="self-start text-sm text-neutral-400 underline underline-offset-4">
    ← Tracks
  </Link>
)

export default function SongEditor() {
  const { songId = '' } = useParams()
  const { work } = useWizard()
  const list = useSyncExternalStore(work.tracks.subscribe, work.tracks.state)

  if (list.status !== 'ready') {
    return (
      <div className="flex flex-col gap-4">
        {backLink}
        {list.status === 'loading' ? (
          <p className="text-neutral-400">Loading…</p>
        ) : (
          <>
            <ErrorNote>{list.message}</ErrorNote>
            <button type="button" onClick={() => void work.tracks.load()} className={`${quietButton} self-start`}>
              Try again
            </button>
          </>
        )}
      </div>
    )
  }

  const index = list.tracks.findIndex((track) => track.songId === songId)
  if (index < 0) {
    return (
      <div className="flex flex-col gap-4">
        {backLink}
        <h2 className="text-lg font-semibold">No such track</h2>
        <p className="text-neutral-400">It may have been removed from this release.</p>
      </div>
    )
  }
  // A fresh copy for each song, so nothing typed for the last one lingers.
  return <Editor key={songId} track={list.tracks[index]} number={index + 1} count={list.tracks.length} />
}

function Editor({ track, number, count }: { track: Track; number: number; count: number }) {
  const fields = useSongFields(track)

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

      <CreditsEditor
        owner={{ songId: track.songId }}
        title="Song credits"
        hint="Who did what on this song: producer, writer, mixing and so on. Featured artists go in the box above, not here."
      />

      <StepLinks next={{ to: '../tracks', label: 'Back to the tracks' }} />
    </div>
  )
}
