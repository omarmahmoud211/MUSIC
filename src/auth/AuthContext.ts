import { createContext, useContext } from 'react'
import type { Database } from '../lib/database.types.ts'

export type Profile = Database['public']['Tables']['profiles']['Row']

// What the app knows about the person using it.
//   loading     still finding out
//   signed-out  nobody is logged in
//   signed-in   logged in, with a profile (a member)
//   no-profile  logged in, but the account has no profile, so it has no access
//   error       logged in, but the profile could not be loaded (for example no network)
export type AuthState =
  | { status: 'loading' }
  | { status: 'signed-out' }
  | { status: 'signed-in'; profile: Profile }
  | { status: 'no-profile' }
  | { status: 'error'; message: string }

export interface AuthContextValue {
  state: AuthState
  // Resolves to null on success, or to a message to show the person.
  signIn: (username: string, password: string) => Promise<string | null>
  signOut: () => Promise<void>
  // Loads the profile again (after an edit, or after a failed load).
  reloadProfile: () => void
}

export const AuthContext = createContext<AuthContextValue | null>(null)

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext)
  if (!value) throw new Error('useAuth must be used inside AuthProvider')
  return value
}
