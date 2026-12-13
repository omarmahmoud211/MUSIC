// Checks the app's own maths and helpers, with made-up input: color
// conversion, the five-color palette, the blur, and saving-by-itself.
// No server is contacted and nothing is uploaded.
//
// Run it with:   npm run logic:check

import { blurPixels } from '../../src/lib/blur.ts'
import { chroma, distance, hexToRgb, isHex, labToRgb, rgbToLab, toHex } from '../../src/lib/color.ts'
import { extractPalette, PALETTE_SIZE } from '../../src/lib/palette.ts'
import { allSaved, createSaver } from '../../src/lib/saver.ts'

const results = []
const check = (name, passed, detail = '') => {
  results.push(Boolean(passed))
  console.log(`${passed ? 'ok  ' : 'FAIL'} ${name}${passed || !detail ? '' : `  ->  ${String(detail).slice(0, 400)}`}`)
}

// A square picture, `side` pixels wide. colorAt(x, y) gives [red, green, blue].
function picture(side, colorAt) {
  const pixels = new Uint8ClampedArray(side * side * 4)
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      const [r, g, b] = colorAt(x, y)
      pixels.set([r, g, b, 255], (y * side + x) * 4)
    }
  }
  return pixels
}

const lab = (hex) => rgbToLab(...hexToRgb(hex))
// How close the nearest palette color is to a color that should be in it.
const nearest = (palette, hex) => Math.min(...palette.map((color) => distance(lab(color), lab(hex))))
const allDifferent = (palette, gap) =>
  palette.every((one, i) => palette.every((other, j) => i === j || distance(lab(one), lab(other)) >= gap))
// The same "random" numbers on every run.
function dice(seed) {
  let state = seed
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296
    return state / 4294967296
  }
}

// --- Color conversion -------------------------------------------------------
{
  const white = rgbToLab(255, 255, 255)
  const black = rgbToLab(0, 0, 0)
  const red = rgbToLab(255, 0, 0)
  check('white is the lightest color and black the darkest', Math.abs(white[0] - 1) < 1e-3 && Math.abs(black[0]) < 1e-6, `${white} / ${black}`)
  check('white, grey and black have no color in them', chroma(white) < 1e-3 && chroma(rgbToLab(128, 128, 128)) < 1e-3 && chroma(black) < 1e-6)
  // Published OKLab values for pure red.
  check('pure red matches the published values', Math.abs(red[0] - 0.628) < 0.002 && Math.abs(red[1] - 0.2249) < 0.002 && Math.abs(red[2] - 0.1258) < 0.002, String(red))

  let worst = 0
  const roll = dice(7)
  for (let i = 0; i < 2000; i++) {
    const rgb = [Math.floor(roll() * 256), Math.floor(roll() * 256), Math.floor(roll() * 256)]
    const back = labToRgb(rgbToLab(...rgb))
    worst = Math.max(worst, ...rgb.map((value, k) => Math.abs(value - back[k])))
  }
  check('converting a color there and back gives the same color', worst === 0, `off by ${worst}`)
  check('hex codes are written and read correctly', toHex([26, 43, 60]) === '#1a2b3c' && hexToRgb('#1a2b3c').join() === '26,43,60' && isHex('#A0b1C2') && !isHex('#12345') && !isHex(5))
}

