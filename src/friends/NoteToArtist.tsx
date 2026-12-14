import { useState } from 'react'
import Dialog from '../components/Dialog.tsx'
import { NOTE_MAX, sendNote } from '../lib/artistNotes.ts'
import { messageOf } from '../lib/errors.ts'

// A private note about a song, from a friend to the artist. One way: the
// friend does not see it again, and nobody else ever does.
export default function NoteToArtist({ songId, title }: { songId: string; title: string }) {
  const [open, setOpen] = useState(false)
  const [body, setBody] = useState('')
  const [busy, setBusy] = useState(false)
  const [sent, setSent] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)

  const send = async () => {
    setBusy(true)
    setProblem(null)
    try {
      await sendNote(songId, body)
      setBody('')
      setSent(true)
    } catch (error) {
      setProblem(messageOf(error))
    } finally {
      setBusy(false)
    }
  }
  const close = () => {
    setOpen(false)
    setSent(false)
    setProblem(null)
  }

  return (
    <>
      <button type="button" data-note-open="" onClick={() => setOpen(true)} className="self-center text-xs text-muted underline underline-offset-4">
        Write a note to the artist
      </button>
      {open && (
        <Dialog title="A note to the artist" onClose={close}>
          {sent ? (
            <div className="flex flex-col items-center gap-4 pb-2 text-center">
              <p>Sent. Only the artist reads it.</p>
              <button type="button" onClick={close} className="react metal rounded-full px-6 py-2.5 font-bold">
                Done
              </button>
            </div>
          ) : (
            <div className="flex flex-col gap-3 pb-2">
              <p className="text-sm text-muted" dir="auto">
                About “{title}”. Private: only the artist reads it, and there is no reply here.
              </p>
              <textarea
                value={body}
                onChange={(event) => setBody(event.target.value)}
                maxLength={NOTE_MAX}
                rows={5}
                dir="auto"
                placeholder="What did this song do to you?"
                className="w-full rounded-2xl border border-ink/15 bg-ink/5 px-4 py-3 text-base placeholder:text-muted focus:border-accent focus:outline-none"
              />
              {problem && (
                <p role="alert" className="text-sm">
                  {problem}
                </p>
              )}
              <button type="button" disabled={busy || !body.trim()} onClick={() => void send()} className="react metal self-start rounded-full px-6 py-2.5 font-bold disabled:opacity-50">
                {busy ? 'Sending…' : 'Send'}
              </button>
            </div>
          )}
        </Dialog>
      )}
    </>
  )
}
