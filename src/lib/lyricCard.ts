import type { Theme } from './theme.ts'

// Draws a lyric card: a 1080×1920 picture of a few lines of a song in the
// colors of its release. Everything happens on this device.

export const CARD_WIDTH = 1080
export const CARD_HEIGHT = 1920
export const CARD_LINES_MAX = 4

const FONT = '"Inter", "IBM Plex Sans Arabic", system-ui, sans-serif'

// Breaks a line into rows that fit the width. Whole words only, so joined
// Arabic letters are never split.
function rows(context: CanvasRenderingContext2D, text: string, width: number): string[] {
  const out: string[] = []
  let row = ''
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const next = row ? `${row} ${word}` : word
    if (row && context.measureText(next).width > width) {
      out.push(row)
      row = word
    } else {
      row = next
    }
  }
  if (row) out.push(row)
  return out
}

export function drawLyricCard(canvas: HTMLCanvasElement, card: { lines: readonly string[]; title: string; from: string; theme: Theme }): void {
  canvas.width = CARD_WIDTH
  canvas.height = CARD_HEIGHT
  const context = canvas.getContext('2d')
  if (!context) return
  const { theme } = card

  const back = context.createLinearGradient(0, 0, 0, CARD_HEIGHT)
  back.addColorStop(0, theme.background)
  back.addColorStop(1, theme.deep)
  context.fillStyle = back
  context.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT)
  // A glow of the accent color in one corner.
  const glow = context.createRadialGradient(CARD_WIDTH * 0.85, CARD_HEIGHT * 0.12, 0, CARD_WIDTH * 0.85, CARD_HEIGHT * 0.12, CARD_WIDTH * 0.9)
  glow.addColorStop(0, theme.accent)
  glow.addColorStop(1, 'transparent')
  context.globalAlpha = 0.35
  context.fillStyle = glow
  context.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT)
  context.globalAlpha = 1

  const margin = 110
  const width = CARD_WIDTH - margin * 2
  // The words get smaller until they fit the middle of the card.
  let size = 92
  let laid: string[][] = []
  const tall = () => laid.reduce((sum, block) => sum + block.length * size * 1.22, 0) + (laid.length - 1) * size * 0.7
  do {
    context.font = `800 ${size}px ${FONT}`
    laid = card.lines.map((line) => rows(context, line, width))
    if (tall() <= CARD_HEIGHT * 0.56) break
    size -= 6
  } while (size > 40)

  context.textBaseline = 'top'
  context.fillStyle = theme.text
  // Arabic lines start from the right.
  let y = (CARD_HEIGHT - tall()) / 2 - 40
  for (const block of laid) {
    const rtl = /[\u0590-\u08ff]/.test(block.join(' '))
    context.direction = rtl ? 'rtl' : 'ltr'
    context.textAlign = rtl ? 'right' : 'left'
    for (const row of block) {
      context.fillText(row, rtl ? CARD_WIDTH - margin : margin, y)
      y += size * 1.22
    }
    y += size * 0.7
  }

  // The accent bar and where the words are from.
  context.direction = 'ltr'
  context.textAlign = 'left'
  context.fillStyle = theme.accent
  context.fillRect(margin, CARD_HEIGHT - 330, 120, 10)
  context.fillStyle = theme.text
  context.font = `700 46px ${FONT}`
  context.fillText(rows(context, card.title, width)[0] ?? '', margin, CARD_HEIGHT - 290)
  context.fillStyle = theme.muted
  context.font = `500 38px ${FONT}`
  context.fillText(rows(context, card.from, width)[0] ?? '', margin, CARD_HEIGHT - 225)
}

export function cardBlob(canvas: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'))
}
