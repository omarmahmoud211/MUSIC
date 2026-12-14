import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { useAuth } from '../auth/AuthContext.ts'
import { DEFAULT_THEME, type Theme } from '../lib/theme.ts'
import { usePlayer } from '../player/app.ts'
import { useInstall } from '../lib/install.ts'
import Avatar from './Avatar.tsx'
import Dialog from './Dialog.tsx'
import { InstallDialog } from './InstallGuide.tsx'
import ProfileForm from './ProfileForm.tsx'
import { usePageTheme } from './usePageTheme.ts'

// The frame around every listener screen: the page colors (a release's own,
// or the app's), the name of the app at the top, and the account menu.
export default function Shell({ theme, children }: { theme?: Theme | null; children: ReactNode }) {
  usePageTheme(theme ?? DEFAULT_THEME)
  const playing = usePlayer((state) => state.index >= 0)
  // The top bar turns to glass once the page has scrolled under it.
  const [scrolled, setScrolled] = useState(false)
  useEffect(() => {
    const look = () => setScrolled(window.scrollY > 6)
    look()
    window.addEventListener('scroll', look, { passive: true })
    return () => window.removeEventListener('scroll', look)
  }, [])

  return (
    <div className="relative min-h-full text-ink">
      {/* Light from the cover: the top of the page glows in the main color and fades into the deep one. */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-[38rem]"
        style={{ background: 'radial-gradient(120% 100% at 50% 0%, var(--page) 0%, var(--page) 22%, var(--page-deep) 100%)' }}
      />
      <div className="relative">
        <header className={`sticky top-0 z-20 transition-colors duration-300 ${scrolled ? 'glass-bar' : 'border-b border-transparent'}`}>
          <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-5 pt-[max(0.5rem,env(safe-area-inset-top))] pb-2">
            <Link to="/" className="rounded-md py-2 text-lg font-bold tracking-[0.3em]">
              MUSIC
            </Link>
            <AccountMenu />
          </div>
        </header>
        {children}
        {/* Room for the mini player, so it never covers the end of a page. */}
        {playing && <div aria-hidden="true" className="h-24" />}
      </div>
    </div>
  )
}

// The round picture at the top right. Tapping it shows who is logged in, the
// way into the admin panel (for the admin), changing the name and avatar,
// the install guide and Log out.
function AccountMenu() {
  const { state, signOut, reloadProfile } = useAuth()
  const [open, setOpen] = useState(false)
  // The panel that is open over the page, if any.
  const [panel, setPanel] = useState<'profile' | 'install' | null>(null)
  const installed = useInstall((state) => state.way === 'installed')
  const box = useRef<HTMLDivElement>(null)

  // A tap anywhere else, or the Escape key, closes it.
  useEffect(() => {
    if (!open) return
    const away = (event: PointerEvent) => {
      if (event.target instanceof Node && !box.current?.contains(event.target)) setOpen(false)
    }
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('pointerdown', away)
    document.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('pointerdown', away)
      document.removeEventListener('keydown', key)
    }
  }, [open])

  if (state.status !== 'signed-in') return null
  const { profile } = state
  const item = 'react react-soft rounded-xl px-3 py-2.5 text-left text-base font-medium hover:bg-ink/10'
  const show = (next: 'profile' | 'install') => {
    setOpen(false)
    setPanel(next)
  }

  return (
    <div ref={box} className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Your account (@${profile.username})`}
        onClick={() => setOpen((now) => !now)}
        className="react block rounded-full ring-ink/30 hover:ring-2"
      >
        <Avatar emoji={profile.avatar_emoji} color={profile.avatar_color} size="sm" />
      </button>

      {open && (
        <div
          role="menu"
          aria-label="Your account"
          className="glass-thick fade-in absolute top-full right-0 z-20 mt-2 flex w-64 flex-col gap-1 rounded-2xl p-2"
        >
          <div className="flex items-center gap-3 px-3 py-2">
            <Avatar emoji={profile.avatar_emoji} color={profile.avatar_color} size="sm" />
            <p className="min-w-0">
              <span className="block truncate font-semibold" dir="auto">
                {profile.display_name}
              </span>
              <span className="block truncate text-sm text-muted">
                @{profile.username}
                {profile.role === 'admin' && ' · admin'}
              </span>
            </p>
          </div>
          {profile.role === 'admin' && (
            <Link to="/admin" role="menuitem" className={item}>
              Open the admin panel
            </Link>
          )}
          <Link to="/profile" role="menuitem" onClick={() => setOpen(false)} className={item}>
            Your profile
          </Link>
          <button type="button" role="menuitem" onClick={() => show('profile')} className={item}>
            Change name and face
          </button>
          {!installed && (
            <button type="button" role="menuitem" onClick={() => show('install')} className={item}>
              Install the app
            </button>
          )}
          <button type="button" role="menuitem" onClick={() => void signOut()} className={item}>
            Log out
          </button>
        </div>
      )}

      {panel === 'install' && <InstallDialog onClose={() => setPanel(null)} />}
      {panel === 'profile' && (
        <Dialog title="Your name and face" onClose={() => setPanel(null)}>
          <ProfileForm
            profile={profile}
            action="Save"
            onSaved={() => {
              reloadProfile()
              setPanel(null)
            }}
          />
        </Dialog>
      )}
    </div>
  )
}
