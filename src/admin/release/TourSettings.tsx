import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { useMediaLinks } from '../../components/useMediaLinks.ts'
import { messageOf } from '../../lib/errors.ts'
import { loopFacts } from '../../lib/loopVideo.ts'
import { readVideo, soundSeconds } from '../../lib/loopVideoFile.ts'
import { createSaver, type SaveState } from '../../lib/saver.ts'
import { removeIntroVideo, removeNoteAudio, saveIntroVideo, saveNote, saveNoteAudio } from '../../lib/tourAdmin.ts'
import { introFileProblem, introLengthProblem, NOTE_MAX, noteAudioKind, noteAudioLengthProblem, noteAudioProblem, soundFacts } from '../../lib/tourInfo.ts'
import { UploadStopped } from '../../lib/upload.ts'
import { card, Confirm, dangerButton, quietButton, SaveNote } from '../parts.tsx'
import { useFlushOnLeave } from '../useFlushOnLeave.ts'
import { useWizard } from './wizard.ts'

// On the Look step: what the release's tour carries besides the cover and the
// tracks. A note in words, the same as a voice note, and an intro video that
// plays in the place of the cover reveal. All three are optional. Files are
// looked at here in the browser before anything is uploaded.

export default function TourSettings() {
  const { release, update } = useWizard()
  const single = release.type === 'single'

  return (
    <section aria-labelledby="tour-heading" data-tour-settings="" className="flex flex-col gap-4">
      <h2 id="tour-heading" className="text-lg font-semibold">
        Release tour
      </h2>
      <p className="text-sm text-neutral-400">
        The first time a friend opens this release, a short tour plays: the cover is revealed with the title
        {single
          ? '. A single has that one card only, so a note or a voice note is not shown on it; an intro video is.'
          : ', your note is shown, the tracks come in one by one, and the last card says Start listening.'}{' '}
        Everything here is optional. See it from <Link to="../preview" className="underline underline-offset-4">Preview</Link>.
      </p>

      <Note />

      <FileCard
        name="voice-note"
        title="Voice note"
        says="A recording of you saying it, played on the same card as the note. An MP3 or M4A file (what a phone voice recorder saves), 3 minutes at most and 10 MB at most."
        accept="audio/mpeg,audio/mp4,audio/x-m4a,.mp3,.m4a"
        path={release.note_audio_path}
        words={{ choose: 'Choose a recording', replace: 'Replace the recording', remove: 'Remove the voice note', what: 'the recording' }}
        question="Remove the voice note from this release? The recording is deleted."
        look={async (file) => {
          const problem = noteAudioProblem(file)
          if (problem) throw new Error(problem)
          const seconds = await soundSeconds(file)
          const tooLong = noteAudioLengthProblem(seconds)
          if (tooLong) throw new Error(tooLong)
          return soundFacts(seconds, file.size)
        }}
        save={async (file, previous, options) => {
          const saved = await saveNoteAudio(release.id, file, noteAudioKind(file) ?? 'mp3', previous, options)
          update({ note_audio_path: saved })
        }}
        remove={async (path) => {
          await removeNoteAudio(release.id, path)
          update({ note_audio_path: null })
        }}
        show={(src) => <audio src={src} controls preload="metadata" className="w-full" />}
      />

      <FileCard
        name="intro-video"
        title="Intro video"
        says="A video that opens the tour in the place of the cover reveal, with its sound. An MP4 file, 30 seconds at most and 20 MB at most. On a phone it fills the screen and is cut at the sides to fit, so film it upright or keep what matters near the middle."
        accept="video/mp4,.mp4,.m4v"
        path={release.intro_video_path}
        words={{ choose: 'Choose a video', replace: 'Replace the video', remove: 'Remove the video', what: 'the video' }}
        question="Remove the intro video from this release? The tour opens with the cover again. The video file is deleted."
        look={async (file) => {
          const facts = await readVideo(file, { fileProblem: introFileProblem, lengthProblem: introLengthProblem })
          return loopFacts(facts.seconds, file.size)
        }}
        save={async (file, previous, options) => {
          const saved = await saveIntroVideo(release.id, file, previous, options)
          update({ intro_video_path: saved })
        }}
        remove={async (path) => {
          await removeIntroVideo(release.id, path)
          update({ intro_video_path: null })
        }}
        show={(src) => <video src={src} controls playsInline preload="metadata" className="max-h-64 w-full rounded-xl bg-black" />}
      />
    </section>
  )
}

