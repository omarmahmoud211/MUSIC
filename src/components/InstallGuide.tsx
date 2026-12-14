import { useState, type ReactNode } from 'react'
import { askInstall, useInstall } from '../lib/install.ts'
import Dialog from './Dialog.tsx'

// How to put MUSIC on this device. What it says depends on the device and the
// browser: an Install button where the browser has its own prompt, three
// pictured steps on an iPhone, and a line of words everywhere else.
//
// It is the last page of onboarding, and it opens from the account menu.

const appIcon = `${import.meta.env.BASE_URL}icons/icon-192.png`

// --- Small drawings of the buttons to look for ---------------------------------------

function Drawing({ children }: { children: ReactNode }) {
  return (
    <svg viewBox="0 0 24 24" width={26} height={26} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {children}
    </svg>
  )
}

// The iPhone's Share button: a box with an arrow leaving through its top.
const shareDrawing = (
  <Drawing>
    <path d="M12 14.5V3.5" />
    <path d="M8.2 7 12 3.2 15.8 7" />
    <path d="M8 10.5H6.8A1.8 1.8 0 0 0 5 12.3v6.4a1.8 1.8 0 0 0 1.8 1.8h10.4a1.8 1.8 0 0 0 1.8-1.8v-6.4a1.8 1.8 0 0 0-1.8-1.8H16" />
  </Drawing>
)

// "Add to Home Screen": a plus in a rounded square.
const addDrawing = (
  <Drawing>
    <rect x="4" y="4" width="16" height="16" rx="4" />
    <path d="M12 8.5v7M8.5 12h7" />
  </Drawing>
)

function Step({ number, picture, title, children }: { number: number; picture: ReactNode; title: string; children: ReactNode }) {
  return (
    <li className="flex items-center gap-4">
      <span className="glass flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl text-accent">{picture}</span>
      <p className="min-w-0">
        <span className="block font-semibold">
          {number}. {title}
        </span>
        <span className="block text-sm text-muted">{children}</span>
      </p>
    </li>
  )
}

const quiet = 'react rounded-full bg-ink/10 px-6 py-3 text-base font-semibold'
const loud = 'react metal rounded-full px-7 py-3 text-base font-bold'

// later: the words on the button that leaves the guide without installing.
export default function InstallGuide({ onDone, later = 'Later' }: { onDone: () => void; later?: string }) {
  const way = useInstall((state) => state.way)
  const [asking, setAsking] = useState(false)
  // The person pressed Install and said no in the browser's own prompt.
  const [declined, setDeclined] = useState(false)

  const install = async () => {
    setAsking(true)
    const yes = await askInstall()
    setAsking(false)
    setDeclined(!yes)
  }

  return (
    <div data-install-way={way} className="flex flex-col gap-6">
      <div className="flex items-center gap-4">
        <img src={appIcon} alt="" width={72} height={72} className="h-[4.5rem] w-[4.5rem] shrink-0 rounded-[1.1rem] shadow-lg shadow-black/40" />
        <p className="text-muted">
          {way === 'installed'
            ? 'MUSIC is installed on this device. Look for these silver bars among your apps.'
            : 'Installed, MUSIC opens full screen from your home screen, like any app. Look for these silver bars, so it is not mixed up with the phone’s own music app.'}
        </p>
      </div>

      {way === 'button' && <p>This browser can install it for you in one tap.</p>}

      {way === 'iphone' && (
        <ol aria-label="How to install on an iPhone" className="flex flex-col gap-4">
          <Step number={1} picture={shareDrawing} title="Tap Share">
            The box with an arrow, at the bottom of Safari. On newer iPhones it hides behind the ··· button there.
          </Step>
          <Step number={2} picture={addDrawing} title="Choose Add to Home Screen">
            Scroll down the list to find it.
          </Step>
          <Step number={3} picture={<span className="text-base font-semibold">Add</span>} title="Tap Add">
            At the top right. MUSIC lands on your home screen.
          </Step>
        </ol>
      )}

      {way === 'android-menu' && <p>Tap the three dots at the top of the browser, then Install app. Some phones say Add to Home screen.</p>}

      {way === 'desktop-menu' && (
        <p>Click the install icon at the right end of the address bar, or open the browser’s menu and choose Install MUSIC. In Edge it is under Apps.</p>
      )}

      {way === 'mac-safari' && <p>In Safari’s File menu, choose Add to Dock.</p>}

      {way === 'tab' && <p>This browser cannot install apps. MUSIC works here in a tab all the same. To install it, open this page in Chrome or Edge.</p>}

      {declined && way !== 'installed' && (
        <p role="status" className="text-sm text-muted">
          Not installed. You can do it later from the menu under your picture.
        </p>
      )}

      <div className="flex flex-wrap items-center gap-3">
        {way === 'button' && (
          <button type="button" onClick={() => void install()} disabled={asking} className={loud}>
            Install MUSIC
          </button>
        )}
        <button type="button" onClick={onDone} className={way === 'installed' ? loud : quiet}>
          {way === 'installed' ? 'Continue' : later}
        </button>
      </div>
    </div>
  )
}

// The guide as a panel over the page, opened from the account menu and from
// the reminder.
export function InstallDialog({ onClose }: { onClose: () => void }) {
  return (
    <Dialog title="Install MUSIC" onClose={onClose}>
      <InstallGuide onDone={onClose} later="Close" />
    </Dialog>
  )
}
