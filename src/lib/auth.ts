import { FunctionsHttpError } from '@supabase/supabase-js'
import { supabase } from './supabase.ts'

// The app has no email. Each account still needs a unique "email" inside the
// login system, so one is built from the username. It can never receive mail.
// These three values must match supabase/functions/redeem-invite/index.ts.
export const EMAIL_DOMAIN = 'music.invalid'
export const USERNAME_PATTERN = /^[a-z0-9_]{3,20}$/
export const PASSWORD_MIN = 8
export const PASSWORD_MAX = 72

export function normalizeUsername(value: string): string {
  return value.trim().toLowerCase()
}

// Says what is wrong with a new password, or null when it is fine.
export function passwordProblem(password: string): string | null {
  if (password.length < PASSWORD_MIN) return `Passwords need at least ${PASSWORD_MIN} characters.`
  // The login system keeps at most 72 bytes, and an Arabic letter takes two.
  if (new TextEncoder().encode(password).length > PASSWORD_MAX) return 'That password is too long. Use a shorter one.'
  return null
}

export function usernameToEmail(username: string): string {
  return `${normalizeUsername(username)}@${EMAIL_DOMAIN}`
}

export type RedeemError =
  | 'invite_not_found'
  | 'invite_used'
  | 'invite_expired'
  | 'username_invalid'
  | 'username_taken'
  | 'password_invalid'
  | 'network'
  | 'server_error'

export type RedeemResult =
  | { ok: true; kind: 'invite' | 'reset'; username?: string }
  | { ok: false; error: RedeemError }

const KNOWN_ERRORS: readonly string[] = [
  'invite_not_found',
  'invite_used',
  'invite_expired',
  'username_invalid',
  'username_taken',
  'password_invalid',
]

type RedeemRequest =
  | { action: 'check'; code: string }
  | { action: 'redeem'; code: string; username?: string; password: string }

// Talks to the redeem-invite server function. It never throws: every failure
// comes back as { ok: false, error }.
export async function callRedeem(request: RedeemRequest): Promise<RedeemResult> {
  if (!supabase) return { ok: false, error: 'server_error' }
  try {
    const { data, error } = await supabase.functions.invoke('redeem-invite', { body: request })
    if (error) {
      // The function answered with an error code and a short reason.
      if (error instanceof FunctionsHttpError) {
        const body: unknown = await (error.context as Response).json().catch(() => null)
        const reason =
          body && typeof body === 'object' && 'error' in body ? String((body as { error: unknown }).error) : ''
        return { ok: false, error: KNOWN_ERRORS.includes(reason) ? (reason as RedeemError) : 'server_error' }
      }
      // Anything else means the function could not be reached.
      return { ok: false, error: 'network' }
    }
    const answer = data as { kind?: unknown; username?: unknown } | null
    if (answer?.kind !== 'invite' && answer?.kind !== 'reset') return { ok: false, error: 'server_error' }
    return {
      ok: true,
      kind: answer.kind,
      username: typeof answer.username === 'string' ? answer.username : undefined,
    }
  } catch {
    return { ok: false, error: 'network' }
  }
}

export const REDEEM_MESSAGES: Record<RedeemError, string> = {
  invite_not_found: 'This link is not valid. Check that you copied all of it, or ask for a new one.',
  invite_used: 'This link was already used. If you made your account with it, log in. If not, ask for a new one.',
  invite_expired: 'This link has expired. Ask for a new one.',
  username_invalid: 'Usernames are 3 to 20 characters: small letters, numbers and _ only.',
  username_taken: 'That username is taken. Pick another one.',
  password_invalid: `Passwords need ${PASSWORD_MIN} to ${PASSWORD_MAX} characters.`,
  network: 'Could not reach the server. Check your connection and try again.',
  server_error: 'Something went wrong on the server. Try again in a minute.',
}
