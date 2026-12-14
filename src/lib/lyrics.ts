// Lyrics: the lines of a song, each with the second it starts at (once it has
// been timed). Nothing here touches the screen or the server, so it can be
// checked on its own.
//
// A song's lyrics are stored as a list of lines, { t, text }. `t` is the
// second the line starts, or null while it has no time yet. A line with no
// words is a gap between verses: it needs no time. When it has one (LRC files
// do that), the highlight goes away there until the next line starts.
//
// A line with words can carry two more things: `effect`, a moment that plays
// on the screen as the line starts (see LYRIC_EFFECTS), and `note`, a few
// words from the artist that a friend can open from the line.

import { plural } from './words.ts'

export type LyricEffect = 'hit' | 'glow' | 'shake' | 'flash'

export interface LyricLine {
  t: number | null
  text: string
  effect?: LyricEffect
  note?: string
}

export const LYRIC_EFFECTS: readonly { value: LyricEffect; label: string; says: string }[] = [
  { value: 'hit', label: 'Hit', says: 'The line lands large, over the whole screen, holds for a moment and settles back.' },
  { value: 'glow', label: 'Glow', says: 'A soft bloom of light around the line while it is sung.' },
  { value: 'shake', label: 'Shake', says: 'The screen shakes briefly as the line starts.' },
  { value: 'flash', label: 'Flash', says: 'The screen pulses once in the accent color as the line starts.' },
]

export function isEffect(value: unknown): value is LyricEffect {
  return LYRIC_EFFECTS.some((effect) => effect.value === value)
}

export function effectLabel(effect: LyricEffect): string {
  return LYRIC_EFFECTS.find((entry) => entry.value === effect)?.label ?? effect
}

// A line note is a few words, not a page.
export const LINE_NOTE_MAX = 400

export const LYRIC_LINES_MAX = 600
export const LYRIC_LINE_MAX = 300
// One step of the nudge buttons, in seconds.
export const NUDGE_SECONDS = 0.1

// Times are kept to a hundredth of a second, which is what LRC files hold.
const tidy = (seconds: number) => Math.max(0, Math.round(seconds * 100) / 100)

// Tidies words that were typed or pasted: no spaces at the ends of lines, no
// empty lines at the start or the end, and never two empty lines in a row.
function tidyTexts(texts: string[]): string[] {
  const lines: string[] = []
  for (const raw of texts) {
    const text = raw.replace(/\s+/g, ' ').trim().slice(0, LYRIC_LINE_MAX)
    if (text === '' && (lines.length === 0 || lines[lines.length - 1] === '')) continue
    lines.push(text)
  }
  while (lines.length > 0 && lines[lines.length - 1] === '') lines.pop()
  return lines.slice(0, LYRIC_LINES_MAX)
}

// Lines from plain words, one line of the song per line of text. No times.
export function fromPlain(text: string): LyricLine[] {
  return tidyTexts(text.split(/\r\n|\r|\n/)).map((line) => ({ t: null, text: line }))
}

// The words alone, as they go into the box they are typed in.
export function toPlain(lines: readonly LyricLine[]): string {
  return lines.map((line) => line.text).join('\n')
}

// Reads lyrics as they were saved. Anything that is not a line is left out.
export function parseLyrics(saved: unknown): LyricLine[] {
  if (!Array.isArray(saved)) return []
  const lines: LyricLine[] = []
  for (const item of saved as unknown[]) {
    if (typeof item !== 'object' || item === null) continue
    const { t, text, effect, note } = item as { t?: unknown; text?: unknown; effect?: unknown; note?: unknown }
    if (typeof text !== 'string') continue
    const line: LyricLine = { t: typeof t === 'number' && Number.isFinite(t) && t >= 0 ? tidy(t) : null, text: text.slice(0, LYRIC_LINE_MAX) }
    // Only a line with words carries a moment or a note.
    if (line.text !== '') {
      if (isEffect(effect)) line.effect = effect
      const words = typeof note === 'string' ? note.trim().slice(0, LINE_NOTE_MAX) : ''
      if (words !== '') line.note = words
    }
    lines.push(line)
  }
  return lines.slice(0, LYRIC_LINES_MAX)
}

// The lines as they are saved: the time and the words, and for a line that
// has them its moment and its note (trimmed).
export type SavedLine = { t: number | null; text: string; effect?: LyricEffect; note?: string }

