import { useEffect, useMemo, useRef } from 'react'
import { BAND_COUNT, type Analysis } from '../../lib/analysis.ts'
import { bassOf, energyOf, follow, highsOf, levelsAt, makeParticles, midsOf, seeded, stepParticles, type Particle, type VisualizerStyle } from '../../lib/visualizer.ts'
import { useFrames } from './useFrames.ts'
import { drawStyle, paint } from './visualizerDraw.ts'

// A visualizer: a canvas that moves with the song. It reads the song's
// analysis file at the moment the song is at (`time` gives that moment in
// seconds), smooths the numbers so that they breathe instead of flicker, and
// draws one of the three styles. Nothing listens to the sound itself.
//
// While `running` it draws before every repaint. Otherwise it shows one still
// picture of the moment the song stands at.

// The canvas never has more pixels than this, however sharp the screen is: a
// visualizer is soft by nature, and a phone should stay cool.
const MOST_PIXELS = 1_300_000
const PARTICLES = 84
// How quickly the drawing follows the music up, and lets go again.
const RISE = 24
const FALL = 6.5

interface Live {
  // The bands as they are drawn, and as the song has them right now.
  levels: Float32Array
  target: Float32Array
  // When the last picture was drawn; 0 before the first.
  last: number
  // Seconds of movement so far.
  clock: number
  // How many canvas pixels make one pixel of the page.
  scale: number
  random: () => number
  particles: Particle[]
}

const startLive = (): Live => ({
  levels: new Float32Array(BAND_COUNT),
  target: new Float32Array(BAND_COUNT),
  last: 0,
  clock: 0,
  scale: 1,
  random: seeded(20261214),
  particles: makeParticles(PARTICLES, seeded(7)),
})

export default function Visualizer({
  analysis,
  style,
  colors,
  time,
  running,
  again,
  className = '',
}: {
  analysis: Analysis
  style: VisualizerStyle
  // Colors as "#rrggbb". Give the same list again while they stay the same.
  colors: readonly string[]
  time: () => number
  running: boolean
  // Draw a new still picture whenever this changes (the song jumped).
  again?: unknown
  className?: string
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  // What goes on from one picture to the next. Made when the first is drawn.
  const kept = useRef<Live | null>(null)
  const painted = useMemo(() => colors.map(paint), [colors])

  const draw = () => {
    const element = canvas.current
    const ctx = element?.getContext('2d')
    if (!element || !ctx) return
    const live = (kept.current ??= startLive())
    const now = performance.now()
    const dt = live.last === 0 ? 0 : Math.min((now - live.last) / 1000, 0.1)
    live.last = now
    levelsAt(analysis, time(), live.target)
    if (running && dt > 0) {
      for (let band = 0; band < BAND_COUNT; band++) live.levels[band] = follow(live.levels[band], live.target[band], dt, RISE, FALL)
      live.clock += dt
      stepParticles(live.particles, dt, energyOf(live.levels), live.random)
    } else if (!running) {
      // A still picture shows the moment itself.
      live.levels.set(live.target)
      live.last = 0
    }
    drawStyle(
      style,
      { ctx, width: element.width, height: element.height, scale: live.scale, colors: painted },
      { levels: live.levels, bass: bassOf(live.levels), mids: midsOf(live.levels), highs: highsOf(live.levels), energy: energyOf(live.levels), clock: live.clock },
      live.particles,
    )
  }
  useFrames(draw, running, [analysis, style, painted, again])

  // The canvas has as many pixels as its box on the page, times the
  // sharpness of the screen (up to the limit above). Changing its size wipes
  // it, so it is drawn again right away.
  const latest = useRef(draw)
  useEffect(() => {
    latest.current = draw
  })
  useEffect(() => {
    const element = canvas.current
    if (!element) return
    const fit = () => {
      const box = element.getBoundingClientRect()
      if (box.width < 1 || box.height < 1) return
      let scale = Math.min(window.devicePixelRatio || 1, 2)
      if (box.width * box.height * scale * scale > MOST_PIXELS) scale = Math.sqrt(MOST_PIXELS / (box.width * box.height))
      const width = Math.max(Math.round(box.width * scale), 1)
      const height = Math.max(Math.round(box.height * scale), 1)
      if (element.width === width && element.height === height) return
      element.width = width
      element.height = height
      ;(kept.current ??= startLive()).scale = scale
      latest.current()
    }
    fit()
    const watcher = new ResizeObserver(fit)
    watcher.observe(element)
    return () => watcher.disconnect()
  }, [])

  return <canvas ref={canvas} aria-hidden="true" data-visualizer={style} className={`pointer-events-none ${className}`} />
}
