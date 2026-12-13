import { useEffect, useRef, useState, type DragEvent } from 'react'
import { Link } from 'react-router'
import { ErrorNote, TextField } from '../../components/form.tsx'
import { prepareCover, SMALL_COVER } from '../../lib/cover.ts'
import { messageOf } from '../../lib/errors.ts'
import { mediaLinks } from '../../lib/media.ts'
import { paletteOf, RELEASE_TYPES, saveCover, saveRelease, TITLE_MAX, type ReleaseBasics, type ReleaseType } from '../../lib/releases.ts'
import { createSaver, type SaveState } from '../../lib/saver.ts'
import { card, quietButton } from '../parts.tsx'
import { useWizard } from './wizard.ts'

// Wizard step 1: the title, the type and the cover. Everything saves by
// itself: the title a moment after typing stops, the rest at once.

type CoverWork = { step: 'idle' } | { step: 'preparing' } | { step: 'uploading' } | { step: 'failed'; message: string }

interface Pictures {
  cover: string
  blur: string
}

export default function Basics() {
  const { release, update } = useWizard()
  const [title, setTitle] = useState(release.title)
  const [type, setType] = useState<ReleaseType>(release.type)
  const [saving, setSaving] = useState<SaveState>({ status: 'idle' })
  // One saver for as long as this release is on screen.
  const [saver] = useState(() =>
    createSaver<ReleaseBasics>(
      async (changes) => {
        const saved = await saveRelease(release.id, 'title' in changes ? { ...changes, title: changes.title?.trim() } : changes)
        update({ title: saved.title, type: saved.type })
      },
      setSaving,
    ),
  )

  // Leaving the screen, or putting the app in the background, saves at once.
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === 'hidden') void saver.flush()
    }
    const onLeave = () => void saver.flush()
    document.addEventListener('visibilitychange', onHide)
    window.addEventListener('pagehide', onLeave)
    return () => {
      document.removeEventListener('visibilitychange', onHide)
      window.removeEventListener('pagehide', onLeave)
      void saver.flush()
    }
  }, [saver])

  return (
    <div className="flex flex-col gap-8">
      <section aria-labelledby="basics-heading" className="flex flex-col gap-4">
        <div className="flex items-center justify-between gap-4">
          <h2 id="basics-heading" className="text-lg font-semibold">
            Basics
          </h2>
          <SaveNote state={saving} onRetry={() => void saver.flush()} />
        </div>

        <div className={`flex flex-col gap-5 ${card}`}>
          <TextField
            label="Title"
            name="title"
            value={title}
            onChange={(event) => {
              setTitle(event.target.value)
              saver.change({ title: event.target.value })
            }}
            onBlur={() => {
              setTitle((current) => current.trim())
              void saver.flush()
            }}
            // Enter (Done on a phone keyboard) finishes the title and closes the keyboard.
            onKeyDown={(event) => {
              if (event.key === 'Enter') event.currentTarget.blur()
            }}
            placeholder="The name of the release"
            maxLength={TITLE_MAX}
            autoComplete="off"
            enterKeyHint="done"
            dir="auto"
          />

          <fieldset className="flex flex-col gap-1.5">
            <legend className="mb-1.5 text-sm font-medium text-neutral-200">Type</legend>
            <div className="flex gap-2">
              {RELEASE_TYPES.map((choice) => (
                <label
                  key={choice.value}
                  className={`flex-1 cursor-pointer rounded-xl border px-3 py-2.5 text-center text-sm font-medium has-focus-visible:outline-2 has-focus-visible:outline-emerald-400 ${
                    type === choice.value ? 'border-emerald-400 bg-emerald-500/10 text-emerald-300' : 'border-neutral-700 text-neutral-300'
                  }`}
                >
                  <input
                    type="radio"
                    name="type"
                    value={choice.value}
                    checked={type === choice.value}
                    onChange={() => {
                      setType(choice.value)
                      saver.change({ type: choice.value }, true)
                    }}
                    className="sr-only"
                  />
                  {choice.label}
                </label>
              ))}
            </div>
            <p className="text-sm text-neutral-400">
              {RELEASE_TYPES.map((choice) => `${choice.label}: ${choice.hint}`).join(' · ')}
            </p>
          </fieldset>
        </div>
      </section>

      <CoverSection />

      <Link to="/admin/releases" className="rounded-full bg-emerald-500 px-5 py-3 text-center text-base font-bold text-black">
        Done
      </Link>
    </div>
  )
}

