import { useEffect, useRef, useState } from 'react'
import Dialog from '../components/Dialog.tsx'
import { CARD_LINES_MAX, cardBlob, drawLyricCard } from '../lib/lyricCard.ts'
import type { Theme } from '../lib/theme.ts'

// Lyric cards: a friend picks one to four lines of the playing song and gets
// a picture of them in the release's colors, to save or to share. Only on
// releases where the artist turned it on.
export default function LyricCard({ lines, title, from, theme }: { lines: readonly string[]; title: string; from: string; theme: Theme }) {
  const [open, setOpen] = useState(false)
  const [picked, setPicked] = useState<number[]>([])
  const [problem, setProblem] = useState<string | null>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const chosen = [...picked].sort((one, other) => one - other).map((index) => lines[index])
  const drawn = chosen.join('\n')

  useEffect(() => {
    if (!open || !canvas.current || chosen.length === 0) return
    drawLyricCard(canvas.current, { lines: chosen, title, from, theme })
    // `chosen` is told apart by its words.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, drawn, title, from, theme])

  const file = async (): Promise<File | null> => {
    const blob = canvas.current ? await cardBlob(canvas.current) : null
    return blob ? new File([blob], 'lyric-card.png', { type: 'image/png' }) : null
  }
  const save = async () => {
    const picture = await file()
    if (!picture) return setProblem('Could not make the picture.')
    const link = document.createElement('a')
    link.href = URL.createObjectURL(picture)
    link.download = picture.name
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 10_000)
  }
  const share = async () => {
    setProblem(null)
    const picture = await file()
    if (!picture) return setProblem('Could not make the picture.')
    try {
      if (navigator.canShare?.({ files: [picture] })) await navigator.share({ files: [picture] })
      else await save()
    } catch (error) {
      // Closing the share sheet is not a problem.
      if (!(error instanceof DOMException && error.name === 'AbortError')) setProblem('Could not share it. Save it instead.')
    }
  }
  const toggle = (index: number) => setPicked((now) => (now.includes(index) ? now.filter((one) => one !== index) : now.length < CARD_LINES_MAX ? [...now, index] : now))

  return (
    <>
      <button type="button" data-lyric-card-open="" onClick={() => setOpen(true)} className="self-center text-xs text-muted underline underline-offset-4">
        Make a lyric card
      </button>
      {open && (
        <Dialog title="Lyric card" onClose={() => setOpen(false)}>
          <div className="flex flex-col gap-4 pb-2">
            <p className="text-sm text-muted">Pick up to {CARD_LINES_MAX} lines.</p>
            <ul className="flex max-h-56 flex-col gap-1 overflow-y-auto">
              {lines.map((line, index) =>
                line.trim() ? (
                  <li key={index}>
                    <button
                      type="button"
                      aria-pressed={picked.includes(index)}
                      onClick={() => toggle(index)}
                      dir="auto"
                      className={`w-full rounded-xl px-3 py-2 text-start text-sm ${picked.includes(index) ? 'bg-accent font-semibold text-on-accent' : 'hover:bg-ink/5'}`}
                    >
                      {line}
                    </button>
                  </li>
                ) : null,
              )}
            </ul>
            {chosen.length > 0 && (
              <>
                <canvas ref={canvas} aria-label="The lyric card" className="mx-auto w-40 rounded-2xl shadow-2xl" />
                {problem && (
                  <p role="alert" className="text-sm">
                    {problem}
                  </p>
                )}
                <div className="flex flex-wrap justify-center gap-3">
                  <button type="button" onClick={() => void share()} className="react metal rounded-full px-6 py-2.5 font-bold">
                    Share
                  </button>
                  <button type="button" onClick={() => void save()} className="react glass rounded-full px-5 py-2.5 font-semibold">
                    Save
                  </button>
                </div>
              </>
            )}
          </div>
        </Dialog>
      )}
    </>
  )
}
