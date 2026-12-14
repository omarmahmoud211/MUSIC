// The drop-off map of a song: how often each 1% of it was heard, and where
// listens stopped. The database adds the listens up (see the listen_dropoff
// function); this file turns those numbers into what the chart draws and
// what the words around it say.
//
// This file needs no server and no browser, so the checks can run it.

export const PARTS = 100

export interface Dropoff {
  // One number per 1% of the song: how often that part was heard.
  heard: number[]
  // One number per 1% of the song: how many listens stopped inside it.
  exits: number[]
  listens: number
  finished: number
}

// A list of exactly 100 whole numbers, none below zero, whatever came in.
export function hundred(values: readonly unknown[] | null | undefined): number[] {
  return Array.from({ length: PARTS }, (_, part) => {
    const value = Number(values?.[part])
    return Number.isFinite(value) && value > 0 ? Math.round(value) : 0
  })
}

// "1:12": the moment in the song where a part begins (part 100 is the end).
// When the length of the song is not known, the part itself: "40%".
export function clockAt(part: number, durationMs: number): string {
  if (!(durationMs > 0)) return `${Math.min(Math.max(Math.round(part), 0), PARTS)}%`
  const seconds = Math.floor((Math.min(Math.max(part, 0), PARTS) / PARTS) * Math.max(durationMs, 0) / 1000)
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

// The numbers along the side of the chart: from 0 up to a round number that
// is at least the highest value, in two to four even steps.
export function sideNumbers(highest: number): number[] {
  const top = Math.max(Math.ceil(highest), 1)
  if (top <= 4) return Array.from({ length: top + 1 }, (_, step) => step)
  const rough = top / 4
  const size = 10 ** Math.floor(Math.log10(rough))
  const step = [1, 2, 5, 10].map((times) => times * size).find((candidate) => candidate >= rough) ?? 10 * size
  const steps = Math.ceil(top / step)
  return Array.from({ length: steps + 1 }, (_, index) => index * step)
}

// The outline of the chart as an SVG path, in a box 100 wide and `height`
// high: one flat step per part, as high as that part was heard.
export function outline(heard: readonly number[], top: number, height: number): string {
  const y = (value: number) => round(height - (Math.min(value, top) / Math.max(top, 1)) * height)
  let path = `M0 ${y(heard[0] ?? 0)}`
  for (let part = 0; part < PARTS; part++) {
    const level = y(heard[part] ?? 0)
    if (part > 0 && level !== y(heard[part - 1] ?? 0)) path += `V${level}`
    path += `H${part + 1}`
  }
  return path
}

// The same outline, closed along the bottom, to fill the area under it.
export function filled(heard: readonly number[], top: number, height: number): string {
  return `${outline(heard, top, height)}V${height}H0Z`
}

const round = (value: number) => Math.round(value * 100) / 100

// Which part a spot across the chart falls in: 0 to 99.
export function partAt(x: number, width: number): number {
  if (!(width > 0)) return 0
  return Math.min(Math.max(Math.floor((x / width) * PARTS), 0), PARTS - 1)
}

export interface Stop {
  // The part the listens stopped in: 0 to 99.
  part: number
  count: number
}

// Every part where a listen stopped, in song order.
export function stopsOf(exits: readonly number[]): Stop[] {
  return exits.flatMap((count, part) => (count > 0 ? [{ part, count }] : []))
}

// The part where the most listens stopped (the earliest, when several tie),
// or null when none stopped anywhere.
export function worstStop(exits: readonly number[]): Stop | null {
  let worst: Stop | null = null
  for (const stop of stopsOf(exits)) if (!worst || stop.count > worst.count) worst = stop
  return worst
}

export interface Stretch {
  // Where the stretch begins and ends: 0 to 100.
  from: number
  to: number
  // How often its parts were heard, on average, to one decimal.
  heard: number
  stops: number
}

// The song in ten stretches of 10%, for the table under the chart.
export function stretches(map: Pick<Dropoff, 'heard' | 'exits'>): Stretch[] {
  return Array.from({ length: 10 }, (_, index) => {
    const from = index * 10
    const heard = map.heard.slice(from, from + 10)
    return {
      from,
      to: from + 10,
      heard: Math.round((heard.reduce((sum, value) => sum + value, 0) / 10) * 10) / 10,
      stops: map.exits.slice(from, from + 10).reduce((sum, value) => sum + value, 0),
    }
  })
}

// What the map says, in a sentence or two.
export function dropoffSummary(map: Dropoff, durationMs: number): string {
  if (map.listens === 0) return 'Nobody has started this song yet.'
  const listens = map.listens === 1 ? '1 listen' : `${map.listens} listens`
  const stopped = map.exits.reduce((sum, value) => sum + value, 0)
  const ended = map.finished === map.listens ? (map.listens === 1 ? 'It played to the end.' : 'All of them played to the end.') : `${map.finished} played to the end, ${stopped} stopped before it.`
  const worst = worstStop(map.exits)
  const where = worst && worst.count > 1 ? ` Most stops, ${worst.count}, were around ${clockAt(worst.part, durationMs)}.` : ''
  return `${listens}. ${ended}${where}`
}
