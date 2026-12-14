// The small rules for reactions, kept apart from the server so that they can
// be checked by themselves. A reaction is one emoji a person left at one
// moment of a song.

export interface Reaction {
  id: string
  userId: string
  // Who left it, as the screens show them.
  name: string
  tMs: number
  emoji: string
}

// Where a reaction stands along the waveform, from 0 to 1.
export function reactionPlace(tMs: number, durationSeconds: number): number {
  if (!(durationSeconds > 0)) return 0
  return Math.min(Math.max(tMs / 1000 / durationSeconds, 0), 1)
}

// The reactions playback has just passed: those between the last look and
// this one. A jump (a seek, a new song, a long pause of the page) passes
// nothing.
export const PASS_SECONDS = 1.5
export function passed(reactions: readonly Reaction[], fromSeconds: number, toSeconds: number): Reaction[] {
  if (!(toSeconds > fromSeconds) || toSeconds - fromSeconds > PASS_SECONDS) return []
  return reactions.filter((reaction) => reaction.tMs / 1000 > fromSeconds && reaction.tMs / 1000 <= toSeconds)
}

// How many reactions a person has left on the song.
export function leftBy(reactions: readonly Reaction[], userId: string): number {
  return reactions.filter((reaction) => reaction.userId === userId).length
}

// What the row of emoji says under itself.
export function reactionLine(left: number, limit: number): string {
  if (limit <= 0) return 'Reactions are off.'
  const rest = Math.max(limit - left, 0)
  if (rest === 0) return `You have left all ${limit} of your reactions on this song.`
  if (left === 0) return 'Tap one to leave it at this moment of the song.'
  return `${rest} more to leave on this song.`
}