function SaveNote({ state, onRetry }: { state: SaveState; onRetry: () => void }) {
  if (state.status === 'idle') return null
  if (state.status === 'error') {
    return (
      <span role="alert" className="flex items-center gap-2 text-sm text-red-300">
        Not saved
        <button type="button" onClick={onRetry} className="underline underline-offset-4">
          Try again
        </button>
      </span>
    )
  }
  return (
    <span role="status" className="text-sm text-neutral-400">
      {state.status === 'saving' ? 'Saving…' : 'Saved'}
    </span>
  )
}

function CoverSection() {
  const { release, update } = useWizard()
  const [work, setWork] = useState<CoverWork>({ step: 'idle' })
  // Addresses of the cover and its blurred copy, to show them.
  const [pictures, setPictures] = useState<Pictures | null>(null)
  const [notes, setNotes] = useState<string[]>([])
  const [dragging, setDragging] = useState(false)
  // Pictures made on this device (not yet from the server) hold memory until let go.
  const local = useRef<Pictures | null>(null)

  const busy = work.step === 'preparing' || work.step === 'uploading'
  const palette = paletteOf(release)

  // Show the saved cover when the screen opens.
  const coverPath = release.cover_path
  const blurPath = release.cover_blur_path
  useEffect(() => {
    if (!coverPath || !blurPath) return
    let cancelled = false
    mediaLinks([coverPath, blurPath]).then(
      (links) => {
        const cover = links.get(coverPath)
        const blur = links.get(blurPath)
        // A picture picked in the meantime wins.
        if (!cancelled && !local.current && cover && blur) setPictures({ cover, blur })
      },
      () => {
        // The cover just stays blank. Nothing is lost.
      },
    )
    return () => {
      cancelled = true
    }
  }, [coverPath, blurPath])

  useEffect(
    () => () => {
      if (local.current) {
        URL.revokeObjectURL(local.current.cover)
        URL.revokeObjectURL(local.current.blur)
      }
    },
    [],
  )

  const pick = async (file: File | undefined) => {
    if (!file || busy) return
    const before = pictures
    setNotes([])
    setWork({ step: 'preparing' })
    try {
      const prepared = await prepareCover(file)
      const mine = { cover: URL.createObjectURL(prepared.cover), blur: URL.createObjectURL(prepared.blur) }
      const old = local.current
      local.current = mine
      setPictures(mine)
      setWork({ step: 'uploading' })
      try {
        const saved = await saveCover(release.id, prepared)
        update({ cover_path: saved.cover_path, cover_blur_path: saved.cover_blur_path, palette: saved.palette })
      } catch (error) {
        // Back to the cover that is really saved.
        local.current = old
        setPictures(before)
        URL.revokeObjectURL(mine.cover)
        URL.revokeObjectURL(mine.blur)
        throw error
      }
      if (old) {
        URL.revokeObjectURL(old.cover)
        URL.revokeObjectURL(old.blur)
      }
      const next: string[] = []
      if (prepared.cropped) next.push('The picture was not square, so its longer sides were cut off.')
      if (prepared.size < SMALL_COVER) next.push(`The picture is only ${prepared.size} × ${prepared.size} pixels, so it may look soft on a big screen.`)
      setNotes(next)
      setWork({ step: 'idle' })
    } catch (error) {
      setWork({ step: 'failed', message: messageOf(error) })
    }
  }

  const drop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    setDragging(false)
    void pick(event.dataTransfer.files[0])
  }

  return (
    <section aria-labelledby="cover-heading" className="flex flex-col gap-4">
      <h2 id="cover-heading" className="text-lg font-semibold">
        Cover
      </h2>

      <div className={`grid gap-5 sm:grid-cols-[15rem_1fr] ${card}`}>
        <div
          onDragOver={(event) => {
            event.preventDefault()
            setDragging(true)
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={drop}
          className={`relative mx-auto aspect-square w-full max-w-60 overflow-hidden rounded-xl border bg-neutral-950 ${
            dragging ? 'border-emerald-400' : pictures ? 'border-neutral-800' : 'border-dashed border-neutral-700'
          }`}
        >
          {pictures ? (
            <img src={pictures.cover} alt="The cover" className={`h-full w-full object-cover ${busy ? 'opacity-50' : ''}`} />
          ) : (
            <div className="flex h-full flex-col items-center justify-center gap-2 p-4 text-center text-sm text-neutral-500">
              <svg viewBox="0 0 24 24" className="h-10 w-10" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <rect x="3.5" y="3.5" width="17" height="17" rx="2.5" />
                <circle cx="9" cy="9" r="1.6" />
                <path d="m4 17 4.5-4.5 3.5 3.5 3-3 5 5" />
              </svg>
              No cover yet
            </div>
          )}
          {busy && (
            <p role="status" className="absolute inset-x-0 bottom-0 bg-black/70 px-3 py-2 text-center text-sm font-medium">
              {work.step === 'preparing' ? 'Preparing the picture…' : 'Uploading…'}
            </p>
          )}
        </div>

        <div className="flex min-w-0 flex-col gap-4">
          <div className="flex flex-col items-start gap-2">
            <label
              className={`${quietButton} cursor-pointer has-focus-visible:outline-2 has-focus-visible:outline-emerald-400 ${busy ? 'pointer-events-none opacity-50' : ''}`}
            >
              <input
                type="file"
                name="cover"
                accept="image/*"
                disabled={busy}
                onChange={(event) => {
                  const file = event.target.files?.[0]
                  // Emptied, so that picking the same file again still counts as a change.
                  event.target.value = ''
                  void pick(file)
                }}
                className="sr-only"
              />
              {pictures ? 'Replace the cover' : 'Choose a picture'}
            </label>
            <p className="text-sm text-neutral-400">
              A square picture works best. It is saved at up to 1200 × 1200 pixels. On a laptop you can also drop a picture onto the
              box.
            </p>
          </div>

          {work.step === 'failed' && <ErrorNote>{work.message}</ErrorNote>}
          {notes.map((note) => (
            <p key={note} className="rounded-xl bg-amber-500/10 px-4 py-3 text-sm text-amber-200">
              {note}
            </p>
          ))}

          {palette && (
            <div className="flex flex-col gap-2">
              <p className="text-sm font-medium text-neutral-200">Colors from the cover</p>
              <ul aria-label="Colors from the cover" className="flex gap-2">
                {palette.map((color, index) => (
                  <li
                    // The same color can never appear twice, but the position keeps keys safe anyway.
                    key={`${index}-${color}`}
                    title={color}
                    style={{ backgroundColor: color }}
                    className="h-9 w-9 rounded-full border border-white/15"
                  >
                    <span className="sr-only">{color}</span>
                  </li>
                ))}
              </ul>
              <p className="text-sm text-neutral-400">The release page and the player take their colors from these.</p>
            </div>
          )}

          {pictures && (
            <div className="flex items-center gap-3">
              <img src={pictures.blur} alt="The blurred copy of the cover" className="h-16 w-16 shrink-0 rounded-lg border border-neutral-800 object-cover" />
              <p className="text-sm text-neutral-400">Until the release drops, friends get only this blurred copy.</p>
            </div>
          )}
        </div>
      </div>
    </section>
  )
}
