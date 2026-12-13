// Turns the server's error answers into sentences for the screen.

export const NO_SERVER = 'This copy of the app was built without its server settings.'
export const NO_ANSWER = 'Could not reach the server. Check your connection and try again.'

const NEVER_ARRIVED = /fetch|network|load failed/i

// The server's own words come without a full stop.
const sentence = (text: string) => (/[.!?…]$/.test(text.trim()) ? text.trim() : `${text.trim()}.`)

// A database error. `doing` finishes the sentence "Could not ...".
export function explain(error: { message: string; code?: string }, doing: string): Error {
  // PostgREST answers with an empty code when the request never arrived.
  if (!error.code && NEVER_ARRIVED.test(error.message)) return new Error(NO_ANSWER)
  // No row came back: the row is gone, or the database refused (admin only).
  if (error.code === 'PGRST116') return new Error(`Could not ${doing}. It no longer exists, or only the admin may do this.`)
  // The database's own refusal for anyone but the admin.
  if (error.code === '42501') return new Error(`Could not ${doing}. Only the admin may do this.`)
  return new Error(`Could not ${doing}. ${sentence(error.message)}`)
}

// A file storage error.
export function explainStorage(error: { message: string }, doing: string): Error {
  if (NEVER_ARRIVED.test(error.message)) return new Error(NO_ANSWER)
  if (/row-level security|not authorized|unauthorized/i.test(error.message)) return new Error(`Could not ${doing}. Only the admin may do this.`)
  if (/maximum allowed size|too large/i.test(error.message)) return new Error(`Could not ${doing}. The file is too big.`)
  return new Error(`Could not ${doing}. ${sentence(error.message)}`)
}

export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : 'Something went wrong. Try again.'
}
