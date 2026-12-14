import { useEffect, useState } from 'react'
import { ErrorNote } from '../components/form.tsx'
import { deleteNote, loadInbox, markNoteRead, type InboxNote } from '../lib/artistNotes.ts'
import { messageOf } from '../lib/errors.ts'
import { cairoDateTime } from '../lib/time.ts'
import { card, dangerButton, quietButton } from './parts.tsx'

// The admin's inbox: the private notes friends wrote about songs.
export default function Inbox() {
  const [notes, setNotes] = useState<InboxNote[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    loadInbox().then(
      (all) => !cancelled && setNotes(all),
      (failure: unknown) => !cancelled && setError(messageOf(failure)),
    )
    return () => {
      cancelled = true
    }
  }, [])

  const act = async (work: () => Promise<void>, after: (now: InboxNote[]) => InboxNote[]) => {
    setError(null)
    try {
      await work()
      setNotes((now) => (now ? after(now) : now))
    } catch (failure) {
      setError(messageOf(failure))
    }
  }

  return (
    <div className="flex max-w-2xl flex-col gap-6">
      <header className="flex flex-col gap-2">
        <h1 className="text-2xl font-bold">Inbox</h1>
        <p className="text-neutral-400">Private notes from friends about your songs. Only you see them.</p>
      </header>
      {error && <ErrorNote>{error}</ErrorNote>}
      {!notes && !error && <p className="text-neutral-400">Loading…</p>}
      {notes && notes.length === 0 && <p className="text-neutral-400">No notes yet. Friends can write one from the Now Playing screen of any song.</p>}
      <ul className="flex flex-col gap-3">
        {(notes ?? []).map((note) => (
          <li key={note.id} data-note={note.read ? 'read' : 'new'} className={`${card} flex flex-col gap-3 ${note.read ? 'opacity-70' : ''}`}>
            <p className="text-sm text-neutral-400">
              <span className="font-semibold text-neutral-100" dir="auto">
                {note.from}
              </span>{' '}
              about{' '}
              <span className="font-semibold text-neutral-100" dir="auto">
                {note.song}
              </span>
              , {cairoDateTime(note.at)}
              {!note.read && <span className="ml-2 rounded-full bg-emerald-500 px-2 py-0.5 text-xs font-bold text-black">New</span>}
            </p>
            <p className="whitespace-pre-line" dir="auto">
              {note.body}
            </p>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => void act(() => markNoteRead(note.id, !note.read), (now) => now.map((one) => (one.id === note.id ? { ...one, read: !note.read } : one)))} className={quietButton}>
                {note.read ? 'Mark as new' : 'Mark as read'}
              </button>
              <button type="button" onClick={() => void act(() => deleteNote(note.id), (now) => now.filter((one) => one.id !== note.id))} className={dangerButton}>
                Delete
              </button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  )
}
