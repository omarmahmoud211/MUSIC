import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { useAuth } from '../auth/AuthContext.ts'
import { DEFAULT_THEME, type Theme } from '../lib/theme.ts'
import Avatar from './Avatar.tsx'
import { usePageTheme } from './usePageTheme.ts'

// The frame around every listener screen: the page colors (a release's own,
// or the app's), the name of the app at the top, and the account menu.
export default function Shell({ theme, children }: { theme?: Theme | null; children: ReactNode }) {
  usePageTheme(theme ?? DEFAULT_THEME)

  return (
    <div className="relative min-h-full text-ink">
      {/* The top of the page glows in the main color and fades into the deep one. */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-[34rem] bg-linear-to-b from-page to-page-deep" />
      <div className="relative">
        <header className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-5 pt-[max(0.75rem,env(safe-area-inset-top))] pb-2">
          <Link to="/" className="rounded-md py-2 text-lg font-bold tracking-[0.3em]">
            MUSIC
          </Link>
          <AccountMenu />
        </header>
        {children}
      </div>
    </div>
  )
}

// The round picture at the top right. Tapping it shows who is logged in, the
// way into the admin panel (for the admin) and Log out.
function AccountMenu() {
  const { state, signOut } = useAuth()
  const [open, setOpen] = useState(false)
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
  const item = 'rounded-xl px-3 py-2.5 text-left text-base font-medium hover:bg-ink/10'

  return (
    <div ref={box} className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Your account (@${profile.username})`}
        onClick={() => setOpen((now) => !now)}
        className="block rounded-full ring-ink/30 hover:ring-2 focus-visible:ring-2"
      >
        <Avatar emoji={profile.avatar_emoji} color={profile.avatar_color} size="sm" />
      </button>

      {open && (
        <div
          role="menu"
          aria-label="Your account"
          className="absolute top-full right-0 z-20 mt-2 flex w-64 flex-col gap-1 rounded-2xl border border-ink/15 bg-surface p-2 shadow-2xl shadow-black/60"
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
          <button type="button" role="menuitem" onClick={() => void signOut()} className={item}>
            Log out
          </button>
        </div>
      )}
    </div>
  )
}
