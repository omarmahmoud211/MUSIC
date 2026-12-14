import { useMemo, useState } from 'react'
import { paletteOf, themeOf } from '../../lib/releases.ts'
import { createSaver, type SaveState } from '../../lib/saver.ts'
import { themeVariables } from '../../lib/theme.ts'
import { saveVisualizer, type Track } from '../../lib/tracks.ts'
import { loudestStart, styleFor, styleLabel, visualizerColors, VISUALIZER_STYLES, type VisualizerSetting } from '../../lib/visualizer.ts'
import { useAnalysisState } from '../../player/ui/useAnalysis.ts'
import { useReducedMotion } from '../../player/ui/useReducedMotion.ts'
import Visualizer from '../../player/ui/Visualizer.tsx'
import { card, Choice, SaveNote } from '../parts.tsx'
import { useFlushOnLeave } from '../useFlushOnLeave.ts'
import { useWizard } from './wizard.ts'

// On a song's page: the visualizer that moves behind it on the Now Playing
// screen. The preview is silent. It runs the loudest stretch of the song
// over and over, in the colors of the release, so the styles can be told apart.

// How long the stretch is that the preview repeats, in seconds.
const PREVIEW_SECONDS = 12

export default function SongLook({ track }: { track: Track }) {
  const { release, work } = useWizard()
  const [setting, setSetting] = useState<VisualizerSetting>(track.visualizer)
  const [saving, setSaving] = useState<SaveState>({ status: 'idle' })
  // undefined while the analysis file is on its way, null when the song has none.
  const found = useAnalysisState(track.versionId, track.analysisPath)
  const analysis = found ?? null
  const calm = useReducedMotion()
  const theme = useMemo(() => themeOf(release), [release])
  const colors = useMemo(() => visualizerColors(theme, paletteOf(release)), [theme, release])
  const start = useMemo(() => (analysis ? loudestStart(analysis, PREVIEW_SECONDS) : 0), [analysis])
  const { songId } = track
  const tracks = work.tracks

  const saver = useMemo(
    () =>
      createSaver<{ style?: VisualizerSetting }>(async (changes) => {
        if (!changes.style) return
        const saved = await saveVisualizer(songId, changes.style)
        tracks.patch(songId, { visualizer: saved })
      }, setSaving, 200),
    [songId, tracks],
  )
  useFlushOnLeave(saver)

  const style = analysis ? styleFor(setting, analysis) : null
  const span = analysis ? Math.max(Math.min(PREVIEW_SECONDS, analysis.duration - start), 1) : PREVIEW_SECONDS

  return (
    <section aria-labelledby="look-heading" data-song-look="" className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-4">
        <h2 id="look-heading" className="text-lg font-semibold">
          Visualizer
        </h2>
        <SaveNote state={saving} onRetry={() => void saver.flush()} />
      </div>

      <div className={`flex flex-col gap-4 ${card}`}>
        <p className="text-sm text-neutral-400">What moves behind this song on the Now Playing screen, in time with the music and in the colors of the release.</p>
        {track.loopVideoPath && (
          <p data-look-overruled="" className="rounded-xl bg-amber-500/10 p-3 text-sm text-amber-100">
            This song has a loop video, and the video plays in the visualizer's place. The choice here counts again when the video is removed.
          </p>
        )}

        <div style={themeVariables(theme)} data-look-preview="" className="relative h-44 overflow-hidden rounded-xl bg-page-deep sm:h-56">
          {analysis && style && !calm ? (
            <Visualizer
              key={style}
              analysis={analysis}
              style={style}
              colors={colors}
              time={() => start + ((performance.now() / 1000) % span)}
              running
              className="absolute inset-0 h-full w-full"
            />
          ) : (
            <p className="absolute inset-0 flex items-center justify-center px-6 text-center text-sm text-muted">
              {calm
                ? 'This device asks for less motion, so the preview stays off. Friends whose devices ask the same see no visualizer either.'
                : found === undefined
                  ? 'Loading the preview…'
                  : 'This song has no analysis file the app can read, so it plays with a plain time bar and no visualizer.'}
            </p>
          )}
        </div>
        <p className="text-sm text-neutral-400" data-look-note="">
          {analysis && style
            ? `A silent preview of the loudest part of the song.${setting === 'auto' ? ` For this song Auto picks ${styleLabel(style)}.` : ''}`
            : found === undefined
              ? 'The preview shows once the song is loaded.'
              : 'The choice below is kept, and counts once the song has an analysis file.'}
        </p>

        <div role="radiogroup" aria-labelledby="look-heading" className="grid gap-3 sm:grid-cols-2">
          {VISUALIZER_STYLES.map((entry) => (
            <Choice
              key={entry.value}
              name={`visualizer-${songId}`}
              value={entry.value}
              checked={setting === entry.value}
              onPick={() => {
                setSetting(entry.value)
                saver.change({ style: entry.value }, true)
              }}
              title={entry.label}
              hint={entry.says}
            />
          ))}
        </div>
      </div>
    </section>
  )
}
