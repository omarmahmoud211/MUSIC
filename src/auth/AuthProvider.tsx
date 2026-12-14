import type { Session } from '@supabase/supabase-js'
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { badgeWatch } from '../badges/watch.ts'
import { unlocks } from '../extras/unlocks.ts'
import { usernameToEmail } from '../lib/auth.ts'
import { forgetAnalyses } from '../lib/analysisStore.ts'
import { forgetLibrary } from '../lib/library.ts'
import { forgetLyrics } from '../lib/lyricsStore.ts'
import { forgetAllMediaLinks } from '../lib/media.ts'
import { locks, player } from '../player/app.ts'
import { supabase } from '../lib/supabase.ts'
import { stage } from '../stage/app.ts'
import { AuthContext, type AuthContextValue, type AuthState, type Profile } from './AuthContext.ts'

type ProfileLoad =
  | { userId: string; kind: 'ready'; profile: Profile }
  | { userId: string; kind: 'missing' }
  | { userId: string; kind: 'error'; message: string }

// Keeps track of who is logged in, for the whole app.
export default function AuthProvider({ children }: { children: ReactNode }) {
  // undefined = not known yet, null = nobody is logged in.
  const [session, setSession] = useState<Session | null | undefined>(supabase ? undefined : null)
  const [loaded, setLoaded] = useState<ProfileLoad | null>(null)
  const [reloadCount, setReloadCount] = useState(0)

  // The login library reports the saved session right away (INITIAL_SESSION),
  // then every login, logout and token refresh. The callback only stores the
  // session. Other work happens in the effect below, outside the callback.
  useEffect(() => {
    if (!supabase) return
    const { data } = supabase.auth.onAuthStateChange((_event, next) => {
      setSession(next)
    })
    return () => data.subscription.unsubscribe()
  }, [])

  const userId = session?.user.id ?? null

  // What one account loaded is not kept for the next one.
  // The music stops with the account, too.
  useEffect(() => {
    // Only when somebody was logged in: the moment before the app knows who
    // is there must not throw away what that person had.
    if (!userId) return
    return () => {
      forgetLibrary()
      forgetAllMediaLinks()
      forgetLyrics()
      forgetAnalyses()
      player.stop()
      locks.clear()
      unlocks.clear()
      stage.clear()
      badgeWatch.clear()
    }
  }, [userId])

  useEffect(() => {
    if (!supabase || !userId) return
    let cancelled = false
    supabase
      .from('profiles')
      .select('*')
      .eq('id', userId)
      .maybeSingle()
      .then(({ data, error }) => {
        if (cancelled) return
        if (error) setLoaded({ userId, kind: 'error', message: error.message })
        else if (!data) setLoaded({ userId, kind: 'missing' })
        else setLoaded({ userId, kind: 'ready', profile: data })
      })
    return () => {
      cancelled = true
    }
  }, [userId, reloadCount])

  const state = useMemo<AuthState>(() => {
    if (session === undefined) return { status: 'loading' }
    if (!userId) return { status: 'signed-out' }
    // A profile loaded for an earlier account does not count.
    if (!loaded || loaded.userId !== userId) return { status: 'loading' }
    if (loaded.kind === 'ready') return { status: 'signed-in', profile: loaded.profile }
    if (loaded.kind === 'missing') return { status: 'no-profile' }
    return { status: 'error', message: loaded.message }
  }, [session, userId, loaded])

  const signIn = useCallback(async (username: string, password: string): Promise<string | null> => {
    if (!supabase) return 'This copy of the app was built without its server settings.'
    try {
      const { error } = await supabase.auth.signInWithPassword({ email: usernameToEmail(username), password })
      if (!error) return null
      if (error.code === 'invalid_credentials') return 'Wrong username or password.'
      if (error.status === 429) return 'Too many tries. Wait a minute, then try again.'
      // status 0 or missing means the request never got an answer.
      if (!error.status) return 'Could not reach the server. Check your connection and try again.'
      return 'Could not log in. Try again in a minute.'
    } catch {
      return 'Could not reach the server. Check your connection and try again.'
    }
  }, [])

  const signOut = useCallback(async () => {
    // The music stops first, while the last listen can still be reported.
    player.stop()
    // "local" logs out this device only. The default would log out every device.
    await supabase?.auth.signOut({ scope: 'local' })
  }, [])

  const reloadProfile = useCallback(() => setReloadCount((count) => count + 1), [])

  const value = useMemo<AuthContextValue>(
    () => ({ state, signIn, signOut, reloadProfile }),
    [state, signIn, signOut, reloadProfile],
  )

  return <AuthContext value={value}>{children}</AuthContext>
}
