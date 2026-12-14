import { useState } from 'react'
import { useAuth, type Profile } from '../auth/AuthContext.ts'
import InstallGuide from '../components/InstallGuide.tsx'
import ProfileForm from '../components/ProfileForm.tsx'
import { usePageTheme } from '../components/usePageTheme.ts'
import { installStore } from '../lib/install.ts'
import { DEFAULT_THEME } from '../lib/theme.ts'

// The first thing a new friend sees after logging in, once: they choose the
// name and the face their friends will see, then get the install guide.
//
// The name and avatar are saved before the guide shows, so closing the app on
// the guide does not bring all of this back.

type Step = { name: 'you' } | { name: 'install'; called: string } | { name: 'opening' }

export default function Onboarding({ profile }: { profile: Profile }) {
  usePageTheme(DEFAULT_THEME)
  const { reloadProfile, signOut } = useAuth()
  const [step, setStep] = useState<Step>({ name: 'you' })

  const open = () => {
    setStep({ name: 'opening' })
    // The profile now says onboarding is done, and the app opens.
    reloadProfile()
  }

  return (
    <div className="relative min-h-full text-ink">
      {/* The same light from above as on every listener screen. */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-[38rem]"
        style={{ background: 'radial-gradient(120% 100% at 50% 0%, var(--page) 0%, var(--page) 22%, var(--page-deep) 100%)' }}
      />
      <main className="relative mx-auto flex min-h-full max-w-md flex-col gap-8 px-5 pt-[max(1.25rem,env(safe-area-inset-top))] pb-10">
        <p className="text-lg font-bold tracking-[0.3em]">MUSIC</p>

        {step.name === 'you' && (
          <>
            <header className="flex flex-col gap-2">
              <h1 className="text-3xl font-extrabold tracking-tight">Welcome in</h1>
              <p className="text-muted">Pick the name and the face your friends will see. You can change both later, from the menu under your picture.</p>
            </header>
            <ProfileForm
              profile={profile}
              action="Continue"
              onSaved={(saved) => {
                // Where the app is installed already there is nothing left to show.
                if (installStore.getState().way === 'installed') open()
                else setStep({ name: 'install', called: saved.display_name })
              }}
            >
              <button type="button" onClick={() => void signOut()} className="text-sm text-muted underline underline-offset-4">
                Log out
              </button>
            </ProfileForm>
          </>
        )}

        {step.name === 'install' && (
          <section aria-labelledby="install-heading" className="flex flex-col gap-7">
            <header className="flex flex-col gap-2">
              <h1 id="install-heading" className="text-3xl font-extrabold tracking-tight">
                Keep MUSIC one tap away
              </h1>
              <p className="text-muted" dir="auto">
                Nice to meet you, {step.called}. One last thing before the music.
              </p>
            </header>
            <InstallGuide onDone={open} />
          </section>
        )}

        {step.name === 'opening' && <p className="text-muted">Opening MUSIC…</p>}
      </main>
    </div>
  )
}
