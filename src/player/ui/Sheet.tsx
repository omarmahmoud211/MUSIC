import { useEffect, useRef, type ReactNode } from 'react'
import { CloseIcon } from '../../components/icons.tsx'

// A glass panel that comes up from the bottom of the Now Playing screen (the
// queue, the credits). A tap outside it, its Close button or the Escape key
// closes it.
export default function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const close = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    // Without scrolling: the panel is still on its way up from below the screen.
    close.current?.focus({ preventScroll: true })
    const key = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      // Only this panel closes, not the screen under it.
      event.stopPropagation()
      onClose()
    }
    document.addEventListener('keydown', key, true)
    return () => document.removeEventListener('keydown', key, true)
  }, [onClose])

  return (
    <div className="absolute inset-0 z-10 flex flex-col justify-end overflow-clip">
      <div aria-hidden="true" onClick={onClose} className="fade-in absolute inset-0 bg-black/45" />
      <section
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="glass-thick rise relative mx-auto flex max-h-[78%] w-full max-w-xl flex-col rounded-t-[1.75rem] border-b-0 pb-[env(safe-area-inset-bottom)]"
      >
        <header className="flex items-center justify-between gap-3 px-5 pt-4 pb-2">
          <h2 className="text-lg font-semibold">{title}</h2>
          <button ref={close} type="button" onClick={onClose} aria-label={`Close ${title.toLowerCase()}`} className="react glass flex h-9 w-9 items-center justify-center rounded-full">
            <CloseIcon size={18} />
          </button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-6">{children}</div>
      </section>
    </div>
  )
}
