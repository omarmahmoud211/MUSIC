import { applyUpdate, dismissUpdate, useUpdateReady } from '../lib/appUpdate.ts'
import { usePlayer } from '../player/app.ts'
import { CloseIcon } from './icons.tsx'

// A small note at the top of the screen when a newer copy of the app is
// ready. Updating loads the page again, so it says what that does to a song
// that is playing.
export default function UpdateNote() {
  const ready = useUpdateReady()
  const playing = usePlayer((state) => state.index >= 0)
  if (!ready) return null

  return (
    <div className="pointer-events-none fixed inset-x-0 top-[max(0.75rem,env(safe-area-inset-top))] z-50 flex justify-center px-4">
      <div role="status" className="glass-thick fade-in pointer-events-auto flex max-w-md items-center gap-3 rounded-2xl py-2 pr-2 pl-4 text-ink">
        <p className="min-w-0 flex-1 text-sm">
          A newer MUSIC is ready.{playing && ' Updating stops the song for a moment.'}
        </p>
        <button type="button" onClick={applyUpdate} className="react shrink-0 rounded-full bg-accent px-4 py-2 text-sm font-bold text-on-accent">
          Update
        </button>
        <button type="button" onClick={dismissUpdate} aria-label="Later" className="react flex h-9 w-9 shrink-0 items-center justify-center rounded-full">
          <CloseIcon size={18} />
        </button>
      </div>
    </div>
  )
}