export function toSaved(lines: readonly LyricLine[]): SavedLine[] {
  return lines.map((line) => {
    const note = line.text === '' ? '' : (line.note ?? '').trim().slice(0, LINE_NOTE_MAX)
    return { t: line.t, text: line.text, ...(line.effect && line.text !== '' ? { effect: line.effect } : {}), ...(note !== '' ? { note } : {}) }
  })
}

// The lines that have words.
const sung = (lines: readonly LyricLine[]) => lines.filter((line) => line.text !== '')

// How far the timing is: lines with words, and how many of them have a time.
export function timingProgress(lines: readonly LyricLine[]): { lines: number; timed: number } {
  const withWords = sung(lines)
  return { lines: withWords.length, timed: withWords.filter((line) => line.t !== null).length }
}

// True when the words can move with the song: every line with words has a time.
export function isSynced(lines: readonly LyricLine[]): boolean {
  const { lines: count, timed } = timingProgress(lines)
  return count > 0 && timed === count
}

// The places (in the list) of lines that start before the line above them.
// The words still show, but the highlight would jump back, so the editor
// points these out.
export function outOfOrder(lines: readonly LyricLine[]): number[] {
  const wrong: number[] = []
  let last = -1
  lines.forEach((line, index) => {
    if (line.t === null) return
    if (line.t < last) wrong.push(index)
    else last = line.t
  })
  return wrong
}

// The place of the line that is being sung at `seconds`: the last line that
// has started. -1 before the first line, and during a timed gap.
export function lineAt(lines: readonly LyricLine[], seconds: number): number {
  let found = -1
  let start = -1
  lines.forEach((line, index) => {
    if (line.t !== null && line.t <= seconds && line.t >= start) {
      found = index
      start = line.t
    }
  })
  return found >= 0 && lines[found].text === '' ? -1 : found
}

// --- Timing ------------------------------------------------------------------

// The place of the next line to tap: the first line with words and no time.
// -1 when every line has one.
export function nextToTime(lines: readonly LyricLine[]): number {
  return lines.findIndex((line) => line.text !== '' && line.t === null)
}

// The place of the line that was tapped last: the last one with a time before
// the next line to tap. -1 when there is none.
export function lastTimed(lines: readonly LyricLine[]): number {
  const next = nextToTime(lines)
  const end = next === -1 ? lines.length : next
  for (let index = end - 1; index >= 0; index--) if (lines[index].text !== '' && lines[index].t !== null) return index
  return -1
}

const change = (lines: readonly LyricLine[], at: number, t: number | null): LyricLine[] => lines.map((line, index) => (index === at ? { ...line, t } : line))

// Gives one line its time.
export function setTime(lines: readonly LyricLine[], at: number, seconds: number): LyricLine[] {
  return lines[at] ? change(lines, at, tidy(seconds)) : [...lines]
}

// Takes a line's time away again (undo).
export function clearTime(lines: readonly LyricLine[], at: number): LyricLine[] {
  return lines[at] ? change(lines, at, null) : [...lines]
}

// Moves one line a little earlier or later.
export function nudge(lines: readonly LyricLine[], at: number, by: number): LyricLine[] {
  const line = lines[at]
  return line && line.t !== null ? change(lines, at, tidy(line.t + by)) : [...lines]
}

// Moves every timed line by the same amount (for a mix that starts a little
// earlier or later). No line goes before the start of the song.
export function shiftAll(lines: readonly LyricLine[], by: number): LyricLine[] {
  return lines.map((line) => (line.t === null ? line : { ...line, t: tidy(line.t + by) }))
}

// Takes the times away from one line on, to time the rest again.
export function clearFrom(lines: readonly LyricLine[], from: number): LyricLine[] {
  return lines.map((line, index) => (index >= from ? { ...line, t: null } : line))
}

// --- Moments and notes -------------------------------------------------------

// A line without what it carries besides its words and its time.
const bare = (line: LyricLine): LyricLine => ({ t: line.t, text: line.text })

// What a line carries over when its words are corrected or read again.
const extrasOf = (line: LyricLine): Pick<LyricLine, 'effect' | 'note'> => ({
  ...(line.effect ? { effect: line.effect } : {}),
  ...(line.note ? { note: line.note } : {}),
})

// Gives a line its moment, or (with null) takes it away.
export function setEffect(lines: readonly LyricLine[], at: number, effect: LyricEffect | null): LyricLine[] {
  const line = lines[at]
  if (!line || line.text === '' || (line.effect ?? null) === effect) return lines as LyricLine[]
  return lines.map((one, index) => (index !== at ? one : effect ? { ...one, effect } : { ...bare(one), ...(one.note ? { note: one.note } : {}) }))
}

