import { useId, useRef, useState, type ChangeEvent, type ClipboardEvent } from 'react'
import { ErrorNote } from '../../components/form.tsx'
import { fromPlain, isLrc, keepExtras, mergeText, parseLrc, timingProgress, toLrc, toPlain, type LyricLine } from '../../lib/lyrics.ts'
import { card, Confirm, dangerButton, quietButton } from '../parts.tsx'
import type { LyricsEditor } from './useLyricsEditor.ts'

// The words of a song: typed, pasted, or read from a file. An LRC file (words
// with times) brings its times along. Lines that already have a time keep it
// while the words around them are edited, and so do their moments and notes.

// Lyrics are small. Anything bigger was picked by mistake.
const FILE_BYTES_MAX = 1024 * 1024

// A file name the computer will accept.
const fileName = (title: string) => `${title.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'lyrics'}.lrc`

type Asking = { kind: 'file'; name: string; lines: LyricLine[] } | { kind: 'remove' } | null

export default function LyricsWords({ editor, title }: { editor: LyricsEditor; title: string }) {
  const { lines, update } = editor
  const id = useId()
  const picker = useRef<HTMLInputElement>(null)
  const [text, setText] = useState(() => toPlain(lines))
  const [asking, setAsking] = useState<Asking>(null)
  const [fileError, setFileError] = useState<string | null>(null)
  const { timed } = timingProgress(lines)

  // New lines take over the moments and notes of the lines with the same words.
  const replace = (next: LyricLine[]) => {
    update((now) => keepExtras(now, next))
    setText(toPlain(next))
    setAsking(null)
  }

  const readFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    // So the same file can be picked again.
    event.target.value = ''
    if (!file) return
    setFileError(null)
    if (file.size > FILE_BYTES_MAX) {
      setFileError('That file is too big to be lyrics. Pick an LRC file or a text file.')
      return
    }
    let content: string
    try {
      content = await file.text()
    } catch {
      setFileError('Could not read that file. Try again.')
      return
    }
    const found = isLrc(content) ? parseLrc(content) : fromPlain(content)
    if (found.length === 0) {
      setFileError('No words were found in that file.')
      return
    }
    if (lines.length > 0) setAsking({ kind: 'file', name: file.name, lines: found })
    else replace(found)
  }

  // An LRC file pasted into an empty box (or over everything in it) is read
  // with its times right away.
  const onPaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    const pasted = event.clipboardData.getData('text')
    const box = event.currentTarget
    const overAll = box.value.trim() === '' || (box.selectionStart === 0 && box.selectionEnd === box.value.length)
    if (!overAll || !isLrc(pasted)) return
    event.preventDefault()
    replace(parseLrc(pasted))
  }

  const download = () => {
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob([`${toLrc(lines)}\n`], { type: 'text/plain;charset=utf-8' }))
    link.download = fileName(title)
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 1000)
  }

  return (
    <div className="flex flex-col gap-4">
      <div className={`flex flex-col gap-3 ${card}`}>
        <label htmlFor={id} className="text-sm font-medium text-neutral-200">
          The words
        </label>
        <textarea
          id={id}
          name="lyrics"
          dir="auto"
          rows={14}
          value={text}
          onChange={(event) => {
            const typed = event.target.value
            setText(typed)
            update((now) => mergeText(now, typed))
          }}
          onBlur={() => {
            // Shows the lines the way they were understood.
            setText(toPlain(lines))
            void editor.flush()
          }}
          onPaste={onPaste}
          placeholder="Paste or type the words here."
          autoComplete="off"
          spellCheck={false}
          className="w-full rounded-xl border border-neutral-700 bg-neutral-900 px-4 py-3 text-base leading-relaxed text-neutral-50 [unicode-bidi:plaintext] placeholder:text-neutral-500 focus:border-emerald-400 focus:outline-none"
        />
        <p className="text-sm text-neutral-400">
          One line of the song per line. Leave an empty line between verses. Arabic and English can be mixed: each line reads from its own side.
        </p>
        {isLrc(text) && (
          <div className="flex flex-col items-start gap-2 rounded-xl bg-amber-500/10 p-3">
            <p className="text-sm text-amber-100">This text has times in it, like an LRC file. Read them, and each line gets its time.</p>
            <button type="button" onClick={() => replace(parseLrc(text))} className={quietButton}>
              Read the times
            </button>
          </div>
        )}
      </div>

      <div className="flex flex-wrap gap-2">
        <input ref={picker} type="file" accept=".lrc,.txt,text/plain" onChange={(event) => void readFile(event)} className="hidden" aria-label="Lyrics file" />
        <button type="button" onClick={() => picker.current?.click()} className={quietButton}>
          Import a file
        </button>
        <button type="button" onClick={download} disabled={timed === 0} className={quietButton}>
          Download as LRC
        </button>
        {lines.length > 0 && asking === null && (
          <button type="button" onClick={() => setAsking({ kind: 'remove' })} className={dangerButton}>
            Remove the lyrics
          </button>
        )}
      </div>
      <p className="text-sm text-neutral-400">Import takes an LRC file (words with times) or a plain text file. Download gives the timed lines as an LRC file.</p>

      {fileError && <ErrorNote>{fileError}</ErrorNote>}
      {asking?.kind === 'file' && (
        <Confirm
          question={`Replace the lyrics of this song with “${asking.name}”? The times set here are replaced too.`}
          yes="Replace"
          busy={false}
          onYes={() => replace(asking.lines)}
          onNo={() => setAsking(null)}
        />
      )}
      {asking?.kind === 'remove' && (
        <Confirm question="Remove the lyrics of this song, with their times?" yes="Remove" busy={false} onYes={() => replace([])} onNo={() => setAsking(null)} />
      )}
    </div>
  )
}
