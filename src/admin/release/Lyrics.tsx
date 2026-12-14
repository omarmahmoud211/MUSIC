import { useMemo, useState } from 'react'
import { ErrorNote } from '../../components/form.tsx'
import { lyricsSummary, timingProgress } from '../../lib/lyrics.ts'
import { paletteOf, themeOf } from '../../lib/releases.ts'
import type { Track } from '../../lib/tracks.ts'
import type { PlayerTrack } from '../../player/player.ts'
import { quietButton, SaveNote } from '../parts.tsx'
import LyricsTiming from './LyricsTiming.tsx'
import LyricsWords from './LyricsWords.tsx'
import TrackOfRoute, { BackLink } from './TrackOfRoute.tsx'
import { useLyricsEditor } from './useLyricsEditor.ts'
import { useWizard } from './wizard.ts'

// The lyrics of one song: its words, and the time each line starts.

export default function Lyrics() {
  return (
    <TrackOfRoute back={<BackLink to="../tracks">Tracks</BackLink>}>
      {({ track }) =>
        track.versionId && track.audioPath ? (
          // A fresh copy for each song, so nothing of the last one lingers.
          <Page key={track.versionId} track={track} versionId={track.versionId} audioPath={track.audioPath} />
        ) : (
          <div className="flex flex-col gap-4">
            <BackLink to={`../tracks/${track.songId}`}>The song</BackLink>
            <p className="text-neutral-400">This song has no sound yet, so it cannot have lyrics.</p>
          </div>
        )
      }
    </TrackOfRoute>
  )
}

type Tab = 'words' | 'timing'
const TABS: { id: Tab; label: string }[] = [
  { id: 'words', label: 'Words' },
  { id: 'timing', label: 'Timing' },
]

function Page({ track, versionId, audioPath }: { track: Track; versionId: string; audioPath: string }) {
  const { release } = useWizard()
  const editor = useLyricsEditor(versionId)
  const [tab, setTab] = useState<Tab>('words')
  const hasWords = timingProgress(editor.lines).lines > 0

  // The song as the player wants it.
  const playerTrack = useMemo<PlayerTrack>(
    () => ({
      songId: track.songId,
      versionId,
      title: track.title,
      features: track.features,
      durationMs: track.durationMs,
      audioPath,
      releaseId: release.id,
      releaseTitle: release.title,
      coverPath: release.cover_path,
      theme: themeOf(release),
      palette: paletteOf(release),
      analysisPath: track.analysisPath,
      loopVideo: track.loopVideoPath,
      visualizer: track.visualizer,
    }),
    [track, versionId, audioPath, release],
  )

  return (
    <div className="flex flex-col gap-5">
      <BackLink to={`../tracks/${track.songId}`}>The song</BackLink>
      <div className="flex items-center justify-between gap-4">
        <h2 className="min-w-0 text-lg font-semibold">
          Lyrics of <span dir="auto">{track.title || 'this song'}</span>
        </h2>
        <SaveNote state={editor.saving} onRetry={() => void editor.flush()} />
      </div>

      {editor.load.status === 'loading' && <p className="text-neutral-400">Loading…</p>}
      {editor.load.status === 'error' && (
        <>
          <ErrorNote>{editor.load.message}</ErrorNote>
          <button type="button" onClick={editor.reload} className={`${quietButton} self-start`}>
            Try again
          </button>
        </>
      )}
      {editor.load.status === 'ready' && (
        <>
          <p data-lyrics-summary="" className="text-sm text-neutral-400">
            {lyricsSummary(editor.lines)}
          </p>
          <div role="tablist" aria-label="Lyrics" className="flex gap-1 self-start rounded-full bg-neutral-900 p-1">
            {TABS.map(({ id, label }) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={tab === id}
                disabled={id === 'timing' && !hasWords}
                onClick={() => setTab(id)}
                className={`rounded-full px-5 py-2 text-sm font-medium disabled:opacity-40 ${tab === id ? 'bg-neutral-100 text-black' : 'text-neutral-300'}`}
              >
                {label}
              </button>
            ))}
          </div>
          {tab === 'timing' && hasWords ? <LyricsTiming editor={editor} track={playerTrack} /> : <LyricsWords editor={editor} title={track.title} />}
        </>
      )}
    </div>
  )
}