// Gives a line its note. Empty takes it away. The words are kept as typed
// (spaces at the ends too, or typing a space would never work); reading them
// back from the server trims them.
export function setNote(lines: readonly LyricLine[], at: number, note: string): LyricLine[] {
  const line = lines[at]
  const words = note.slice(0, LINE_NOTE_MAX)
  if (!line || line.text === '' || (line.note ?? '') === words) return lines as LyricLine[]
  return lines.map((one, index) => (index !== at ? one : words.trim() === '' ? { ...bare(one), ...(one.effect ? { effect: one.effect } : {}) } : { ...one, note: words }))
}

// How many lines carry a moment, and how many a note.
export function extrasCount(lines: readonly LyricLine[]): { moments: number; notes: number } {
  return { moments: lines.filter((line) => line.effect).length, notes: lines.filter((line) => line.note?.trim()).length }
}

// New lines (read from an LRC file, say) take over the moments and notes of
// the lines before them that have the same words: the first such line goes
// to the first, the second to the second.
export function keepExtras(before: readonly LyricLine[], after: readonly LyricLine[]): LyricLine[] {
  const waiting = new Map<string, LyricLine[]>()
  for (const line of before) {
    if (line.text === '' || (!line.effect && !line.note)) continue
    waiting.set(line.text, [...(waiting.get(line.text) ?? []), line])
  }
  return after.map((line) => {
    const from = line.text === '' ? undefined : waiting.get(line.text)?.shift()
    return from ? { ...bare(line), ...extrasOf(from) } : line
  })
}

// A moment plays when its line has only just started: within this long of
// its time. Opening the words in the middle of a line plays nothing.
export const MOMENT_WINDOW_SECONDS = 0.6

// The moment to play as line `at` becomes the line being sung, at `seconds`
// into the song, or null.
export function momentDue(lines: readonly LyricLine[], at: number, seconds: number): LyricEffect | null {
  const line = lines[at]
  if (!line || !line.effect || line.t === null) return null
  const late = seconds - line.t
  return late >= 0 && late <= MOMENT_WINDOW_SECONDS ? line.effect : null
}

// How long a Hit stays on the screen, in milliseconds: until a little before
// the next line starts, but neither a blink nor a wait.
export const HIT_SHORTEST_MS = 900
export const HIT_LONGEST_MS = 2200

export function hitTime(lines: readonly LyricLine[], at: number): number {
  const start = lines[at]?.t ?? null
  if (start === null) return HIT_LONGEST_MS
  let next: number | null = null
  for (const line of lines) if (line.t !== null && line.t > start && (next === null || line.t < next)) next = line.t
  if (next === null) return HIT_LONGEST_MS
  return Math.round(Math.min(Math.max((next - start) * 1000 - 150, HIT_SHORTEST_MS), HIT_LONGEST_MS))
}

// The lines after the words were edited. A line that is still there keeps its
// time, its moment and its note. So does a line whose words were only
// corrected: where as many lines went as came between two lines that stayed,
// they stay in place. Lines that are new have none.
export function mergeText(before: readonly LyricLine[], text: string): LyricLine[] {
  const after = tidyTexts(text.split(/\r\n|\r|\n/))
  // The longest run of lines both have, in order (the classic way to compare two texts).
  const rows = before.length
  const cols = after.length
  const table: number[][] = Array.from({ length: rows + 1 }, () => new Array<number>(cols + 1).fill(0))
  for (let i = rows - 1; i >= 0; i--) {
    for (let j = cols - 1; j >= 0; j--) {
      table[i][j] = before[i].text === after[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1])
    }
  }
  const merged: LyricLine[] = []
  // The lines that went and the lines that came since the last line both have.
  let gone: LyricLine[] = []
  let came: string[] = []
  const settle = () => {
    const corrected = gone.length === came.length
    came.forEach((words, place) => merged.push(corrected && words !== '' ? { t: gone[place].t, text: words, ...extrasOf(gone[place]) } : { t: null, text: words }))
    gone = []
    came = []
  }
  let i = 0
  let j = 0
  while (i < rows || j < cols) {
    if (i < rows && j < cols && before[i].text === after[j]) {
      settle()
      merged.push({ t: before[i].t, text: after[j], ...(after[j] === '' ? {} : extrasOf(before[i])) })
      i += 1
      j += 1
    } else if (j >= cols || (i < rows && table[i + 1][j] >= table[i][j + 1])) {
      gone.push(before[i])
      i += 1
    } else {
      came.push(after[j])
      j += 1
    }
  }
  settle()
  return merged
}

