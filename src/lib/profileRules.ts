// A person's own name and avatar: what there is to choose from. Nothing here
// touches the screen or the server, so it can be checked on its own.

export const NAME_MAX = 40

// The faces to choose from. Each has a name, for people who use a screen reader.
export const AVATAR_EMOJI: readonly { emoji: string; name: string }[] = [
  { emoji: '🎧', name: 'Headphones' },
  { emoji: '🎤', name: 'Microphone' },
  { emoji: '🎸', name: 'Guitar' },
  { emoji: '🎹', name: 'Piano' },
  { emoji: '🥁', name: 'Drum' },
  { emoji: '🎷', name: 'Saxophone' },
  { emoji: '🎺', name: 'Trumpet' },
  { emoji: '🎻', name: 'Violin' },
  { emoji: '📻', name: 'Radio' },
  { emoji: '💿', name: 'Disc' },
  { emoji: '🔥', name: 'Fire' },
  { emoji: '⚡', name: 'Lightning' },
  { emoji: '🌙', name: 'Moon' },
  { emoji: '⭐', name: 'Star' },
  { emoji: '🌊', name: 'Wave' },
  { emoji: '🌵', name: 'Cactus' },
  { emoji: '🦊', name: 'Fox' },
  { emoji: '🐺', name: 'Wolf' },
  { emoji: '🦁', name: 'Lion' },
  { emoji: '🐼', name: 'Panda' },
  { emoji: '🦉', name: 'Owl' },
  { emoji: '🐙', name: 'Octopus' },
  { emoji: '👽', name: 'Alien' },
  { emoji: '👻', name: 'Ghost' },
]

// The colors behind the face.
export const AVATAR_COLORS: readonly { color: string; name: string }[] = [
  { color: '#7c3aed', name: 'Violet' },
  { color: '#4f46e5', name: 'Indigo' },
  { color: '#0284c7', name: 'Blue' },
  { color: '#0d9488', name: 'Teal' },
  { color: '#16a34a', name: 'Green' },
  { color: '#ca8a04', name: 'Gold' },
  { color: '#ea580c', name: 'Orange' },
  { color: '#e11d48', name: 'Red' },
  { color: '#c026d3', name: 'Pink' },
  { color: '#525252', name: 'Graphite' },
]

// What is wrong with a name, in words for the person, or null when it is fine.
// (The database checks the same.)
export function nameProblem(name: string): string | null {
  const tidy = name.trim()
  if (tidy === '') return 'Type the name friends should see.'
  if ([...tidy].length > NAME_MAX) return `That name is too long. Keep it to ${NAME_MAX} letters.`
  return null
}
