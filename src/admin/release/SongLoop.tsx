import { useEffect, useRef, useState } from 'react'
import LoopClip from '../../components/LoopClip.tsx'
import { useMediaLinks } from '../../components/useMediaLinks.ts'
import { messageOf } from '../../lib/errors.ts'
import { loopFacts } from '../../lib/loopVideo.ts'
import { readLoopVideo } from '../../lib/loopVideoFile.ts'
import { removeLoopVideo, saveLoopVideo, type Track } from '../../lib/tracks.ts'
import { UploadStopped } from '../../lib/upload.ts'
import { useReducedMotion } from '../../player/ui/useReducedMotion.ts'
import { card, Confirm, dangerButton, quietButton } from '../parts.tsx'
import { useWizard } from './wizard.ts'

// On a song's page: its loop video, a short silent clip that plays over and
// over behind the song on the Now Playing screen, in the visualizer's place.
// The file is looked at here in the browser before anything is uploaded.

type Stage = { name: 'idle' } | { name: 'checking' } | { name: 'uploading'; done: number } | { name: 'asking' } | { name: 'removing' }

export default function SongLoop({ track }: { track: Track }) {
  const { work } = useWizard()
  const { songId } = track
  const path = track.loopVideoPath
  const tracks = work.tracks
  const [stage, setStage] = useState<Stage>({ name: 'idle' })
  const [problem, setProblem] = useState<string | null>(null)
  // What is known about the clip on show: how long and how big it is.
  const [facts, setFacts] = useState<{ path: string; text: string } | null>(null)
  const [seconds, setSeconds] = useState<{ path: string; value: number } | null>(null)
  const links = useMediaLinks([path])
  const calm = useReducedMotion()
  const upload = useRef<AbortController | null>(null)
  // An upload does not go on behind a page that was left.
  useEffect(() => () => upload.current?.abort(), [])

  const busy = stage.name === 'checking' || stage.name === 'uploading' || stage.name === 'removing'

  const pick = async (file: File | undefined) => {
    if (!file || busy) return
    setProblem(null)
    setStage({ name: 'checking' })
    const stopper = new AbortController()
    upload.current = stopper
    try {
      const read = await readLoopVideo(file)
      if (stopper.signal.aborted) return
      setStage({ name: 'uploading', done: 0 })
      const saved = await saveLoopVideo(songId, file, path, { signal: stopper.signal, onProgress: (done) => setStage({ name: 'uploading', done }) })
      tracks.patch(songId, { loopVideoPath: saved })
      setFacts({ path: saved, text: loopFacts(read.seconds, file.size) })
    } catch (error) {
      if (!(error instanceof UploadStopped) && !stopper.signal.aborted) setProblem(messageOf(error))
    } finally {
      if (upload.current === stopper) upload.current = null
      setStage({ name: 'idle' })
    }
  }

  const remove = async () => {
    if (!path) return
    setProblem(null)
    setStage({ name: 'removing' })
    try {
      await removeLoopVideo(songId, path)
      tracks.patch(songId, { loopVideoPath: null })
    } catch (error) {
      setProblem(messageOf(error))
    } finally {
      setStage({ name: 'idle' })
    }
  }

  const src = path ? links.get(path) : undefined
  const known = path && facts?.path === path ? facts.text : path && seconds?.path === path ? `${seconds.value.toFixed(1)} seconds` : null

  return (
    <section aria-labelledby="loop-heading" data-song-loop={path ? 'set' : 'none'} className="flex flex-col gap-4">
      <h2 id="loop-heading" className="text-lg font-semibold">
        Loop video
      </h2>

      <div className={`flex flex-col gap-4 ${card}`}>
        <p className="text-sm text-neutral-400">
          A short silent clip that plays over and over behind this song on the Now Playing screen, in place of the visualizer. It has to be an MP4 file, 10 seconds at most and 8 MB at
          most.
        </p>

        {path && (
          <div className="flex flex-col gap-2">
            <div data-loop-preview="" className="relative h-44 overflow-hidden rounded-xl bg-black sm:h-56">
              {src ? (
                <LoopClip
                  key={src}
                  src={src}
                  play={!calm}
                  controls={calm}
                  onLoadedMetadata={(event) => setSeconds({ path, value: event.currentTarget.duration })}
                  className="absolute inset-0 h-full w-full object-contain"
                />
              ) : (
                <p className="absolute inset-0 flex items-center justify-center text-sm text-neutral-400">Loading the video…</p>
              )}
            </div>
            <p className="text-sm text-neutral-400" data-loop-note="">
              {known ? `${known}. ` : ''}On a phone the clip fills the whole screen and is cut at the sides to fit, so keep what matters near the middle.
            </p>
          </div>
        )}

        {stage.name === 'checking' && (
          <p role="status" className="text-sm text-neutral-300">
            Checking the video…
          </p>
        )}
        {stage.name === 'uploading' && (
          <div role="status" className="flex flex-col gap-2">
            <p className="text-sm text-neutral-300">Uploading the video… {Math.round(stage.done * 100)}%</p>
            <div className="h-1.5 overflow-hidden rounded-full bg-neutral-800">
              <div className="h-full rounded-full bg-emerald-400 transition-[width] duration-300" style={{ width: `${Math.round(stage.done * 100)}%` }} />
            </div>
          </div>
        )}
        {problem && (
          <p role="alert" data-loop-problem="" className="rounded-xl bg-red-500/10 p-3 text-sm text-red-100">
            {problem}
          </p>
        )}

        {stage.name === 'asking' ? (
          <Confirm
            question="Remove the loop video from this song? The song goes back to its visualizer. The video file is deleted."
            yes="Remove the video"
            busy={false}
            onYes={() => void remove()}
            onNo={() => setStage({ name: 'idle' })}
          />
        ) : (
          <div className="flex flex-wrap gap-2">
            {stage.name === 'uploading' || stage.name === 'checking' ? (
              <button type="button" onClick={() => upload.current?.abort()} className={quietButton}>
                Stop
              </button>
            ) : (
              <label className={`${quietButton} cursor-pointer has-focus-visible:outline-2 has-focus-visible:outline-emerald-400 ${busy ? 'pointer-events-none opacity-50' : ''}`}>
                <input
                  type="file"
                  name="loop-video"
                  accept="video/mp4,.mp4,.m4v"
                  disabled={busy}
                  onChange={(event) => {
                    const file = event.target.files?.[0]
                    // Emptied, so that picking the same file again still counts as a change.
                    event.target.value = ''
                    void pick(file)
                  }}
                  className="sr-only"
                />
                {path ? 'Replace the video' : 'Choose a video'}
              </label>
            )}
            {path && (
              <button type="button" onClick={() => setStage({ name: 'asking' })} disabled={busy} className={dangerButton}>
                {stage.name === 'removing' ? 'Removing…' : 'Remove the video'}
              </button>
            )}
          </div>
        )}
      </div>
    </section>
  )
}