function Note() {
  const { release, update } = useWizard()
  const id = useId()
  const [text, setText] = useState(release.note_text ?? '')
  const [saving, setSaving] = useState<SaveState>({ status: 'idle' })
  const releaseId = release.id

  const saver = useMemo(
    () =>
      createSaver<{ text: string }>(async (changes) => {
        if (changes.text === undefined) return
        const saved = await saveNote(releaseId, changes.text)
        update({ note_text: saved.note_text })
      }, setSaving),
    [releaseId, update],
  )
  useFlushOnLeave(saver)

  return (
    <div className={`flex flex-col gap-2 ${card}`}>
      <div className="flex items-center justify-between gap-4">
        <label htmlFor={id} className="text-sm font-medium text-neutral-200">
          Your note
        </label>
        <SaveNote state={saving} onRetry={() => void saver.flush()} />
      </div>
      <textarea
        id={id}
        name="note"
        dir="auto"
        rows={4}
        maxLength={NOTE_MAX}
        value={text}
        onChange={(event) => {
          setText(event.target.value)
          saver.change({ text: event.target.value })
        }}
        onBlur={() => void saver.flush()}
        placeholder="Optional"
        className="w-full rounded-xl border border-neutral-700 bg-neutral-900 px-4 py-3 text-base text-neutral-50 placeholder:text-neutral-500 focus:border-emerald-400 focus:outline-none"
      />
      <p className="text-sm text-neutral-400">
        A few sentences to your friends about this release, shown in large letters on the second card of the tour. Without a note and without a voice note, the tour leaves that
        card out. {text.length} of {NOTE_MAX} letters.
      </p>
    </div>
  )
}

type Stage = { name: 'idle' } | { name: 'checking' } | { name: 'uploading'; done: number } | { name: 'asking' } | { name: 'removing' }

// One file of the tour: what is there now, and the buttons to choose, replace
// and remove it. The extras editor uses it for its files too.
export function FileCard({
  name,
  title,
  says,
  accept,
  path,
  words,
  question,
  look,
  save,
  remove,
  show,
}: {
  name: string
  title: string
  says: string
  accept: string
  path: string | null
  words: { choose: string; replace: string; remove: string; what: string }
  question: string
  // Looks at a picked file: fails with what is wrong, in words, or answers with its length and size.
  look: (file: File) => Promise<string>
  save: (file: File, previous: string | null, options: { signal: AbortSignal; onProgress: (done: number) => void }) => Promise<void>
  remove: (path: string) => Promise<void>
  show: (src: string) => ReactNode
}) {
  const [stage, setStage] = useState<Stage>({ name: 'idle' })
  const [problem, setProblem] = useState<string | null>(null)
  // What is known about the file that was just uploaded: its length and size.
  const [facts, setFacts] = useState<string | null>(null)
  const links = useMediaLinks([path])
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
      const found = await look(file)
      if (stopper.signal.aborted) return
      setStage({ name: 'uploading', done: 0 })
      await save(file, path, { signal: stopper.signal, onProgress: (done) => setStage({ name: 'uploading', done }) })
      setFacts(found)
    } catch (error) {
      if (!(error instanceof UploadStopped) && !stopper.signal.aborted) setProblem(messageOf(error))
    } finally {
      if (upload.current === stopper) upload.current = null
      setStage({ name: 'idle' })
    }
  }

  const drop = async () => {
    if (!path) return
    setProblem(null)
    setStage({ name: 'removing' })
    try {
      await remove(path)
      setFacts(null)
    } catch (error) {
      setProblem(messageOf(error))
    } finally {
      setStage({ name: 'idle' })
    }
  }

  const src = path ? links.get(path) : undefined

  return (
    <div data-tour-file={name} data-set={path ? 'yes' : 'no'} className={`flex flex-col gap-4 ${card}`}>
      <div className="flex flex-col gap-1">
        <h3 className="text-sm font-medium text-neutral-200">{title}</h3>
        <p className="text-sm text-neutral-400">{says}</p>
      </div>

      {path && (
        <div className="flex flex-col gap-2">
          {src ? show(src) : <p className="text-sm text-neutral-400">Loading…</p>}
          {facts && (
            <p data-file-facts="" className="text-sm text-neutral-400">
              {facts}.
            </p>
          )}
        </div>
      )}

      {stage.name === 'checking' && (
        <p role="status" className="text-sm text-neutral-300">
          Checking {words.what}…
        </p>
      )}
      {stage.name === 'uploading' && (
        <div role="status" className="flex flex-col gap-2">
          <p className="text-sm text-neutral-300">
            Uploading {words.what}… {Math.round(stage.done * 100)}%
          </p>
          <div className="h-1.5 overflow-hidden rounded-full bg-neutral-800">
            <div className="h-full rounded-full bg-emerald-400 transition-[width] duration-300" style={{ width: `${Math.round(stage.done * 100)}%` }} />
          </div>
        </div>
      )}
      {problem && (
        <p role="alert" data-file-problem="" className="rounded-xl bg-red-500/10 p-3 text-sm text-red-100">
          {problem}
        </p>
      )}

      {stage.name === 'asking' ? (
        <Confirm question={question} yes={words.remove} busy={false} onYes={() => void drop()} onNo={() => setStage({ name: 'idle' })} />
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
                name={name}
                accept={accept}
                disabled={busy}
                onChange={(event) => {
                  const file = event.target.files?.[0]
                  // Emptied, so that picking the same file again still counts as a change.
                  event.target.value = ''
                  void pick(file)
                }}
                className="sr-only"
              />
              {path ? words.replace : words.choose}
            </label>
          )}
          {path && (
            <button type="button" onClick={() => setStage({ name: 'asking' })} disabled={busy} className={dangerButton}>
              {stage.name === 'removing' ? 'Removing…' : words.remove}
            </button>
          )}
        </div>
      )}
    </div>
  )
}