// --- Palette ----------------------------------------------------------------
const NAVY = '#14213d'
const ORANGE = '#fca311'
const PALE = '#e5e5e5'
const RED = '#d62828'
// Half navy, a quarter orange, a quarter pale grey with a small red square in it.
const blocks = picture(128, (x, y) => {
  if (y < 64) return hexToRgb(NAVY)
  if (x < 64) return hexToRgb(ORANGE)
  if (x >= 86 && x < 106 && y >= 86 && y < 106) return hexToRgb(RED)
  return hexToRgb(PALE)
})
{
  const palette = extractPalette(blocks)
  check(`a palette is ${PALETTE_SIZE} hex colors`, palette.length === PALETTE_SIZE && palette.every(isHex), palette.join(' '))
  check('the color that covers most of the picture comes first', distance(lab(palette[0]), lab(NAVY)) < 0.01, palette.join(' '))
  check(
    'every real color of the picture is found, also the small red square',
    [NAVY, ORANGE, PALE, RED].every((hex) => nearest(palette, hex) < 0.01),
    palette.join(' '),
  )
  check('the five colors are all different', allDifferent(palette, 0.05), palette.join(' '))
  check('the same picture always gives the same palette', extractPalette(blocks).join() === palette.join())
}
{
  // The same picture as a browser shrinks it: blended pixels along every edge.
  const soft = picture(128, (x, y) => {
    const at = (px, py) => [blocks[(py * 128 + px) * 4], blocks[(py * 128 + px) * 4 + 1], blocks[(py * 128 + px) * 4 + 2]]
    const here = at(x, y)
    const right = at(Math.min(127, x + 1), y)
    const below = at(x, Math.min(127, y + 1))
    return here.map((value, k) => Math.round((value * 2 + right[k] + below[k]) / 4))
  })
  const palette = extractPalette(soft)
  check(
    'blended pixels along the edges do not push out a real color',
    [NAVY, ORANGE, PALE, RED].every((hex) => nearest(palette, hex) < 0.02),
    palette.join(' '),
  )
}
{
  const plain = extractPalette(picture(64, () => hexToRgb('#3366cc')))
  check('a one-color picture still gives five different colors, its own first', plain.length === 5 && plain[0] === '#3366cc' && allDifferent(plain, 0.05), plain.join(' '))
  const black = extractPalette(picture(64, () => [0, 0, 0]))
  const white = extractPalette(picture(64, () => [255, 255, 255]))
  check('so does an all-black and an all-white picture', black[0] === '#000000' && allDifferent(black, 0.05) && white[0] === '#ffffff' && allDifferent(white, 0.05), `${black.join(' ')} / ${white.join(' ')}`)
  const nothing = extractPalette(new Uint8ClampedArray(0))
  check('an empty picture does not break it', nothing.length === 5 && nothing.every(isHex), nothing.join(' '))
  const clear = extractPalette(new Uint8ClampedArray(64 * 64 * 4))
  check('nor does a fully see-through one', clear.length === 5 && clear.every(isHex), clear.join(' '))
}
{
  // Mostly dull greys, with a strong pink that covers only 2% of the picture.
  const roll = dice(11)
  const PINK = '#ff2d95'
  const dull = picture(128, (x, y) => {
    if (x >= 100 && x < 118 && y >= 10 && y < 28) return hexToRgb(PINK)
    const grey = 30 + Math.floor(x / 22) * 28 + Math.floor(roll() * 6)
    return [grey, grey, grey + 4]
  })
  const palette = extractPalette(dull)
  check('a small but vivid color is kept (it becomes the accent)', nearest(palette, PINK) < 0.02, palette.join(' '))
}
{
  // A photo-like picture: smooth changes of color plus grain.
  const roll = dice(3)
  const photo = picture(128, (x, y) => {
    const grain = roll() * 14 - 7
    return [40 + x * 1.5 + grain, 60 + y * 1.2 + grain, 200 - (x + y) * 0.6 + grain]
  })
  const palette = extractPalette(photo)
  check('a photo gives five different colors', palette.length === 5 && palette.every(isHex) && allDifferent(palette, 0.05), palette.join(' '))
  const started = performance.now()
  for (let i = 0; i < 5; i++) extractPalette(photo)
  const each = (performance.now() - started) / 5
  check('it is fast enough for a phone (under a quarter of a second here)', each < 250, `${each.toFixed(0)} ms`)
}

