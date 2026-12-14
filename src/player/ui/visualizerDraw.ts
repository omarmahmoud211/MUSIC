import { BAND_COUNT } from '../../lib/analysis.ts'
import { hexToRgb } from '../../lib/color.ts'
import type { Particle, VisualizerStyle } from '../../lib/visualizer.ts'

// The three visualizers, drawn onto a canvas. Each gets the same things: how
// strong the music is right now (already smoothed, see Visualizer.tsx), the
// colors to paint with, and a clock for the slow movement that goes on
// whatever the music does.

export interface Scene {
  ctx: CanvasRenderingContext2D
  // The size of the canvas in its own pixels.
  width: number
  height: number
  // How many canvas pixels make one pixel of the page.
  scale: number
  // The colors as "r g b", ready for rgb(... / alpha).
  colors: string[]
}

export interface Motion {
  // The 16 bands, low notes first, each from 0 to 1.
  levels: Float32Array
  bass: number
  mids: number
  highs: number
  energy: number
  // Seconds that only ever go up, for the slow drift.
  clock: number
}

// "#1d3557" as "29 53 87".
export const paint = (hex: string): string => hexToRgb(hex).join(' ')

const colorAt = (scene: Scene, index: number): string => scene.colors[((index % scene.colors.length) + scene.colors.length) % scene.colors.length]

// Glow: four soft clouds of color that wander slowly. The first swells with
// the bass, the others with the middle, the high notes and the song as a whole.
function drawGlow(scene: Scene, motion: Motion): void {
  const { ctx, width, height } = scene
  const reach = Math.max(width, height)
  const drivers = [motion.bass, motion.mids, motion.highs, motion.energy]
  for (let cloud = 0; cloud < drivers.length; cloud++) {
    const push = drivers[cloud]
    const turn = motion.clock * (0.05 + cloud * 0.013) + cloud * 2.4
    const x = width * (0.5 + 0.36 * Math.cos(turn))
    const y = height * (0.45 + 0.32 * Math.sin(turn * 0.8 + cloud))
    const radius = reach * (0.26 + 0.3 * push * push + 0.03 * Math.sin(motion.clock * 0.6 + cloud))
    const color = colorAt(scene, cloud)
    const strength = 0.12 + 0.56 * push ** 1.6
    const cloudPaint = ctx.createRadialGradient(x, y, 0, x, y, radius)
    cloudPaint.addColorStop(0, `rgb(${color} / ${strength})`)
    cloudPaint.addColorStop(0.45, `rgb(${color} / ${strength * 0.42})`)
    cloudPaint.addColorStop(1, `rgb(${color} / 0)`)
    ctx.fillStyle = cloudPaint
    ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2)
  }
}

// Bars: the 16 bands side by side along the foot of the screen, low notes on
// the left. They stay below the middle of the screen and are see-through, so
// the words and buttons in front of them stay easy to read.
function drawBars(scene: Scene, motion: Motion): void {
  const { ctx, width, height, scale } = scene
  const slot = width / BAND_COUNT
  const bar = slot * 0.62
  const round = Math.min(bar / 2, 10 * scale)
  const tallest = height * 0.46
  for (let band = 0; band < BAND_COUNT; band++) {
    const level = motion.levels[band]
    const tall = Math.max(tallest * level ** 1.35, round * 2)
    const x = band * slot + (slot - bar) / 2
    const y = height - tall
    // The colors run across the bars, one after the other.
    const color = colorAt(scene, Math.floor((band * scene.colors.length) / BAND_COUNT))
    const barPaint = ctx.createLinearGradient(0, y, 0, height)
    barPaint.addColorStop(0, `rgb(${color} / ${0.1 + 0.34 * level})`)
    barPaint.addColorStop(1, `rgb(${color} / 0.03)`)
    ctx.fillStyle = barPaint
    ctx.beginPath()
    ctx.moveTo(x, height)
    ctx.lineTo(x, y + round)
    ctx.arcTo(x, y, x + round, y, round)
    ctx.lineTo(x + bar - round, y)
    ctx.arcTo(x + bar, y, x + bar, y + round, round)
    ctx.lineTo(x + bar, height)
    ctx.closePath()
    ctx.fill()
  }
}

// One speck of light in a color: a bright middle that melts into nothing.
// Painted once per color and stamped from then on, which costs a phone far
// less than painting a soft edge eighty times for every picture.
const SPECK = 64
// How many times the bright middle the whole soft speck is across.
const SPREAD = 4.5
const specks = new Map<string, HTMLCanvasElement>()

function speckOf(color: string): HTMLCanvasElement {
  const known = specks.get(color)
  if (known) return known
  const stamp = document.createElement('canvas')
  stamp.width = SPECK
  stamp.height = SPECK
  const ctx = stamp.getContext('2d')
  if (ctx) {
    const middle = SPECK / 2
    const light = ctx.createRadialGradient(middle, middle, 0, middle, middle, middle)
    light.addColorStop(0, `rgb(${color} / 1)`)
    light.addColorStop(0.16, `rgb(${color} / 0.85)`)
    light.addColorStop(0.3, `rgb(${color} / 0.26)`)
    light.addColorStop(0.62, `rgb(${color} / 0.07)`)
    light.addColorStop(1, `rgb(${color} / 0)`)
    ctx.fillStyle = light
    ctx.fillRect(0, 0, SPECK, SPECK)
  }
  specks.set(color, stamp)
  return stamp
}

// Particles: specks of light that climb the screen. How fast they climb is
// decided where they are moved (stepParticles); here they are only drawn,
// bigger and brighter when the high notes ring.
function drawParticles(scene: Scene, motion: Motion, particles: readonly Particle[]): void {
  const { ctx, width, height, scale } = scene
  for (const particle of particles) {
    const x = particle.x * width + Math.sin(particle.sway) * 14 * scale * (0.4 + particle.size)
    const y = particle.y * height
    const radius = scale * (0.8 + 1.9 * particle.size) * (1 + 0.6 * motion.highs) * SPREAD
    ctx.globalAlpha = Math.min(0.2 + 0.5 * particle.size * (0.35 + 0.65 * motion.energy) + 0.2 * motion.highs, 0.9)
    ctx.drawImage(speckOf(colorAt(scene, particle.color)), x - radius, y - radius, radius * 2, radius * 2)
  }
  ctx.globalAlpha = 1
}

// Wipes the canvas and draws one picture of a style.
export function drawStyle(style: VisualizerStyle, scene: Scene, motion: Motion, particles: readonly Particle[]): void {
  scene.ctx.clearRect(0, 0, scene.width, scene.height)
  if (style === 'glow') drawGlow(scene, motion)
  else if (style === 'bars') drawBars(scene, motion)
  else drawParticles(scene, motion, particles)
}