// --- LRC files ---------------------------------------------------------------
//
// The usual file for timed lyrics. Each line starts with its time in square
// brackets: [01:23.45]The words. A line sung more than once may carry several
// times. Other square brackets hold notes about the song ([ar:Artist]); of
// those only [offset:+250] matters (milliseconds; a plus makes the words come
// sooner).

const STAMP = /^\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/
const NOTE = /^\[([a-z#]+):([^\]]*)\]\s*$/i

// True when text looks like an LRC file rather than plain words.
export function isLrc(text: string): boolean {
  return text.split(/\r\n|\r|\n/).some((line) => STAMP.test(line.trim()))
}

export function parseLrc(text: string): LyricLine[] {
  let offset = 0
  const found: { t: number; text: string; order: number }[] = []
  let order = 0
  for (const raw of text.replace(/^﻿/, '').split(/\r\n|\r|\n/)) {
    let rest = raw.trim()
    const note = NOTE.exec(rest)
    if (note && !STAMP.test(rest)) {
      if (note[1].toLowerCase() === 'offset' && Number.isFinite(Number(note[2]))) offset = Number(note[2]) / 1000
      continue
    }
    const times: number[] = []
    for (let stamp = STAMP.exec(rest); stamp; stamp = STAMP.exec(rest)) {
      // "5" after the dot is half a second, "05" five hundredths, "005" five thousandths.
      const part = stamp[3] ? Number(stamp[3]) / 10 ** stamp[3].length : 0
      times.push(Number(stamp[1]) * 60 + Number(stamp[2]) + part)
      rest = rest.slice(stamp[0].length).trimStart()
    }
    if (times.length === 0) continue
    // Times inside the line (one per word) are dropped: the app moves whole lines.
    const words = rest
      .replace(/<\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?>/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, LYRIC_LINE_MAX)
    for (const t of times) found.push({ t: tidy(t - offset), text: words, order: order++ })
  }
  found.sort((a, b) => a.t - b.t || a.order - b.order)
  // A gap at the very start or the very end says nothing; two in a row say no more than one.
  const lines: LyricLine[] = []
  for (const line of found) {
    if (line.text === '' && (lines.length === 0 || lines[lines.length - 1].text === '')) continue
    lines.push({ t: line.t, text: line.text })
  }
  while (lines.length > 0 && lines[lines.length - 1].text === '') lines.pop()
  return lines.slice(0, LYRIC_LINES_MAX)
}

// "[01:23.45]"
export function lrcStamp(seconds: number): string {
  const hundredths = Math.round(seconds * 100)
  const minutes = Math.floor(hundredths / 6000)
  const rest = hundredths - minutes * 6000
  return `[${String(minutes).padStart(2, '0')}:${String(Math.floor(rest / 100)).padStart(2, '0')}.${String(rest % 100).padStart(2, '0')}]`
}

// The lyrics as an LRC file. Lines without a time are left out (a gap without
// one simply is not written).
export function toLrc(lines: readonly LyricLine[]): string {
  return lines
    .filter((line) => line.t !== null)
    .map((line) => `${lrcStamp(line.t ?? 0)}${line.text}`)
    .join('\n')
}

// --- Showing them --------------------------------------------------------------

// Which way a line reads, by its first real letter: right to left for Arabic
// and Hebrew, left to right for the rest. (This is what dir="auto" does; the
// screen also needs to know, to grow the line from the side it starts on.)
export function directionOf(text: string): 'rtl' | 'ltr' {
  for (const letter of text) {
    if (/[֐-ࣿיִ-﷿ﹰ-﻿]/.test(letter)) return 'rtl'
    if (/\p{L}/u.test(letter)) return 'ltr'
  }
  return 'ltr'
}

// "1:23.4" for the editor: a place in the song to a tenth of a second.
export function stamp(seconds: number): string {
  const tenths = Math.round(seconds * 10)
  const minutes = Math.floor(tenths / 600)
  const rest = tenths - minutes * 600
  return `${minutes}:${String(Math.floor(rest / 10)).padStart(2, '0')}.${rest % 10}`
}

// What friends get, in one sentence.
export function lyricsSummary(lines: readonly LyricLine[]): string {
  const { lines: count, timed } = timingProgress(lines)
  if (count === 0) return 'No lyrics yet.'
  const words = plural(count, 'line', 'lines')
  if (isSynced(lines)) return `${words}, all timed. The words move with the song.`
  if (timed === 0) return `${words}, not timed yet. Friends see them as plain words.`
  return `${timed} of ${words} timed. Friends see plain words until every line has a time.`
}
