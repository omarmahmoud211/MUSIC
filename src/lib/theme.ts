import { chroma, hexToRgb, isHex, labToRgb, rgbToLab, toHex, type Lab } from './color.ts'

// The look of a release: the colors of its page, built from the five colors
// of its cover. The admin may replace the background, the accent and the text
// color with picks of his own.
//
// Whatever goes in, the page that comes out can be read: text, quiet text and
// the accent each stand out enough (a contrast of 4.5 to 1, the usual rule for
// small text) from all three things they can lie on: the background, the deep
// end of the page and the cards. A picked color that would not is kept as
// close as possible: only made lighter or darker until it does. A picked
// background is never changed.

export interface Theme {
  // The top of the page. Everything is readable on this color.
  background: string
  // The page fades into this further down. It is further from the text color
  // than `background`, so everything is at least as readable there.
  deep: string
  // Cards and rows that lie on the page: a step from the background toward
  // the text color, so of the three this is the hardest to read on.
  surface: string
  text: string
  // Less important words: lengths, numbers, small print.
  muted: string
  accent: string
  // Words on a button that is filled with the accent color.
  onAccent: string
}

export const THEME_PICKS = ['background', 'accent', 'text'] as const
export type ThemePick = (typeof THEME_PICKS)[number]
export type ThemePicks = Partial<Record<ThemePick, string>>

export const READABLE = 4.5

// How the app looks when no release sets the colors.
export const DEFAULT_THEME: Theme = {
  background: '#141414',
  deep: '#0a0a0a',
  surface: '#1f1f1f',
  text: '#fafafa',
  muted: '#a3a3a3',
  accent: '#34d399',
  onAccent: '#000000',
}

const WHITE = '#ffffff'
const BLACK = '#000000'
// Below this a color is a grey (the same line the palette draws).
const GREY = 0.06

// How bright a color is to the eye, 0 (black) to 1 (white).
export function luminance(hex: string): number {
  const [red, green, blue] = hexToRgb(hex).map((value) => {
    const v = value / 255
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue
}

// How much two colors stand out from each other: 1 (not at all) to 21 (black on white).
export function contrast(one: string, other: string): number {
  const a = luminance(one)
  const b = luminance(other)
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
}

const labOf = (hex: string): Lab => rgbToLab(...hexToRgb(hex))
const hexOf = (lab: Lab): string => toHex(labToRgb(lab))
const clamp = (value: number) => Math.min(1, Math.max(0, value))

// The same color with no more than `most` colorfulness.
function calm(lab: Lab, most: number): Lab {
  const strength = chroma(lab)
  const scale = strength > most ? most / strength : 1
  return [lab[0], lab[1] * scale, lab[2] * scale]
}

// A color between two others: 0 gives `from`, 1 gives `to`.
function mix(from: Lab, to: Lab, share: number): Lab {
  return [from[0] + (to[0] - from[0]) * share, from[1] + (to[1] - from[1]) * share, from[2] + (to[2] - from[2]) * share]
}

// Makes a color lighter (or darker) in small steps until it stands out enough
// from the background. Near white and black a color loses its colorfulness,
// so the last step is always plain white or plain black.
function readable(lab: Lab, background: string, lighter: boolean): string {
  const asGiven = hexOf(lab)
  if (contrast(asGiven, background) >= READABLE) return asGiven
  let lightness = clamp(lab[0])
  for (;;) {
    const room = lighter ? 1 - lightness : lightness
    const fade = Math.min(1, room / 0.12)
    const hex = hexOf([lightness, lab[1] * fade, lab[2] * fade])
    if (contrast(hex, background) >= READABLE) return hex
    if (room <= 0) return lighter ? WHITE : BLACK
    lightness = clamp(lightness + (lighter ? 0.01 : -0.01))
  }
}

// The picks saved with a release, with anything that is not a color left out.
export function picksOf(value: unknown): ThemePicks {
  const picks: ThemePicks = {}
  if (typeof value !== 'object' || value === null) return picks
  for (const key of THEME_PICKS) {
    const pick = (value as Record<string, unknown>)[key]
    if (isHex(pick)) picks[key] = pick.toLowerCase()
  }
  return picks
}

// palette: the five cover colors, most-used first, or null when there is no cover.
export function buildTheme(palette: string[] | null, picks: ThemePicks = {}): Theme {
  if (!palette && !picks.background && !picks.accent && !picks.text) return DEFAULT_THEME
  const colors = palette?.map(labOf) ?? null

  // The background: a dark shade of the cover's main color.
  let top: Lab
  if (picks.background) top = labOf(picks.background)
  else if (colors) top = calm([0.3, colors[0][1], colors[0][2]], 0.08)
  else top = labOf(DEFAULT_THEME.background)
  const background = hexOf(top)

  // Light words on a dark page, or dark words on a light one: whichever
  // stands out more. One of the two always reaches the contrast needed.
  const lighter = contrast(WHITE, background) >= contrast(BLACK, background)
  const themed = Boolean(picks.background || colors)
  const deep = themed ? hexOf(calm([clamp(top[0] + (lighter ? -0.13 : 0.08)), top[1], top[2]], 0.06)) : DEFAULT_THEME.deep

  // Cards: a small step toward the words. On a middling background (only a
  // picked one can be) even white or black may not be readable on that step;
  // then cards get the background color itself.
  let surface = themed ? hexOf([clamp(top[0] + (lighter ? 0.045 : -0.045)), top[1], top[2]]) : DEFAULT_THEME.surface
  if (contrast(lighter ? WHITE : BLACK, surface) < READABLE) surface = background
  // What is readable on the cards is readable on the rest too, with one
  // exception that is looked after below.
  const hardest = contrast(lighter ? WHITE : BLACK, surface) <= contrast(lighter ? WHITE : BLACK, background) ? surface : background

  const hint = calm(top, 0.012)
  const textWish: Lab = picks.text ? labOf(picks.text) : [lighter ? 0.97 : 0.16, hint[1], hint[2]]
  const text = readable(textWish, hardest, lighter)
  const muted = readable(mix(labOf(text), top, 0.38), hardest, lighter)

  // The accent: the cover's most vivid color. A cover of greys gets none, and
  // the text color does its job.
  let accentWish: Lab | null = null
  if (picks.accent) accentWish = labOf(picks.accent)
  else if (colors) {
    const vivid = [...colors].sort((one, other) => chroma(other) - chroma(one))[0]
    if (chroma(vivid) >= GREY) accentWish = vivid
  } else accentWish = labOf(DEFAULT_THEME.accent)
  const accent = accentWish ? readable(accentWish, hardest, lighter) : text

  return {
    background,
    deep,
    surface,
    text,
    muted,
    accent,
    onAccent: contrast(BLACK, accent) >= contrast(WHITE, accent) ? BLACK : WHITE,
  }
}

// The theme as the page's style sheet reads it (see src/index.css).
export function themeVariables(theme: Theme): Record<string, string> {
  return {
    '--page': theme.background,
    '--page-deep': theme.deep,
    '--surface': theme.surface,
    '--ink': theme.text,
    '--muted': theme.muted,
    '--accent': theme.accent,
    '--on-accent': theme.onAccent,
  }
}
