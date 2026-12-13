// Shared by the checks in this folder: talks to the real project the way the
// app does, with the public key only.

import { createClient } from '@supabase/supabase-js'
import { EMAIL_DOMAIN } from './sql.mjs'

export const url = process.env.VITE_SUPABASE_URL
export const key = process.env.VITE_SUPABASE_PUBLISHABLE_KEY
if (!url || !key) {
  console.error('Missing VITE_SUPABASE_URL or VITE_SUPABASE_PUBLISHABLE_KEY (they live in .env.local).')
  process.exit(1)
}

// A fresh client that keeps nothing between runs, like a browser with no saved login.
export const newClient = () => createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })

// Calls a server function and returns { status, body } whether it worked or not.
export async function call(client, name, body) {
  const { data, error } = await client.functions.invoke(name, { body })
  if (!error) return { status: 200, body: data }
  const response = error.context
  if (response && typeof response.json === 'function') {
    return { status: response.status, body: await response.json().catch(() => null) }
  }
  return { status: 0, body: { error: String(error.message ?? error) } }
}

export const redeem = (client, body) => call(client, 'redeem-invite', body)

// Logs a throwaway account in and returns its client and id.
export async function logIn(username, password) {
  const client = newClient()
  const { data, error } = await client.auth.signInWithPassword({ email: `${username}@${EMAIL_DOMAIN}`, password })
  if (error) throw new Error(`Could not log in as ${username}: ${error.message}`)
  return { client, id: data.user.id }
}

// Collects results and prints them. finish() ends the program with the right exit code.
export function reporter() {
  const results = []
  return {
    check(name, passed, detail = '') {
      results.push(Boolean(passed))
      const note = passed || !detail ? '' : `  ->  ${String(detail).replace(/\s+/g, ' ').slice(0, 400)}`
      console.log(`${passed ? 'ok  ' : 'FAIL'} ${name}${note}`)
    },
    finish() {
      const failed = results.filter((passed) => !passed).length
      console.log(`\n${results.length - failed} of ${results.length} checks passed`)
      process.exit(failed ? 1 : 0)
    },
  }
}
