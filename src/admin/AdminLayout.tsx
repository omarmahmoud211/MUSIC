import type { ReactNode } from 'react'
import { Link, NavLink, Outlet } from 'react-router'
import { usePlayer } from '../player/app.ts'

// The frame around every admin screen. On a phone the menu runs along the
// bottom; on a laptop it runs down the left side. Later steps add their
// screens to the list below.

interface Section {
  to: string
  label: string
  icon: ReactNode
  // true for the first screen, so it is not lit up on every admin address
  end?: boolean
}

function Icon({ children }: { children: ReactNode }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className="h-6 w-6"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  )
}

const SECTIONS: Section[] = [
  {
    to: '/admin',
    label: 'Dashboard',
    end: true,
    icon: (
      <Icon>
        <rect x="3.5" y="3.5" width="7" height="7" rx="1.5" />
        <rect x="13.5" y="3.5" width="7" height="7" rx="1.5" />
        <rect x="3.5" y="13.5" width="7" height="7" rx="1.5" />
        <rect x="13.5" y="13.5" width="7" height="7" rx="1.5" />
      </Icon>
    ),
  },
  {
    to: '/admin/releases',
    label: 'Releases',
    icon: (
      <Icon>
        <circle cx="12" cy="12" r="8.5" />
        <circle cx="12" cy="12" r="2.5" />
      </Icon>
    ),
  },
  {
    to: '/admin/stats',
    label: 'Stats',
    // Three bars.
    icon: (
      <Icon>
        <path d="M5 20v-8M12 20V4M19 20v-5" />
      </Icon>
    ),
  },
  {
    to: '/admin/friends',
    label: 'Friends',
    icon: (
      <Icon>
        <circle cx="9" cy="8" r="3.5" />
        <path d="M2.5 20c.6-3.6 3.2-5.5 6.5-5.5s5.9 1.9 6.5 5.5" />
        <circle cx="17.5" cy="9" r="2.5" />
        <path d="M17 14.6c2.4.2 4 1.8 4.5 4.4" />
      </Icon>
    ),
  },
  {
    to: '/admin/inbox',
    label: 'Inbox',
    icon: (
      <Icon>
        <path d="M4 6h16v12H4z" />
        <path d="m4 7 8 6 8-6" />
      </Icon>
    ),
  },
  {
    to: '/admin/badges',
    label: 'Badges',
    // A medal on its ribbon.
    icon: (
      <Icon>
        <circle cx="12" cy="14.5" r="5.5" />
        <path d="M8.5 9.8 6 3.5h4.2l1.8 4 1.8-4H18l-2.5 6.3" />
      </Icon>
    ),
  },
  {
    to: '/admin/rules',
    label: 'Rules',
    // Three sliders.
    icon: (
      <Icon>
        <path d="M4 6.5h9M17 6.5h3M4 12h3M11 12h9M4 17.5h10M18 17.5h2" />
        <circle cx="15" cy="6.5" r="2" />
        <circle cx="9" cy="12" r="2" />
        <circle cx="16" cy="17.5" r="2" />
      </Icon>
    ),
  },
]

export default function AdminLayout() {
  const songLoaded = usePlayer((state) => state.index >= 0)
  return (
    <div className="flex min-h-full flex-col md:flex-row">
      {/* Laptop: the menu down the left side. */}
      <aside className="sticky top-0 hidden h-dvh w-56 shrink-0 flex-col border-r border-neutral-800 p-4 md:flex">
        <p className="px-3 pt-2 text-lg font-bold tracking-[0.3em]">MUSIC</p>
        <p className="px-3 text-xs tracking-widest text-neutral-500 uppercase">Admin</p>
        <nav aria-label="Admin sections" className="mt-6 flex flex-col gap-1">
          {SECTIONS.map((section) => (
            <NavLink
              key={section.to}
              to={section.to}
              end={section.end}
              className={({ isActive }) =>
                `flex items-center gap-3 rounded-xl px-3 py-2.5 font-medium ${
                  isActive ? 'bg-neutral-800 text-white' : 'text-neutral-400 hover:bg-neutral-900 hover:text-neutral-100'
                }`
              }
            >
              {section.icon}
              {section.label}
            </NavLink>
          ))}
        </nav>
        <Link to="/" className="mt-auto rounded-xl px-3 py-2.5 text-sm text-neutral-400 hover:text-neutral-100">
          ← Back to the app
        </Link>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Phone: a slim bar on top. */}
        <header className="sticky top-0 z-10 flex items-center justify-between border-b border-neutral-800 bg-neutral-950/90 px-4 py-3 backdrop-blur md:hidden">
          <p className="font-bold tracking-[0.3em]">
            MUSIC <span className="ml-1 text-xs font-medium tracking-widest text-neutral-500 uppercase">Admin</span>
          </p>
          <Link to="/" className="text-sm text-neutral-300 underline underline-offset-4">
            Back to the app
          </Link>
        </header>

        {/* The bottom padding keeps the last row clear of the phone menu. */}
        <main className="mx-auto w-full max-w-3xl flex-1 px-4 pt-5 pb-28 md:px-8 md:pt-8 md:pb-12">
          <Outlet />
          {/* Room for the mini player, which floats over the end of the page while a song is loaded. */}
          {songLoaded && <div aria-hidden="true" className="h-24" />}
        </main>
      </div>

      {/* Phone: the menu along the bottom. */}
      <nav
        aria-label="Admin sections"
        data-bottom-nav=""
        className="fixed inset-x-0 bottom-0 z-10 flex border-t border-neutral-800 bg-neutral-950/95 backdrop-blur md:hidden"
        style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
      >
        {SECTIONS.map((section) => (
          <NavLink
            key={section.to}
            to={section.to}
            end={section.end}
            className={({ isActive }) =>
              `flex flex-1 flex-col items-center gap-1 py-2.5 text-xs font-medium ${
                isActive ? 'text-emerald-400' : 'text-neutral-400'
              }`
            }
          >
            {section.icon}
            {section.label}
          </NavLink>
        ))}
      </nav>
    </div>
  )
}
