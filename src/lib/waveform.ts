// The waveform of a song as the time bar draws it: a row of thin upright
// bars, each as tall as that stretch of the song is loud. The numbers come
// from the song's analysis file (800 "peaks", see analysis.ts).
//
// This file needs no server and no browser, so the checks can run it.

// How wide one bar is and how much room is between two, in pixels.
export const WAVE_BAR = 3
export const WAVE_GAP = 2
// A silent stretch still shows as a dot this tall (as a share of the height).
export const WAVE_FLOOR = 0.07
const FEWEST = 12

// How many bars fit across a box this many pixels wide.
export function barCount(width: number, peaks: number = 800): number {
  if (!(width > 0)) return 0
  const fit = Math.floor((width + WAVE_GAP) / (WAVE_BAR + WAVE_GAP))
  return Math.min(Math.max(fit, FEWEST), Math.max(peaks, FEWEST))
}

// The heights of `count` bars, each from WAVE_FLOOR to 1. A bar stands for a
// stretch of the song and is as tall as the loudest moment in it. The loudest
// bar of the song is always full height, so a quiet song still has a shape.
export function waveBars(peaks: ArrayLike<number>, count: number): number[] {
  if (count <= 0) return []
  const bars: number[] = []
  let tallest = 0
  for (let bar = 0; bar < count; bar++) {
    const from = Math.floor((bar * peaks.length) / count)
    const to = Math.max(Math.floor(((bar + 1) * peaks.length) / count), from + 1)
    let loudest = 0
    for (let at = from; at < to && at < peaks.length; at++) {
      const peak = Number(peaks[at])
      if (peak > loudest) loudest = peak
    }
    bars.push(loudest)
    if (loudest > tallest) tallest = loudest
  }
  return bars.map((value) => (tallest > 0 ? Math.max(value / tallest, WAVE_FLOOR) : WAVE_FLOOR))
}

// Where bar number `bar` starts, in pixels from the left, when `count` bars
// are spread evenly over `width` pixels (the first touches the left edge, the
// last the right edge).
export function barLeft(bar: number, count: number, width: number): number {
  if (count <= 1) return 0
  return (bar * (width - WAVE_BAR)) / (count - 1)
}
