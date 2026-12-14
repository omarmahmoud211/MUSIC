// Color maths for the cover tools, and later for the release themes.
//
// Colors are compared in OKLab. In that space, two colors that are the same
// distance apart look about equally different to the eye, which is not true of
// plain red / green / blue numbers.

// A cover gives this many colors (src/lib/palette.ts picks them).
export const PALETTE_SIZE = 5

export type Rgb = [red: number, green: number, blue: number] // each 0 to 255
export type Lab = [lightness: number, a: number, b: number] // lightness runs from 0 (black) to 1 (white)

// Screens store colors on a curve. These two undo and redo that curve.
const toLinear = (value: number) => {
  const v = value / 255
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
}
const fromLinear = (value: number) => {
  const v = value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055
  return Math.round(Math.min(1, Math.max(0, v)) * 255)
}

export function rgbToLab(red: number, green: number, blue: number): Lab {
  const r = toLinear(red)
  const g = toLinear(green)
  const b = toLinear(blue)
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ]
}

// A color the screen cannot show is moved to the nearest one it can.
export function labToRgb([lightness, a, b]: Lab): Rgb {
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3
  return [
    fromLinear(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    fromLinear(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    fromLinear(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  ]
}

// How different two colors look. About 0.02 is barely visible; 0.1 is clearly another color.
export function distance(one: Lab, other: Lab): number {
  return Math.hypot(one[0] - other[0], one[1] - other[1], one[2] - other[2])
}

// How colorful a color is: 0 for greys, about 0.3 for the strongest colors.
export function chroma(lab: Lab): number {
  return Math.hypot(lab[1], lab[2])
}

// "#1a2b3c"
export function toHex([red, green, blue]: Rgb): string {
  return `#${[red, green, blue].map((value) => value.toString(16).padStart(2, '0')).join('')}`
}

const HEX = /^#[0-9a-f]{6}$/i

export function isHex(value: unknown): value is string {
  return typeof value === 'string' && HEX.test(value)
}

export function hexToRgb(hex: string): Rgb {
  const value = Number.parseInt(hex.slice(1), 16)
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255]
}
