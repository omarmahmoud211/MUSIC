// Which open extras a person was already shown on this device, so that the
// unlock reveal plays once for each. Kept on the device only: on another
// phone the reveal plays again, which does no harm.

const key = (userId: string) => `music.unlocks.${userId}`
// More than anyone will ever unlock; the oldest go first.
const KEEP = 400

export function readSeen(raw: string | null): string[] {
  try {
    const parsed: unknown = JSON.parse(raw ?? '[]')
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : []
  } catch {
    return []
  }
}

export function withSeen(before: readonly string[], ids: readonly string[]): string[] {
  return [...before.filter((id) => !ids.includes(id)), ...ids].slice(-KEEP)
}

// A phone in private mode may refuse to save anything; the app goes on without.
export const unlockSeen = {
  read(userId: string): Set<string> {
    try {
      return new Set(readSeen(localStorage.getItem(key(userId))))
    } catch {
      return new Set()
    }
  },
  add(userId: string, ids: readonly string[]): void {
    try {
      localStorage.setItem(key(userId), JSON.stringify(withSeen(readSeen(localStorage.getItem(key(userId))), ids)))
    } catch {
      // Nothing to do.
    }
  },
}
