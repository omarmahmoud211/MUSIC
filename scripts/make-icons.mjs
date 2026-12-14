// Draws the app's icon and writes it in every size the app needs.
//
// The icon: five bars of brushed metal on black, tall at the sides and short
// in the middle. They read as the letter M and as the bars of a sound meter.
// It is drawn with plain arithmetic, so nothing has to be installed.
//
// Run it with:   node scripts/make-icons.mjs
// It writes public/favicon.svg and the PNG files in public/icons.

import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { crc32, deflateSync } from 'node:zlib'

const out = resolve(process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), '../public'))

// --- The drawing, on a square that is 512 wide ---------------------------------------
const SIZE = 512
const BAR_WIDTH = 56
const GAP = 28
const HEIGHTS = [300, 206, 124, 206, 300]
const FOOT = 406
const LEFT = (SIZE - (HEIGHTS.length * BAR_WIDTH + (HEIGHTS.length - 1) * GAP)) / 2
const BARS = HEIGHTS.map((height, index) => ({ x: LEFT + index * (BAR_WIDTH + GAP), y: FOOT - height, width: BAR_WIDTH, height }))
const BAR_RADIUS = BAR_WIDTH / 2
const CORNER = 116
const BLACK = [10, 10, 12]
const GLOW = [44, 44, 50]
// The metal, from the top of the tallest bar to the foot.
const METAL = [
  { at: 0, color: [255, 255, 255] },
  { at: 0.42, color: [214, 217, 224] },
  { at: 1, color: [134, 138, 150] },
]

const mix = (a, b, t) => a.map((value, index) => value + (b[index] - value) * t)
const clamp = (value) => Math.min(1, Math.max(0, value))

function metalAt(y) {
  const t = clamp((y - (FOOT - HEIGHTS[0])) / HEIGHTS[0])
  for (let index = 1; index < METAL.length; index++) {
    if (t <= METAL[index].at) {
      const from = METAL[index - 1]
      return mix(from.color, METAL[index].color, (t - from.at) / (METAL[index].at - from.at))
    }
  }
  return METAL[METAL.length - 1].color
}

// How far a point is inside a rounded box (negative) or outside it (positive).
function distance(px, py, box, radius) {
  const dx = Math.abs(px - (box.x + box.width / 2)) - (box.width / 2 - radius)
  const dy = Math.abs(py - (box.y + box.height / 2)) - (box.height / 2 - radius)
  return Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - radius
}

// The color of one point: [red, green, blue, alpha].
//   scale   how big the bars are (smaller for the icon that phones cut to a shape)
//   rounded whether the black square has round, see-through corners
function colorAt(x, y, { scale, rounded }) {
  if (rounded && distance(x, y, { x: 0, y: 0, width: SIZE, height: SIZE }, CORNER) > 0) return [0, 0, 0, 0]
  // A little light from above on the black.
  const light = clamp(1 - Math.hypot(x - SIZE / 2, y + 60) / 470)
  let color = mix(BLACK, GLOW, light * light)
  // The bars, drawn around the middle of the square.
  const bx = (x - SIZE / 2) / scale + SIZE / 2
  const by = (y - SIZE / 2) / scale + SIZE / 2
  if (BARS.some((bar) => distance(bx, by, bar, BAR_RADIUS) <= 0)) color = metalAt(by)
  return [...color, 255]
}

// --- Writing PNG files ------------------------------------------------------------------
function png(width, height, pixelAt) {
  const row = width * 4 + 1
  const raw = Buffer.alloc(row * height)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) raw.set(pixelAt(x, y), y * row + 1 + x * 4)
  }
  const chunk = (type, data) => {
    const head = Buffer.alloc(8)
    head.writeUInt32BE(data.length, 0)
    head.write(type, 4, 'latin1')
    const tail = Buffer.alloc(4)
    tail.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])) >>> 0, 0)
    return Buffer.concat([head, data, tail])
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header[8] = 8 // bits per color
  header[9] = 6 // red, green, blue and see-through
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', header), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))])
}

// Each pixel is the average of a grid of points inside it, so edges are smooth.
function draw(pixels, look) {
  const GRID = 4
  const step = SIZE / pixels
  return png(pixels, pixels, (px, py) => {
    const sum = [0, 0, 0, 0]
    for (let iy = 0; iy < GRID; iy++) {
      for (let ix = 0; ix < GRID; ix++) {
        const [red, green, blue, alpha] = colorAt((px + (ix + 0.5) / GRID) * step, (py + (iy + 0.5) / GRID) * step, look)
        sum[0] += red * alpha
        sum[1] += green * alpha
        sum[2] += blue * alpha
        sum[3] += alpha
      }
    }
    const alpha = sum[3] / (GRID * GRID)
    return sum[3] === 0 ? [0, 0, 0, 0] : [Math.round(sum[0] / sum[3]), Math.round(sum[1] / sum[3]), Math.round(sum[2] / sum[3]), Math.round(alpha)]
  })
}

// --- The same drawing as an SVG, for the browser tab ---------------------------------------
const hex = (color) => `#${color.map((value) => Math.round(value).toString(16).padStart(2, '0')).join('')}`
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${SIZE} ${SIZE}">
  <defs>
    <radialGradient id="glow" cx="50%" cy="-12%" r="92%">
      <stop offset="0" stop-color="${hex(GLOW)}"/>
      <stop offset="1" stop-color="${hex(BLACK)}"/>
    </radialGradient>
    <linearGradient id="metal" gradientUnits="userSpaceOnUse" x1="0" y1="${FOOT - HEIGHTS[0]}" x2="0" y2="${FOOT}">
${METAL.map((stop) => `      <stop offset="${stop.at}" stop-color="${hex(stop.color)}"/>`).join('\n')}
    </linearGradient>
  </defs>
  <rect width="${SIZE}" height="${SIZE}" rx="${CORNER}" fill="url(#glow)"/>
${BARS.map((bar) => `  <rect x="${bar.x}" y="${bar.y}" width="${bar.width}" height="${bar.height}" rx="${BAR_RADIUS}" fill="url(#metal)"/>`).join('\n')}
</svg>
`

mkdirSync(join(out, 'icons'), { recursive: true })
writeFileSync(join(out, 'favicon.svg'), svg)
const files = [
  // For Windows and for browsers: a black tile with round corners.
  { name: 'icon-192.png', pixels: 192, look: { scale: 1, rounded: true } },
  { name: 'icon-512.png', pixels: 512, look: { scale: 1, rounded: true } },
  // For Android, which cuts the icon to its own shape: the bars keep clear of the edge.
  { name: 'icon-maskable-512.png', pixels: 512, look: { scale: 0.74, rounded: false } },
  // For the iPhone, which rounds the corners itself.
  { name: 'apple-touch-icon.png', pixels: 180, look: { scale: 0.9, rounded: false } },
]
for (const file of files) writeFileSync(join(out, 'icons', file.name), draw(file.pixels, file.look))
console.log(`Wrote favicon.svg and ${files.length} icons to ${out}`)