// --- Blur -------------------------------------------------------------------
{
  const side = 256
  const flat = picture(side, () => [90, 140, 200])
  blurPixels(flat, side, side, 24)
  check('blurring a plain color changes nothing', flat.every((value, i) => value === [90, 140, 200, 255][i % 4]))

  // Left half black, right half white: the sharpest edge there is.
  const edge = picture(side, (x) => (x < side / 2 ? [0, 0, 0] : [255, 255, 255]))
  blurPixels(edge, side, side, 24)
  let steepest = 0
  for (let x = 1; x < side; x++) steepest = Math.max(steepest, Math.abs(edge[(100 * side + x) * 4] - edge[(100 * side + x - 1) * 4]))
  check('a hard edge becomes a slow fade', steepest <= 6, `steepest step ${steepest} of 255`)
  check('the far sides keep their color', edge[(100 * side + 2) * 4] === 0 && edge[(100 * side + side - 3) * 4] === 255)
  check('the middle of the fade is mid-grey', Math.abs(edge[(100 * side + side / 2) * 4] - 134) <= 8, String(edge[(100 * side + side / 2) * 4]))

  // Fine detail: a checkerboard of 8-pixel squares, like small text.
  const checker = picture(side, (x, y) => ((Math.floor(x / 8) + Math.floor(y / 8)) % 2 ? [255, 255, 255] : [0, 0, 0]))
  blurPixels(checker, side, side, 24)
  let low = 255
  let high = 0
  for (let y = 40; y < side - 40; y++) {
    for (let x = 40; x < side - 40; x++) {
      low = Math.min(low, checker[(y * side + x) * 4])
      high = Math.max(high, checker[(y * side + x) * 4])
    }
  }
  check('fine detail disappears completely', high - low <= 3, `values from ${low} to ${high}`)

  const untouched = picture(8, (x, y) => [x * 30, y * 30, 7])
  const copy = Uint8ClampedArray.from(untouched)
  blurPixels(untouched, 8, 8, 0)
  check('a blur of zero leaves the picture alone', untouched.every((value, i) => value === copy[i]))
  check('the picture stays solid (not see-through)', edge.every((value, i) => i % 4 !== 3 || value === 255))
}

// --- Saving by itself --------------------------------------------------------
{
  const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
  // A pretend server: remembers what it was sent, answers after a moment, and can be told to fail.
  const server = (answerAfter = 15) => {
    const box = { sent: [], states: [], failing: false }
    box.saver = createSaver(
      async (changes) => {
        box.sent.push(changes)
        await pause(answerAfter)
        if (box.failing) throw new Error('no connection')
      },
      (state) => box.states.push(state.status),
      30,
    )
    return box
  }

  let s = server()
  s.saver.change({ title: 'a' })
  s.saver.change({ title: 'ab' })
  s.saver.change({ title: 'abc' })
  check('typing does not save on every letter', s.sent.length === 0)
  await pause(90)
  check('a moment after the last letter it saves once, with the newest text', JSON.stringify(s.sent) === '[{"title":"abc"}]', JSON.stringify(s.sent))
  check('the screen is told: saving, then saved', s.states.join() === 'saving,saved', s.states.join())

  s = server()
  s.saver.change({ type: 'ep' }, true)
  check('a change marked "now" is sent at once', s.sent.length === 1)
  s.saver.change({ title: 'late' }, true)
  s.saver.change({ type: 'album' }, true)
  check('changes made during a save wait for it', s.sent.length === 1)
  await s.saver.flush()
  check('then go out together, newest value last', JSON.stringify(s.sent) === '[{"type":"ep"},{"title":"late","type":"album"}]', JSON.stringify(s.sent))
  check('flush is done only when everything was answered', s.states.at(-1) === 'saved' && s.states.filter((state) => state === 'saved').length === 1, s.states.join())

  s = server()
  s.failing = true
  s.saver.change({ title: 'x' }, true)
  await s.saver.flush()
  check('a failed save is reported', s.states.join() === 'saving,error', s.states.join())
  s.saver.change({ type: 'ep' })
  s.failing = false
  await s.saver.flush()
  check('and its change is sent again with the next try', JSON.stringify(s.sent.at(-1)) === '{"title":"x","type":"ep"}' && s.states.at(-1) === 'saved', JSON.stringify(s.sent))

  s = server(60)
  let listLoaded = false
  s.saver.change({ title: 'on its way' }, true)
  const waited = allSaved().then(() => (listLoaded = true))
  await pause(20)
  const early = listLoaded
  await waited
  check('a list that loads right after a change waits for the save', early === false && listLoaded === true && s.states.at(-1) === 'saved')
  await s.saver.flush()
  check('flushing with nothing to save does nothing', s.sent.length === 1)
}

const failed = results.filter((passed) => !passed).length
console.log(`\n${results.length - failed} of ${results.length} checks passed`)
process.exit(failed ? 1 : 0)
