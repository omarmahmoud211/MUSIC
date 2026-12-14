import { useState } from 'react'
import { dismissReminder, useInstall } from '../lib/install.ts'
import { InstallDialog } from './InstallGuide.tsx'
import { CloseIcon } from './icons.tsx'

// A small note on Home, once, on the third visit: MUSIC can be installed.
// It opens the install guide, or goes away for good.
export default function InstallReminder() {
  const reminding = useInstall((state) => state.reminding)
  const [guide, setGuide] = useState(false)

  if (guide) {
    return (
      <InstallDialog
        onClose={() => {
          setGuide(false)
          dismissReminder()
        }}
      />
    )
  }
  if (!reminding) return null

  return (
    <aside aria-label="Install MUSIC" className="glass fade-in flex items-center gap-3 rounded-2xl py-2 pr-2 pl-4">
      <p className="min-w-0 flex-1 text-sm">MUSIC can live on your home screen, one tap away.</p>
      <button type="button" onClick={() => setGuide(true)} className="react shrink-0 rounded-full bg-accent px-4 py-2 text-sm font-bold text-on-accent">
        Show me how
      </button>
      <button type="button" onClick={dismissReminder} aria-label="Not now" className="react flex h-9 w-9 shrink-0 items-center justify-center rounded-full">
        <CloseIcon size={18} />
      </button>
    </aside>
  )
}
