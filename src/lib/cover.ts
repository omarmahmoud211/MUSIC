import { blurPixels } from './blur.ts'
import { extractPalette } from './palette.ts'

// Turns a picture the admin picked into the three things a release keeps:
//   1. the cover: a square JPEG, at most COVER_SIZE pixels a side
//   2. a small, heavily blurred copy: the only file friends get before the drop
//   3. five colors taken from the cover, for the release's theme
// All of it happens in the admin's browser. Nothing is uploaded here.

export const COVER_SIZE = 1200
export const BLUR_SIZE = 256
// How far the blur reaches, in pixels of the small copy. Anything smaller than
// about a fifth of the cover (faces, words) disappears.
const BLUR_RADIUS = 24
// The palette is read from a copy this many pixels a side.
const SAMPLE_SIZE = 128
// Below this the cover looks soft on a big screen, so the admin is told.
export const SMALL_COVER = 600
const BIGGEST_FILE = 40 * 1024 * 1024

const CANNOT_OPEN = 'That file could not be opened as a picture. Use a JPG or PNG.'
const CANNOT_PREPARE = 'This browser could not prepare the picture. Try again, or use another browser.'

export interface PreparedCover {
  cover: Blob
  blur: Blob
  // Five "#rrggbb" colors, most-used first.
  palette: string[]
  // The side of the saved cover, in pixels.
  size: number
  // True when the picture was not square, so its longer sides were cut off.
  cropped: boolean
}

interface Sheet {
  canvas: HTMLCanvasElement
  context: CanvasRenderingContext2D
}

function sheet(size: number): Sheet {
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const context = canvas.getContext('2d')
  if (!context) throw new Error(CANNOT_PREPARE)
  context.imageSmoothingEnabled = true
  context.imageSmoothingQuality = 'high'
  return { canvas, context }
}

// Copies a square part of a picture into a square of another size, on black.
// Shrinking goes by halves, because one big jump leaves jagged edges in some
// browsers.
function squareCopy(source: CanvasImageSource, left: number, top: number, side: number, size: number): Sheet {
  let from = source
  let x = left
  let y = top
  let current = side
  let spare: HTMLCanvasElement | null = null
  while (current / 2 >= size) {
    const half = Math.ceil(current / 2)
    const step = sheet(half)
    step.context.drawImage(from, x, y, current, current, 0, 0, half, half)
    // Phones allow only so much canvas memory, so hand each step back at once.
    if (spare) spare.width = spare.height = 0
    spare = step.canvas
    from = step.canvas
    x = 0
    y = 0
    current = half
  }
  const result = sheet(size)
  result.context.fillStyle = '#000'
  result.context.fillRect(0, 0, size, size)
  result.context.drawImage(from, x, y, current, current, 0, 0, size, size)
  if (spare) spare.width = spare.height = 0
  return result
}

function toJpeg(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error(CANNOT_PREPARE))), 'image/jpeg', quality)
  })
}

function openPicture(file: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const image = new Image()
    image.onload = () => {
      URL.revokeObjectURL(url)
      resolve(image)
    }
    image.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error(CANNOT_OPEN))
    }
    image.src = url
  })
}

export async function prepareCover(file: Blob): Promise<PreparedCover> {
  if (file.size > BIGGEST_FILE) throw new Error('That picture is too big (over 40 MB). Pick a smaller one.')
  const image = await openPicture(file)
  const width = image.naturalWidth
  const height = image.naturalHeight
  const side = Math.min(width, height)
  if (side < 1) throw new Error(CANNOT_OPEN)

  try {
    // The middle square of the picture, never made bigger than it is.
    const size = Math.min(side, COVER_SIZE)
    const full = squareCopy(image, Math.floor((width - side) / 2), Math.floor((height - side) / 2), side, size)
    const cover = await toJpeg(full.canvas, 0.9)

    const sample = squareCopy(full.canvas, 0, 0, size, SAMPLE_SIZE)
    const palette = extractPalette(sample.context.getImageData(0, 0, SAMPLE_SIZE, SAMPLE_SIZE).data)

    const small = squareCopy(full.canvas, 0, 0, size, BLUR_SIZE)
    const pixels = small.context.getImageData(0, 0, BLUR_SIZE, BLUR_SIZE)
    blurPixels(pixels.data, BLUR_SIZE, BLUR_SIZE, BLUR_RADIUS)
    small.context.putImageData(pixels, 0, 0)
    // High quality on purpose: this copy is shown stretched over a whole
    // screen, where the squares of a rougher JPEG would show. It stays tiny.
    const blur = await toJpeg(small.canvas, 0.92)

    return { cover, blur, palette, size, cropped: width !== height }
  } catch (error) {
    // A canvas can fail on a phone that is short of memory.
    throw error instanceof Error && (error.message === CANNOT_OPEN || error.message === CANNOT_PREPARE) ? error : new Error(CANNOT_PREPARE)
  }
}
