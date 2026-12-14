import { BAND_COUNT, FRAMES_PER_SECOND, type Analysis } from './analysis.ts'
import { contrast, type Theme } from './theme.ts'

// What the visualizers move to. Nothing listens to the music while it plays
// (see analysis.ts): every visual reads the song's analysis file at the
// moment the song is at. This file turns that into numbers a drawing can use:
// how strong each band of pitch is right now, how much bass there is, which
// style suits a song, and which colors to paint with.
//
// This file needs no server and no browser, so the checks can run it.

export type VisualizerStyle = 'glow' | 'bars' | 'particles'
// What a song is set to: one of the styles, or "pick for me".
export type VisualizerSetting = 'auto' | VisualizerStyle

export const VISUALIZER_STYLES: readonly { value: VisualizerSetting; label: string; says: string }[] = [
  { value: 'auto', label: 'Auto', says: 'The app picks from the sound of the song: Particles for a calm one, Glow when the bass leads, Bars for the rest.' },
  { value: 'glow', label: 'Glow', says: 'Soft clouds of color that swell with the bass.' },
  { value: 'bars', label: 'Bars', says: 'Sixteen bars that rise with the music, low notes on the left and high notes on the right.' },
  { value: 'particles', label: 'Particles', says: 'Specks of light that drift faster as the song gets louder.' },
]

export function styleLabel(style: VisualizerSetting): string {
  return VISUALIZER_STYLES.find((entry) => entry.value === style)?.label ?? style
}

export function isSetting(value: unknown): value is VisualizerSetting {
  return VISUALIZER_STYLES.some((entry) => entry.value === value)
}

// How many moments the analysis has: twenty for every second of the song.
export function frameCount(analysis: Pick<Analysis, 'levels'>): number {
  return Math.floor(analysis.levels.length / BAND_COUNT)
}

// How strong each of the 16 bands is at `seconds` into the song, from 0 to 1,
// low notes first. Between two saved moments the values glide from one to
// the next. The answer is written into `into` (so nothing new is made sixty
// times a second) and returned.
export function levelsAt(analysis: Pick<Analysis, 'levels'>, seconds: number, into: Float32Array = new Float32Array(BAND_COUNT)): Float32Array {
  const frames = frameCount(analysis)
  if (frames === 0 || !Number.isFinite(seconds)) return into.fill(0)
  const place = Math.min(Math.max(seconds * FRAMES_PER_SECOND, 0), frames - 1)
  const frame = Math.floor(place)
  const next = Math.min(frame + 1, frames - 1)
  const glide = place - frame
  for (let band = 0; band < BAND_COUNT; band++) {
    const from = analysis.levels[frame * BAND_COUNT + band]
    const to = analysis.levels[next * BAND_COUNT + band]
    into[band] = (from + (to - from) * glide) / 255
  }
  return into
}

// The bands in three groups: the low notes, the middle, the high notes.
const BASS_END = 4
const MIDS_END = 10

const mean = (levels: ArrayLike<number>, from: number, to: number): number => {
  let sum = 0
  for (let band = from; band < to; band++) sum += levels[band]
  return to > from ? sum / (to - from) : 0
}

export const bassOf = (levels: ArrayLike<number>): number => mean(levels, 0, BASS_END)
export const midsOf = (levels: ArrayLike<number>): number => mean(levels, BASS_END, MIDS_END)
export const highsOf = (levels: ArrayLike<number>): number => mean(levels, MIDS_END, BAND_COUNT)
export const energyOf = (levels: ArrayLike<number>): number => mean(levels, 0, BAND_COUNT)

// Moves a value toward where it should be, quickly on the way up and slowly
// on the way down (or however `rise` and `fall` say: both are "how much of
// the way per second", roughly). This is what makes a jumpy list of numbers
// look like something that breathes.
export function follow(current: number, target: number, dt: number, rise: number, fall: number): number {
  if (!(dt > 0)) return current
  const speed = target > current ? rise : fall
  return current + (target - current) * (1 - Math.exp(-dt * speed))
}

// A song below this average strength counts as calm.
export const CALM_BELOW = 0.42
// The bass leads when it is this many times as strong as the high notes.
export const BASS_LEADS = 1.3

const picked = new WeakMap<object, VisualizerStyle>()

