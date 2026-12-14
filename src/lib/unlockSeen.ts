// What a person was already shown on this device, so that each unlock reveal
// and each badge pop plays once. Kept on the device only: on another phone
// they play again, which does no harm.

// More than anyone will ever collect; the oldest go first.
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

export interface Seen {
  read(userId: string): Set<string>
  add(userId: string, ids: readonly string[]): void
}

// One list per person under a name of its own. A phone in private mode may
// refuse to save anything; the app goes on without.
function seenOnDevice(name: string): Seen {
  const key = (userId: string) => `music.${name}.${userId}`
  return {
    read(userId) {
      try {
        return new Set(readSeen(localStorage.getItem(key(userId))))
      } catch {
        return new Set()
      }
    },
    add(userId, ids) {
      try {
        localStorage.setItem(key(userId), JSON.stringify(withSeen(readSeen(localStorage.getItem(key(userId))), ids)))
      } catch {
        // Nothing to do.
      }
    },
  }
}

// The open extras a person was shown the unlock reveal of.
export const unlockSeen = seenOnDevice('unlocks')
// The badges a person was shown the pop of.
export const badgeSeen = seenOnDevice('badges')
