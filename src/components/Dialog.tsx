import { useEffect, useId, useRef, type ReactNode } from 'react'
import { CloseIcon } from './icons.tsx'

// A glass panel over a listener screen: at the bottom of a phone, in the
// middle of a laptop. A tap outside it, its Close button or the Escape key
// closes it.
export default function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const close = useRef<HTMLButtonElement>(null)
  const heading = useId()

  useEffect(() => {
    // Without scrolling: the panel is still on its way up from below the screen.
    close.current?.focus({ preventScroll: true })
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', key)
    return () => document.removeEventListener('keydown', key)
  }, [onClose])

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-6">
      <div aria-hidden="true" onClick={onClose} className="fade-in absolute inset-0 bg-black/55" />
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby={heading}
        className="glass-thick rise relative flex max-h-[92%] w-full max-w-md flex-col gap-5 overflow-y-auto overscroll-contain rounded-t-[1.75rem] p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] text-ink sm:rounded-[1.75rem]"
      >
        <header className="flex items-center justify-between gap-3">
          <h2 id={heading} className="text-xl font-bold">
            {title}
          </h2>
          <button ref={close} type="button" onClick={onClose} aria-label="Close" className="react glass flex h-9 w-9 shrink-0 items-center justify-center rounded-full">
            <CloseIcon size={18} />
          </button>
        </header>
        {children}
      </section>
    </div>
  )
}