// The style Auto gives a song, from its sound as a whole: Particles for a
// calm song, Glow when the bass leads, Bars for the rest. The same song
// always gets the same answer.
export function autoStyle(analysis: Pick<Analysis, 'levels'>): VisualizerStyle {
  const known = picked.get(analysis)
  if (known) return known
  const frames = frameCount(analysis)
  let bass = 0
  let highs = 0
  let all = 0
  let looked = 0
  // Every fifth moment (four a second) says enough about a whole song.
  for (let frame = 0; frame < frames; frame += 5) {
    const levels = analysis.levels.subarray(frame * BAND_COUNT, (frame + 1) * BAND_COUNT)
    bass += bassOf(levels)
    highs += highsOf(levels)
    all += energyOf(levels)
    looked += 1
  }
  const style: VisualizerStyle = looked === 0 || all / looked / 255 < CALM_BELOW ? 'particles' : bass > highs * BASS_LEADS ? 'glow' : 'bars'
  picked.set(analysis, style)
  return style
}

// The style a song is drawn with: its own setting, or Auto's pick.
export function styleFor(setting: VisualizerSetting, analysis: Pick<Analysis, 'levels'>): VisualizerStyle {
  return setting === 'auto' ? autoStyle(analysis) : setting
}

// Where the loudest stretch of `seconds` begins, in seconds into the song.
// The song editor plays its silent preview from there.
export function loudestStart(analysis: Pick<Analysis, 'levels'>, seconds: number): number {
  const frames = frameCount(analysis)
  const span = Math.min(Math.max(Math.round(seconds * FRAMES_PER_SECOND), 1), frames)
  if (frames === 0) return 0
  const strength = new Float32Array(frames)
  for (let frame = 0; frame < frames; frame++) strength[frame] = energyOf(analysis.levels.subarray(frame * BAND_COUNT, (frame + 1) * BAND_COUNT))
  let sum = 0
  for (let frame = 0; frame < span; frame++) sum += strength[frame]
  let best = sum
  let start = 0
  for (let frame = span; frame < frames; frame++) {
    sum += strength[frame] - strength[frame - span]
    if (sum > best) {
      best = sum
      start = frame - span + 1
    }
  }
  return start / FRAMES_PER_SECOND
}

// --- Colors -------------------------------------------------------------------

// A color has to stand out this much from the backdrop to be painted with.
export const VISIBLE = 2
const MOST_COLORS = 4

// The colors a visualizer paints with: the accent first, then the colors of
// the cover that can be seen against the backdrop. There are always at least
// two, so nothing is ever one flat color.
export function visualizerColors(theme: Pick<Theme, 'accent' | 'deep' | 'muted' | 'text'>, palette: readonly string[] | null): string[] {
  const colors: string[] = []
  const add = (color: string) => {
    const tidy = color.toLowerCase()
    if (!colors.includes(tidy)) colors.push(tidy)
  }
  add(theme.accent)
  for (const color of palette ?? []) if (colors.length < MOST_COLORS && contrast(color, theme.deep) >= VISIBLE) add(color)
  if (colors.length < 2) add(theme.muted)
  if (colors.length < 2) add(theme.text)
  return colors
}

// --- Particles ----------------------------------------------------------------

export interface Particle {
  // Where it is, as shares of the width and the height (0,0 is the top left).
  x: number
  y: number
  // How big and how quick it is among the others, from 0 to 1.
  size: number
  pace: number
  // Where it is in its side-to-side sway.
  sway: number
  // Which of the colors it wears (a whole number; the drawing wraps it).
  color: number
}

// Numbers from 0 up to 1 that are the same on every run for the same seed.
export function seeded(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state)
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296
  }
}

export function makeParticles(count: number, random: () => number = Math.random): Particle[] {
  return Array.from({ length: Math.max(Math.floor(count), 0) }, () => ({
    x: random(),
    y: random(),
    size: random(),
    pace: 0.35 + random() * 0.65,
    sway: random() * Math.PI * 2,
    color: Math.floor(random() * 1000),
  }))
}

// How far up the screen the quickest particle climbs in a second, as a share
// of the height: in silence, and with everything at full strength.
export const DRIFT_SLOW = 0.012
export const DRIFT_FAST = 0.3

// Moves every particle on by `dt` seconds. They climb, faster the stronger
// the music is, and one that leaves at the top comes back in at the bottom
// somewhere else.
export function stepParticles(particles: Particle[], dt: number, energy: number, random: () => number = Math.random): void {
  if (!(dt > 0)) return
  const strength = Math.min(Math.max(energy, 0), 1)
  const climb = DRIFT_SLOW + (DRIFT_FAST - DRIFT_SLOW) * strength * strength
  for (const particle of particles) {
    particle.y -= climb * particle.pace * dt
    particle.sway += dt * (0.4 + particle.pace)
    if (particle.y < -0.04) {
      particle.y = 1.04
      particle.x = random()
    }
  }
}
