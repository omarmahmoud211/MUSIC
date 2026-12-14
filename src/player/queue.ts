// The order songs are played in. Nothing here touches sound or the server, so
// it can be checked on its own.
//
// The queue is a list of songs in release order. The play order is a list of
// places in that queue: 0, 1, 2... normally, mixed up when shuffle is on.

export type Repeat = 'off' | 'all' | 'one'

export const REPEATS: readonly Repeat[] = ['off', 'all', 'one']

// The repeat setting after one more press of the repeat button.
export function nextRepeat(repeat: Repeat): Repeat {
  return REPEATS[(REPEATS.indexOf(repeat) + 1) % REPEATS.length]
}

// The play order for a queue of `length` songs.
//
// With shuffle, the song at `first` (the one playing, or the one tapped) comes
// first and the others follow in a mixed-up order. `random` gives numbers from
// 0 up to (not including) 1, like Math.random.
export function playOrder(length: number, shuffle: boolean, first: number = 0, random: () => number = Math.random): number[] {
  const order = Array.from({ length }, (_, place) => place)
  if (!shuffle || length < 2) return order
  const rest = order.filter((place) => place !== first)
  for (let i = rest.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[rest[i], rest[j]] = [rest[j], rest[i]]
  }
  return first >= 0 && first < length ? [first, ...rest] : rest
}

// The place in the queue that plays after `current`, or null when the music
// stops there.
//
// byItself: the song ended (true), or the listener pressed Next (false). With
// "repeat one" a song that ends plays again, but Next still moves on.
export function following(order: readonly number[], current: number, repeat: Repeat, byItself: boolean): number | null {
  if (order.length === 0) return null
  if (byItself && repeat === 'one') return current
  const at = order.indexOf(current)
  if (at === -1) return order[0]
  if (at + 1 < order.length) return order[at + 1]
  return repeat === 'off' ? null : order[0]
}

// The place in the queue that Previous goes to, or null when there is none
// (the first song with repeat off: it simply starts again).
export function preceding(order: readonly number[], current: number, repeat: Repeat): number | null {
  if (order.length === 0) return null
  const at = order.indexOf(current)
  if (at === -1) return order[0]
  if (at > 0) return order[at - 1]
  return repeat === 'off' ? null : order[order.length - 1]
}

// The songs still to come after `current`, in the order they will play
// (without going round again).
export function upNext(order: readonly number[], current: number): number[] {
  const at = order.indexOf(current)
  return at === -1 ? [...order] : order.slice(at + 1)
}
