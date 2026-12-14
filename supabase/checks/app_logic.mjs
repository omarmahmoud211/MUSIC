// Checks the app's own maths and helpers, with made-up input: color
// conversion, the five-color palette, the blur, saving-by-itself, telling an
// MP3 from other files, the audio analysis file, song titles and lengths, the
// tracklist, the upload queue, the release themes, the player, the lyrics, the drop times, the install guide, the counting of listens, the rules, the stats, the drop-off map, the shuffle lock, the waveform, the visualizers and loop videos. No server is contacted
// and nothing is uploaded.
//
// Run it with:   npm run logic:check

import { readFileSync } from 'node:fs'
import { analyzeAudio, ANALYSIS_VERSION, BAND_COUNT, createFft, encodeAnalysis, FRAMES_PER_SECOND, parseAnalysis, PEAK_COUNT } from '../../src/lib/analysis.ts'
import { blurPixels } from '../../src/lib/blur.ts'
import { countVisit, installWay, NO_VISITS, readVisits, REMIND_ON_VISIT, shouldRemind, VISIT_GAP_MS } from '../../src/lib/installRules.ts'
import { AVATAR_COLORS, AVATAR_EMOJI, NAME_MAX, nameProblem } from '../../src/lib/profileRules.ts'
import { chroma, distance, hexToRgb, isHex, labToRgb, rgbToLab, toHex } from '../../src/lib/color.ts'
import {
  clearFrom,
  clearTime,
  directionOf,
  fromPlain,
  isLrc,
  isSynced,
  lastTimed,
  lineAt,
  lrcStamp,
  LYRIC_LINE_MAX,
  LYRIC_LINES_MAX,
  mergeText,
  nextToTime,
  nudge,
  NUDGE_SECONDS,
  outOfOrder,
  parseLrc,
  parseLyrics,
  setTime,
  shiftAll,
  stamp,
  timingProgress,
  toLrc,
  toPlain,
} from '../../src/lib/lyrics.ts'
import {
  EXTRA_AUDIO_MAX_BYTES,
  EXTRA_KINDS,
  EXTRA_RULES,
  EXTRA_TITLE_MAX,
  extraAudioPath,
  extraAudioProblem,
  extraFolder,
  extraImagePath,
  extraVideoPath,
  GROUP_GOAL_DEFAULT,
  isRule,
  kindLabel,
  kindsFor,
  LISTENS_DEFAULT,
  lockedLine,
  lockedShare,
  nextPhotoNumber,
  parseThreshold,
  photosIn,
  photoSize,
  ruleOf,
  ruleProblem as extraRuleProblem,
  ruleSentence,
  tidyTitle,
} from '../../src/lib/extraInfo.ts'
import { byEdition, deluxeDrop, isNew, isOut, listMixes, MIX_NAME_MAX, mixCount, NEW_DAYS, oldestFirst, tidyMixName, withMix } from '../../src/lib/versionInfo.ts'
import {
  effectLabel,
  extrasCount,
  HIT_LONGEST_MS,
  HIT_SHORTEST_MS,
  hitTime,
  isEffect,
  keepExtras,
  LINE_NOTE_MAX,
  LYRIC_EFFECTS,
  MOMENT_WINDOW_SECONDS,
  momentDue,
  setEffect,
  setNote,
  toSaved,
} from '../../src/lib/lyrics.ts'
import { inspectMp3 } from '../../src/lib/mp3.ts'
import { cairoFields, cairoInstant, countdown, plannedAt, releaseState, SCHEDULE_AHEAD_MS, TEASER_MAX } from '../../src/lib/schedule.ts'
import { extractPalette, PALETTE_SIZE } from '../../src/lib/palette.ts'
import { allSaved, createSaver } from '../../src/lib/saver.ts'
import {
  formatBytes,
  formatDuration,
  formatFeatures,
  formatTotal,
  moved,
  parseFeatures,
  SONG_TITLE_MAX,
  suggestType,
  titleFromFileName,
  typeAfterCountChange,
} from '../../src/lib/songs.ts'
import { buildTheme, contrast, DEFAULT_THEME, luminance, picksOf, READABLE, themeVariables } from '../../src/lib/theme.ts'
import { createTracklist } from '../../src/lib/tracklist.ts'
import { createTrackQueue } from '../../src/lib/trackQueue.ts'
import { plural } from '../../src/lib/words.ts'
import { clock } from '../../src/player/clock.ts'
import { ruleExample, ruleProblem, RULES, SHUFFLE_LOCK, stepped, typedNumber } from '../../src/lib/rulesInfo.ts'
import { barShare, finishRate, listenedFor, peopleOf, pilesBy, rateText, timeAgo, totalsOf } from '../../src/lib/statsInfo.ts'
import { clockAt, dropoffSummary, filled, hundred, outline, partAt, sideNumbers, stopsOf, stretches, worstStop } from '../../src/lib/dropoff.ts'
import { createListens, SEND_TRIES } from '../../src/player/listens.ts'
import { createLocks } from '../../src/player/locks.ts'
import { createUnlocks } from '../../src/extras/unlockStore.ts'
import { behindCount, extraName, goalLine, goalsOf, groupExtras, lockedDetail, looksOf, namesLine, newlyOpen, opensInSheet, revealKind, revealTitle } from '../../src/lib/extraView.ts'
import { readSeen, withSeen } from '../../src/lib/unlockSeen.ts'
import { emptyShelf, shelfCount, stubLine, stubNumber, stubOutOf, stubPraise, stubRows, stubsOf } from '../../src/lib/stubInfo.ts'
import { createStage } from '../../src/stage/stage.ts'
import { formatSize, LOOP_MAX_BYTES, LOOP_MAX_SECONDS, LOOP_SLACK_SECONDS, loopFacts, loopFileProblem, loopLengthProblem, loopPath, looksLikeMp4 } from '../../src/lib/loopVideo.ts'
import {
  cardTime,
  COVER_MS,
  hasNote,
  INTRO_MAX_BYTES,
  introFileProblem,
  introLengthProblem,
  introVideoPath,
  newlyCompleted,
  NOTE_AUDIO_MAX_BYTES,
  NOTE_MAX,
  noteAudioKind,
  noteAudioLengthProblem,
  noteAudioPath,
  noteAudioProblem,
  noteTime,
  rollsCredits,
  rollSeconds,
  ROLL_SHORTEST_SECONDS,
  ROLL_SPEED,
  soundFacts,
  tourCards,
  TRACK_STAGGER_MS,
  tracksTime,
} from '../../src/lib/tourInfo.ts'
import { barCount, barLeft, WAVE_BAR, WAVE_FLOOR, WAVE_GAP, waveBars } from '../../src/lib/waveform.ts'
import { autoStyle, bassOf, DRIFT_FAST, DRIFT_SLOW, energyOf, follow, frameCount, highsOf, isSetting, levelsAt, loudestStart, makeParticles, midsOf, seeded, stepParticles, styleFor, styleLabel, visualizerColors, VISUALIZER_STYLES } from '../../src/lib/visualizer.ts'
import { lockChoiceOf, lockHint, lockLabel, lockShare, locksShuffle, progressOf, shuffleLockOf } from '../../src/lib/progressInfo.ts'
import { CANNOT_PLAY, createPlayer, NOT_AVAILABLE } from '../../src/player/player.ts'
import { following, nextRepeat, playOrder, preceding, upNext } from '../../src/player/queue.ts'
import { wavFile } from './lib/songs.mjs'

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

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const show = (value) => JSON.stringify(value)

// --- Is it an MP3? -------------------------------------------------------------
// The test song: one second of a low note, one of silence, one of a high note.
const fixture = new Uint8Array(readFileSync(new URL('./fixtures/tones.mp3', import.meta.url)))
{
  const info = inspectMp3(fixture)
  check(
    'the test song is recognised as an MP3: 320 kbps, 44.1 kHz, stereo',
    info?.bitrate === 320 && info.sampleRate === 44100 && info.channels === 2 && info.tagBytes === 45,
    show(info),
  )
  check('it still is without the tag in front of it', inspectMp3(fixture.subarray(45))?.tagBytes === 0)

  // A big tag in front, the way a file with a picture inside it has one.
  const tagSize = 300_000
  const tagged = new Uint8Array(10 + tagSize + fixture.length - 45)
  tagged.set([0x49, 0x44, 0x33, 4, 0, 0, (tagSize >> 21) & 0x7f, (tagSize >> 14) & 0x7f, (tagSize >> 7) & 0x7f, tagSize & 0x7f])
  tagged.set(fixture.subarray(45), 10 + tagSize)
  check('and with a big picture stored in front of the sound', inspectMp3(tagged)?.tagBytes === 10 + tagSize, show(inspectMp3(tagged)))

  check('a WAV file is not taken for an MP3', inspectMp3(wavFile()) === null)

  const roll = dice(5)
  const noise = Uint8Array.from({ length: 200_000 }, () => Math.floor(roll() * 256))
  const text = new TextEncoder().encode('these are words, not a song. '.repeat(500))
  // The first four bytes of an MP3 frame, with nothing real after them.
  const lucky = new Uint8Array(8000)
  lucky.set([0xff, 0xfb, 0x90, 0x00])
  check(
    'neither are random bytes, plain words, an empty file, or four lucky bytes',
    inspectMp3(noise) === null && inspectMp3(text) === null && inspectMp3(new Uint8Array(0)) === null && inspectMp3(lucky) === null,
  )
}

// --- Audio analysis: the maths ---------------------------------------------------
{
  // The fast transform against the slow textbook sum.
  const size = 64
  const fft = createFft(size)
  const re = Float64Array.from({ length: size }, (_, n) => Math.sin(n * 0.7) + 0.3 * Math.cos(n * 2.1) + (n % 5) / 7)
  const im = new Float64Array(size)
  const slow = Array.from({ length: size }, (_, k) => {
    let r = 0
    let i = 0
    for (let n = 0; n < size; n++) {
      r += re[n] * Math.cos((2 * Math.PI * k * n) / size)
      i -= re[n] * Math.sin((2 * Math.PI * k * n) / size)
    }
    return [r, i]
  })
  fft.transform(re, im)
  const worst = Math.max(...slow.map(([r, i], k) => Math.hypot(r - re[k], i - im[k])))
  check('the fast transform gives the same numbers as the slow textbook sum', worst < 1e-9, `off by ${worst}`)

  const tone = Float64Array.from({ length: size }, (_, n) => Math.cos((2 * Math.PI * 5 * n) / size))
  const none = new Float64Array(size)
  fft.transform(tone, none)
  const strength = Array.from(tone, (value, k) => Math.hypot(value, none[k]))
  check('one pure pitch lands in one slot only', Math.abs(strength[5] - 32) < 1e-9 && strength.every((value, k) => k === 5 || k === size - 5 || value < 1e-9), show(strength.map((value) => Math.round(value))))
  let refused = false
  try {
    createFft(48)
  } catch {
    refused = true
  }
  check('a size that is not a power of two is refused', refused)
}

// --- Audio analysis: a made-up song ----------------------------------------------
const RATE = 44100
// Like the test song: a low note (110 Hz), silence, a high note (3520 Hz, half as loud).
const threeParts = Float32Array.from({ length: RATE * 3 }, (_, n) => {
  const t = n / RATE
  return t < 1 ? 0.5 * Math.sin(2 * Math.PI * 110 * t) : t < 2 ? 0 : 0.25 * Math.sin(2 * Math.PI * 3520 * t)
})
const frameOf = (analysis, frame) => [...analysis.levels.subarray(frame * BAND_COUNT, (frame + 1) * BAND_COUNT)]
const loudestBand = (levels) => levels.indexOf(Math.max(...levels))
{
  const analysis = await analyzeAudio([threeParts, threeParts], RATE)
  check(
    `three seconds give ${PEAK_COUNT} peaks and ${3 * FRAMES_PER_SECOND} moments of ${BAND_COUNT} bands`,
    analysis.duration === 3 && analysis.peaks.length === PEAK_COUNT && analysis.levels.length === 3 * FRAMES_PER_SECOND * BAND_COUNT,
    `${analysis.duration} s, ${analysis.peaks.length} peaks, ${analysis.levels.length} levels`,
  )
  const low = frameOf(analysis, 10)
  const quiet = frameOf(analysis, 30)
  const high = frameOf(analysis, 50)
  check('the low note lights a low band, at full strength', loudestBand(low) === 2 && low[2] === 255 && low.slice(6).every((level) => level === 0), low.join(' '))
  check('the silence lights nothing', quiet.every((level) => level === 0), quiet.join(' '))
  check(
    'the high note lights a high band, a little weaker because it is half as loud',
    loudestBand(high) === 11 && high[11] >= 215 && high[11] <= 245 && high.slice(0, 9).every((level) => level === 0),
    high.join(' '),
  )
  const third = PEAK_COUNT / 3
  const part = (k) => [...analysis.peaks.subarray(Math.ceil(k * third) + 2, Math.floor((k + 1) * third) - 2)]
  const lowPart = part(0)
  const highPart = part(2)
  check('the waveform is tallest in the loud part', Math.max(...analysis.peaks) === 255 && Math.max(...lowPart) === 255, String(Math.max(...lowPart)))
  check('flat in the silence', part(1).every((peak) => peak === 0))
  check(
    'and lower and even in the half-as-loud part',
    Math.min(...highPart) >= 100 && Math.max(...highPart) <= 130 && Math.max(...highPart) - Math.min(...highPart) <= 3,
    `${Math.min(...highPart)} to ${Math.max(...highPart)}`,
  )

  const mono = await analyzeAudio([threeParts], RATE)
  check('one channel gives the same result as the same sound on both', show([...mono.levels]) === show([...analysis.levels]) && show([...mono.peaks]) === show([...analysis.peaks]))

  let turns = 0
  const withPauses = await analyzeAudio([threeParts, threeParts], RATE, {
    pause: async () => {
      turns += 1
    },
  })
  check('the work stops now and then to let the screen breathe, with the same result', turns > 5 && show([...withPauses.levels]) === show([...analysis.levels]), `${turns} pauses`)

  // The file.
  const text = encodeAnalysis(analysis)
  const file = JSON.parse(text)
  check(
    'the analysis file says what it holds',
    file.version === ANALYSIS_VERSION && file.duration === 3 && file.peaks.length === PEAK_COUNT && file.fps === FRAMES_PER_SECOND && file.bands === BAND_COUNT && file.range === 60 && typeof file.levels === 'string',
    text.slice(0, 120),
  )
  const back = parseAnalysis(text)
  check(
    'reading the file back gives exactly what went in',
    back !== null && back.duration === 3 && show([...back.peaks]) === show([...analysis.peaks]) && show([...back.levels]) === show([...analysis.levels]),
  )
  const broken = [
    'not a file at all',
    'null',
    '[]',
    show({ ...file, version: 2 }),
    show({ ...file, bands: 8 }),
    show({ ...file, fps: 30 }),
    show({ ...file, peaks: file.peaks.slice(1) }),
    show({ ...file, peaks: [300, ...file.peaks.slice(1)] }),
    show({ ...file, levels: file.levels.slice(0, 20) }),
    show({ ...file, levels: 7 }),
    show({ ...file, duration: 'long' }),
  ]
  check('a file of another kind, or a damaged one, is refused instead of trusted', broken.every((damaged) => parseAnalysis(damaged) === null), show(broken.map((damaged) => parseAnalysis(damaged) === null)))
}
{
  const silent = await analyzeAudio([new Float32Array(RATE)], RATE)
  check('pure silence gives all zeros', silent.peaks.every((peak) => peak === 0) && silent.levels.every((level) => level === 0) && silent.levels.length === FRAMES_PER_SECOND * BAND_COUNT)
  const nothing = await analyzeAudio([new Float32Array(0)], RATE)
  check('no sound at all does not break it', nothing.duration === 0 && nothing.levels.length === 0 && parseAnalysis(encodeAnalysis(nothing))?.levels.length === 0)

  // A very quiet recording must stay quiet instead of being turned all the way up.
  const whisper = Float32Array.from({ length: RATE }, (_, n) => 0.001 * Math.sin((2 * Math.PI * 440 * n) / RATE))
  const quiet = await analyzeAudio([whisper], RATE)
  const top = Math.max(...quiet.levels)
  check('a whisper-quiet song is not blown up to full strength', top >= 160 && top <= 180, String(top))

  // One loud burst in a minute of soft music must not flatten everything else.
  const minute = Float32Array.from({ length: RATE * 60 }, (_, n) => 0.05 * Math.sin((2 * Math.PI * 440 * n) / RATE))
  const middle = Math.round((600 + 0.5) * (RATE / FRAMES_PER_SECOND))
  for (let n = middle - 880; n < middle + 880; n++) minute[n] = Math.sin((2 * Math.PI * 440 * n) / RATE)
  const soft = await analyzeAudio([minute], RATE)
  const usual = frameOf(soft, 300)
  check('one loud burst does not flatten the rest of the song', Math.max(...usual) >= 250, usual.join(' '))

  // Three minutes of sound, like a real song.
  const roll = dice(21)
  const long = Float32Array.from({ length: RATE * 180 }, (_, n) => 0.4 * Math.sin(n * 0.05) + 0.2 * (roll() - 0.5))
  const started = performance.now()
  const song = await analyzeAudio([long, long], RATE)
  const took = performance.now() - started
  const size = encodeAnalysis(song).length
  check('a three-minute song is analysed in a few seconds at most', took < 4000, `${Math.round(took)} ms`)
  check('and its analysis file stays under 100 kB', size < 100_000 && song.levels.length === 180 * FRAMES_PER_SECOND * BAND_COUNT, `${size} characters`)
}

// --- Song titles, featured artists, lengths ---------------------------------------
{
  const titles = {
    '01 - My_Song (final).mp3': 'My Song (final)',
    '03. Third.MP3': 'Third',
    '12) Twelve.mp3': 'Twelve',
    '7 Rings.mp3': '7 Rings',
    '1.5 Degrees.mp3': '1.5 Degrees',
    '  spaced   out  .mp3': 'spaced out',
    'أغنية جديدة.mp3': 'أغنية جديدة',
    'no ending': 'no ending',
    '.mp3': '',
  }
  const got = Object.keys(titles).map(titleFromFileName)
  check('a file name becomes a tidy first title', show(got) === show(Object.values(titles)), show(got))
  check(`a very long file name is cut to ${SONG_TITLE_MAX} letters`, titleFromFileName(`${'x'.repeat(300)}.mp3`).length === SONG_TITLE_MAX)

  const names = parseFeatures(' Name One ,name one, Second;  Third ، رابع\nFifth,,')
  check('featured artists are read from commas, Arabic commas, semicolons and new lines, each name once', show(names) === show(['Name One', 'Second', 'Third', 'رابع', 'Fifth']), show(names))
  check('at most ten names, each at most 60 letters', parseFeatures(Array.from({ length: 14 }, (_, i) => `Artist ${i}`).join(',')).length === 10 && parseFeatures('y'.repeat(90))[0].length === 60)
  check('and written back with commas', formatFeatures(names) === 'Name One, Second, Third, رابع, Fifth' && show(parseFeatures(formatFeatures(names))) === show(names) && parseFeatures('  ').length === 0)

  const lengths = [formatDuration(187_324), formatDuration(3_727_000), formatDuration(0), formatDuration(59_500), formatDuration(3030)]
  check('lengths read like a clock', show(lengths) === show(['3:07', '1:02:07', '0:00', '1:00', '0:03']), show(lengths))
  const totals = [formatTotal(42_000), formatTotal(1_052_000), formatTotal(3_900_000), formatTotal(3_600_000), formatTotal(59_600)]
  check('the length of a whole release is said in words', show(totals) === show(['42 sec', '18 min', '1 hr 5 min', '1 hr', '1 min']), show(totals))
  const sizes = [formatBytes(7.5 * 1024 * 1024), formatBytes(50 * 1024 * 1024), formatBytes(300 * 1024), formatBytes(10)]
  check('file sizes too', show(sizes) === show(['7.5 MB', '50 MB', '300 kB', '1 kB']), show(sizes))
  check('"1 track" but "3 tracks"', plural(1, 'track', 'tracks') === '1 track' && plural(3, 'track', 'tracks') === '3 tracks' && plural(0, 'track', 'tracks') === '0 tracks')

  const types = [0, 1, 2, 6, 7, 20].map(suggestType)
  check('1 track is a single, 2 to 6 an EP, 7 or more an album', show(types) === show(['single', 'single', 'ep', 'ep', 'album', 'album']), show(types))
  const follows = [typeAfterCountChange('single', 1, 2), typeAfterCountChange('ep', 6, 7), typeAfterCountChange('album', 7, 6), typeAfterCountChange('ep', 2, 1)]
  check('the type follows the number of tracks up and down', show(follows) === show(['ep', 'album', 'ep', 'single']), show(follows))
  const stays = [typeAfterCountChange('album', 1, 2), typeAfterCountChange('single', 6, 7), typeAfterCountChange('single', 0, 1), typeAfterCountChange('ep', 2, 3)]
  check('but a type picked by hand stays, and nothing changes when nothing needs to', stays.every((next) => next === null), show(stays))

  const letters = ['a', 'b', 'c', 'd']
  const moves = [moved(letters, 0, 2), moved(letters, 3, 0), moved(letters, 1, 1), moved(letters, 1, 99), moved(letters, 9, 0)].map((list) => list.join(''))
  check('moving an item gives a new list in the new order', show(moves) === show(['bcad', 'dabc', 'abcd', 'acdb', 'abcd']) && letters.join('') === 'abcd', show(moves))
}

// --- The tracklist ---------------------------------------------------------------
{
  const track = (songId) => ({ songId, title: `Song ${songId}`, features: [], versionId: `v-${songId}`, durationMs: 1000 })
  // A pretend server: keeps its own order, remembers what it was asked, answers
  // after a moment, and can be told to fail.
  const pretend = (ids = 'abc') => {
    const box = { rows: [...ids].map(track), calls: [], failing: {}, notified: 0 }
    box.list = createTracklist({
      load: async () => {
        box.calls.push('load')
        await pause(10)
        if (box.failing.load) throw new Error('no connection')
        return box.rows.map((row) => ({ ...row }))
      },
      reorder: async (songIds) => {
        box.calls.push(`reorder ${songIds.join('')}`)
        await pause(10)
        if (box.failing.reorder) throw new Error('the order was refused')
        box.rows = songIds.map((id) => box.rows.find((row) => row.songId === id))
      },
      remove: async (songId) => {
        box.calls.push(`remove ${songId}`)
        await pause(10)
        if (box.failing.remove) throw new Error('the removal was refused')
        box.rows = box.rows.filter((row) => row.songId !== songId)
      },
    })
    box.list.subscribe(() => (box.notified += 1))
    box.order = () => box.list.state().tracks.map((item) => item.songId).join('')
    return box
  }

  let s = pretend()
  const first = s.list.state()
  check('a tracklist starts out loading, with nothing in it', first.status === 'loading' && first.tracks.length === 0 && s.list.state() === first)
  await s.list.load()
  check('then shows the tracks in the server order, and tells the screen', s.list.state().status === 'ready' && s.order() === 'abc' && s.notified > 0, s.order())

  s.list.move(0, 2)
  check('a move shows at once, before the server has answered', s.order() === 'bca' && s.list.state().savingOrder === true && !s.calls.some((call) => call.startsWith('reorder')), show(s.calls))
  await s.list.settled()
  check('and is then saved as the whole new order', show(s.calls) === show(['load', 'reorder bca']) && s.list.state().savingOrder === false && s.rows.map((row) => row.songId).join('') === 'bca', show(s.calls))

  s = pretend()
  await s.list.load()
  s.list.move(0, 1)
  s.list.move(1, 2)
  s.list.move(0, 2)
  await s.list.settled()
  check('several quick moves are saved once, as the last order', show(s.calls) === show(['load', `reorder ${s.order()}`]) && s.order() === 'cab', show(s.calls))
  s.list.move(0, 1)
  await pause(3)
  s.list.move(1, 2)
  check('a move made while a save is on its way waits its turn', s.calls.filter((call) => call.startsWith('reorder')).length === 2 && s.list.state().savingOrder === true, show(s.calls))
  await s.list.settled()
  check('and is saved right after, so the newest order wins', s.calls.at(-1) === `reorder ${s.order()}` && s.rows.map((row) => row.songId).join('') === s.order() && s.list.state().savingOrder === false, show(s.calls))
  const before = s.calls.length
  s.list.move(1, 1)
  s.list.move(0, 7)
  s.list.move(-1, 0)
  await s.list.settled()
  check('a move to the same place, or off the list, does nothing', s.calls.length === before && s.list.state().savingOrder === false)

  s = pretend()
  await s.list.load()
  s.failing.reorder = true
  s.list.move(0, 2)
  await s.list.settled()
  check(
    'when the server refuses a new order, the screen says so and shows the real order again',
    s.order() === 'abc' && s.list.state().problem === 'the order was refused' && s.list.state().savingOrder === false,
    show(s.list.state()),
  )
  s.failing.reorder = false
  s.list.move(0, 1)
  check('the message goes away with the next move', s.list.state().problem === null)
  await s.list.settled()

  // A song that is being added while the order changes.
  s = pretend()
  await s.list.load()
  const adding = s.list.add(async () => {
    await pause(30)
    s.rows.push(track('d'))
    return track('d')
  })
  s.list.move(0, 1)
  check('while a song is being added, a move still shows at once', s.order() === 'bac')
  await adding
  await s.list.settled()
  check('and the saved order includes the new song', s.calls.at(-1) === 'reorder bacd' && s.order() === 'bacd', show(s.calls))
  await s.list.add(async () => track('d'))
  check('a song that is already listed is not listed twice', s.order() === 'bacd')
  let reason = ''
  await s.list.add(async () => {
    throw new Error('the upload is gone')
  }).catch((error) => (reason = error.message))
  check('a song the server refuses is not listed, and the reason is passed on', reason === 'the upload is gone' && s.order() === 'bacd')

  // Removing.
  s = pretend()
  await s.list.load()
  const removing = s.list.remove('a')
  s.list.move(1, 2)
  check('a track stays on screen until the server has really removed it', s.order() === 'acb')
  await removing
  await s.list.settled()
  check('a new order made during a removal leaves the removed track out', show(s.calls) === show(['load', 'remove a', 'reorder cb']) && s.order() === 'cb', show(s.calls))
  s.failing.remove = true
  reason = ''
  await s.list.remove('c').catch((error) => (reason = error.message))
  check('a removal the server refuses keeps the track and passes the reason on', reason === 'the removal was refused' && s.order() === 'cb')

  s.list.patch('b', { title: 'New name', features: ['Guest'] })
  const patched = s.list.state().tracks
  check('a typed title shows on its own track only', patched[1].title === 'New name' && patched[1].features[0] === 'Guest' && patched[0].title === 'Song c')

  s = pretend()
  s.failing.load = true
  await s.list.load()
  check('a tracklist that cannot load says why', s.list.state().status === 'failed' && s.list.state().message === 'no connection')
  s.failing.load = false
  const again = s.list.load()
  check('trying again shows loading', s.list.state().status === 'loading')
  await again
  check('and then the tracks', s.list.state().status === 'ready' && s.order() === 'abc')
}

// --- The songs being added ----------------------------------------------------------
{
  const log = []
  const queue = createTrackQueue(async (file, report, signal) => {
    log.push(`start ${file.name}`)
    report('reading')
    await pause(10)
    if (file.broken) throw new Error('That file is not an MP3.')
    report('uploading', file.progress ?? 0.5)
    await pause(file.slow ?? 10)
    if (signal.aborted) {
      log.push(`stopped ${file.name}`)
      throw new Error('stopped')
    }
    report('saving')
    await pause(5)
    log.push(`done ${file.name}`)
  })
  let notified = 0
  queue.subscribe(() => (notified += 1))
  const stages = () => queue.jobs().map((job) => `${job.name}:${job.stage}`).join(' ')
  const idle = () => new Promise((resolve) => {
    const look = () => (queue.jobs().every((job) => job.stage === 'failed') ? resolve() : setTimeout(look, 5))
    look()
  })

  check('the list of songs being added starts empty', queue.jobs().length === 0 && queue.jobs() === queue.jobs())
  const bad = { name: 'b.wav', broken: true }
  queue.add([{ name: 'a.mp3' }, bad, { name: 'c.mp3', progress: 1.7 }])
  check('picked songs are worked on one at a time, in order', stages() === 'a.mp3:reading b.wav:waiting c.mp3:waiting' && notified > 0, stages())
  await pause(15)
  check('the screen is told how far the upload is', queue.jobs()[0].stage === 'uploading' && queue.jobs()[0].progress === 0.5, show(queue.jobs()[0]))
  await idle()
  check('a song that is done leaves the list', !stages().includes('a.mp3') && !stages().includes('c.mp3'), stages())
  check(
    'a file that fails stays, with its reason, and does not hold up the others',
    stages() === 'b.wav:failed' && queue.jobs()[0].message === 'That file is not an MP3.' && show(log) === show(['start a.mp3', 'done a.mp3', 'start b.wav', 'start c.mp3', 'done c.mp3']),
    show(log),
  )

  bad.broken = false
  queue.retry(queue.jobs()[0].id)
  check('Try again puts it back in line', stages() === 'b.wav:reading' && queue.jobs()[0].message === null, stages())
  await idle()
  check('and this time it goes through', queue.jobs().length === 0 && log.at(-1) === 'done b.wav', show(log))

  // Taking songs off the list.
  log.length = 0
  queue.add([{ name: 'd.mp3', slow: 40 }, { name: 'e.mp3' }, { name: 'f.mp3' }])
  const [d, e] = queue.jobs()
  queue.dismiss(e.id)
  check('a waiting song that is cancelled never starts', stages() === 'd.mp3:reading f.mp3:waiting', stages())
  await pause(20)
  queue.dismiss(d.id)
  check('cancelling the song in progress takes it off the list at once', stages() === 'f.mp3:waiting' || stages().startsWith('f.mp3:'), stages())
  await idle()
  check('its work is told to stop, and the next song carries on', show(log) === show(['start d.mp3', 'stopped d.mp3', 'start f.mp3', 'done f.mp3']) && queue.jobs().length === 0, show(log))

  queue.add([{ name: 'g.mp3', progress: 1.7, slow: 30 }])
  await pause(15)
  check('progress never shows more than 100%', queue.jobs()[0].progress === 1, show(queue.jobs()[0]))
  await idle()

  log.length = 0
  queue.add([{ name: 'h.mp3', slow: 40 }, { name: 'i.mp3' }])
  await pause(20)
  queue.stop()
  check('closing the screen empties the list', queue.jobs().length === 0)
  await pause(80)
  check('stops the song in progress, and starts no other', show(log) === show(['start h.mp3', 'stopped h.mp3']), show(log))
  queue.add([{ name: 'j.mp3' }])
  await idle()
  check('the list still works afterwards', log.at(-1) === 'done j.mp3' && queue.jobs().length === 0, show(log))
}

// --- Release themes ---------------------------------------------------------------
{
  const show = (value) => JSON.stringify(value)
  check('black on white stands out 21 to 1, and a color from itself 1 to 1', Math.abs(contrast('#000000', '#ffffff') - 21) < 1e-9 && contrast('#3366cc', '#3366cc') === 1)
  check('brightness runs from 0 for black to 1 for white', luminance('#000000') === 0 && Math.abs(luminance('#ffffff') - 1) < 1e-9)
  check('with no cover and no picks, the app keeps its own look', buildTheme(null) === DEFAULT_THEME && buildTheme(null, {}) === DEFAULT_THEME)
  const own = DEFAULT_THEME
  check(
    "the app's own look is readable",
    [own.text, own.muted, own.accent].every((color) => [own.background, own.deep, own.surface].every((under) => contrast(color, under) >= READABLE)) && contrast(own.onAccent, own.accent) >= READABLE,
  )

  // Every color of a theme can be read on its page.
  const problems = (theme, picks = {}) => {
    const found = []
    for (const [name, value] of Object.entries(theme)) if (!isHex(value)) found.push(`${name} is not a color: ${value}`)
    for (const name of ['text', 'muted', 'accent']) {
      if (contrast(theme[name], theme.background) < READABLE) found.push(`${name} on the background: ${contrast(theme[name], theme.background).toFixed(2)}`)
      if (contrast(theme[name], theme.deep) < READABLE) found.push(`${name} further down the page: ${contrast(theme[name], theme.deep).toFixed(2)}`)
      if (contrast(theme[name], theme.surface) < READABLE) found.push(`${name} on a card: ${contrast(theme[name], theme.surface).toFixed(2)}`)
    }
    // A card can be told from the page, or is the page.
    if (theme.surface !== theme.background && contrast(theme.surface, theme.background) < 1.04) found.push(`cards look like the page: ${contrast(theme.surface, theme.background).toFixed(3)}`)
    if (contrast(theme.onAccent, theme.accent) < READABLE) found.push(`words on the accent: ${contrast(theme.onAccent, theme.accent).toFixed(2)}`)
    if (picks.background && theme.background !== picks.background) found.push('the picked background was changed')
    return found
  }

  // Made-up colors that are the same on every run.
  let seed = 20261214
  const random = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0
    return seed / 2 ** 32
  }
  const color = () => toHex([0, 1, 2].map(() => Math.floor(random() * 256)))
  const palette = () => [0, 1, 2, 3, 4].map(color)

  const covers = {
    'a white cover': ['#ffffff', '#f2f2f2', '#e0e0e0', '#cccccc', '#b3b3b3'],
    'a black cover': ['#000000', '#0d0d0d', '#1a1a1a', '#262626', '#333333'],
    'a grey cover': ['#808080', '#6e6e6e', '#929292', '#5c5c5c', '#a4a4a4'],
    'a bright yellow cover': ['#ffe600', '#fff27a', '#ccb800', '#fffbd1', '#998a00'],
    'a deep blue cover': ['#0a1a5c', '#12309e', '#060d2e', '#2f55d4', '#8aa0ee'],
    'a red and teal cover': ['#c1121f', '#0b7a75', '#f1e9da', '#19323c', '#f4a261'],
  }
  const bad = Object.entries(covers).flatMap(([name, colors]) => problems(buildTheme(colors)).map((problem) => `${name}: ${problem}`))
  check('every kind of cover gives a page that can be read', bad.length === 0, bad.join(' | '))
  const dark = Object.values(covers).every((colors) => luminance(buildTheme(colors).background) < 0.12)
  check('by itself the page is always dark, whatever the cover', dark, show(Object.values(covers).map((colors) => buildTheme(colors).background)))

  let worst = []
  for (let i = 0; i < 400 && worst.length === 0; i++) {
    const colors = palette()
    worst = problems(buildTheme(colors)).map((problem) => `${show(colors)}: ${problem}`)
  }
  check('so do 400 made-up covers', worst.length === 0, worst.join(' | '))

  // Picks: any color at all, also ones that cannot work together.
  worst = []
  for (let i = 0; i < 600 && worst.length === 0; i++) {
    const colors = random() < 0.15 ? null : palette()
    const picks = {}
    if (random() < 0.7) picks.background = color()
    if (random() < 0.7) picks.accent = color()
    if (random() < 0.7) picks.text = color()
    if (!colors && Object.keys(picks).length === 0) picks.background = color()
    worst = problems(buildTheme(colors, picks), picks).map((problem) => `${show(colors)} with ${show(picks)}: ${problem}`)
  }
  check('and 600 made-up sets of picked colors, with the picked background kept as it is', worst.length === 0, worst.join(' | '))

  const hard = ['#777777', '#767676', '#7a7a7a', '#808080', '#ff0000', '#00ff00', '#0000ff', '#ffff00', '#ffffff', '#000000']
  const stuck = hard.flatMap((background) => problems(buildTheme(covers['a red and teal cover'], { background, accent: background, text: background }), { background }).map((problem) => `${background}: ${problem}`))
  check('even when all three picks are the same color', stuck.length === 0, stuck.join(' | '))

  const cover = covers['a red and teal cover']
  const auto = buildTheme(cover)
  check('the same cover always gives the same theme', show(buildTheme([...cover])) === show(auto))
  check('the accent comes from the most vivid color of the cover', (() => {
    const [red, green, blue] = hexToRgb(auto.accent)
    return red > green && red > blue
  })(), auto.accent)
  const greys = buildTheme(covers['a grey cover'])
  check('a cover of greys gets no color of its own: the text color is the accent', greys.accent === greys.text, show(greys))
  const kept = buildTheme(cover, { accent: '#ffd166', text: '#fffaf0' })
  check('picks that can be read are used exactly as picked', kept.accent === '#ffd166' && kept.text === '#fffaf0' && kept.background === auto.background, show(kept))
  const nudged = buildTheme(cover, { accent: '#3a0d0d' })
  check('a pick that cannot be read is made lighter, not thrown away', nudged.accent !== '#3a0d0d' && contrast(nudged.accent, nudged.background) >= READABLE && hexToRgb(nudged.accent)[0] > hexToRgb(nudged.accent)[2], nudged.accent)
  const light = buildTheme(cover, { background: '#f5efe6' })
  check('on a light picked background the words turn dark', luminance(light.text) < 0.1 && luminance(light.muted) < 0.3 && light.background === '#f5efe6', show(light))
  check('a pick without a cover works too', problems(buildTheme(null, { accent: '#ff4d6d' })).length === 0 && buildTheme(null, { accent: '#ff4d6d' }).accent === '#ff4d6d')

  check(
    'saved picks are read back, and anything that is not a color is left out',
    show(picksOf({ background: '#AABBCC', accent: 'red', text: 5, extra: '#112233' })) === show({ background: '#aabbcc' }) && show(picksOf(null)) === '{}' && show(picksOf('#aabbcc')) === '{}' && show(picksOf([])) === '{}',
    show(picksOf({ background: '#AABBCC', accent: 'red', text: 5, extra: '#112233' })),
  )
  const variables = themeVariables(auto)
  check('the page gets seven colors', Object.keys(variables).length === 7 && variables['--page'] === auto.background && variables['--ink'] === auto.text && variables['--on-accent'] === auto.onAccent, show(variables))
}

// ---------------------------------------------------------------------------
// The player (step 1.7): the play order, and the engine run with a stand-in
// for the sound element and for the signed links.
{
  const show = (value) => JSON.stringify(value)
  check('the repeat button goes off, all, one, off', show([nextRepeat('off'), nextRepeat('all'), nextRepeat('one')]) === show(['all', 'one', 'off']))
  check('without shuffle the order is the release order', show(playOrder(4, false, 2)) === show([0, 1, 2, 3]))
  let allFine = true
  for (let round = 0; round < 200; round++) {
    const length = 2 + (round % 9)
    const first = round % length
    const order = playOrder(length, true, first)
    if (order[0] !== first || order.length !== length || new Set(order).size !== length) allFine = false
  }
  check('with shuffle the chosen song comes first and every song plays once', allFine)
  const mixes = new Set(Array.from({ length: 40 }, () => show(playOrder(6, true, 0))))
  check('shuffle really mixes', mixes.size > 10, mixes.size)
  check('a queue of one song stays as it is', show(playOrder(1, true, 0)) === '[0]' && show(playOrder(0, true, 0)) === '[]')

  const order = [2, 0, 1]
  check('after a song comes the next in the order', following(order, 2, 'off', true) === 0 && following(order, 0, 'off', false) === 1)
  check('the last song ends the music with repeat off', following(order, 1, 'off', true) === null && following(order, 1, 'off', false) === null)
  check('with repeat all the order starts again', following(order, 1, 'all', true) === 2 && preceding(order, 2, 'all') === 1)
  check('with repeat one a song that ends plays again, but Next moves on', following(order, 0, 'one', true) === 0 && following(order, 0, 'one', false) === 1 && following(order, 1, 'one', false) === 2)
  check('Previous goes one back, and nowhere from the first song', preceding(order, 0, 'off') === 2 && preceding(order, 2, 'off') === null)
  check('what is up next follows the order', show(upNext(order, 2)) === '[0,1]' && show(upNext(order, 1)) === '[]' && following([], 0, 'all', true) === null)

  // A stand-in for the browser's sound element.
  const fakeSound = () => {
    const listeners = {}
    let address = ''
    const sound = {
      currentTime: 0,
      duration: NaN,
      ended: false,
      plays: 0,
      pauses: 0,
      // Set to the name of an error to make play() refuse.
      refuse: null,
      get src() {
        return address
      },
      set src(value) {
        address = value
        sound.currentTime = 0
        sound.ended = false
        sound.duration = NaN
      },
      addEventListener: (type, listener) => (listeners[type] ??= []).push(listener),
      emit: (type) => (listeners[type] ?? []).forEach((listener) => listener()),
      play() {
        sound.plays += 1
        if (!sound.refuse) return Promise.resolve()
        const error = new Error('refused')
        error.name = sound.refuse
        return Promise.reject(error)
      },
      pause() {
        sound.pauses += 1
        sound.emit('pause')
      },
      load() {},
      removeAttribute: (name) => {
        if (name === 'src') address = ''
      },
      // The song starts sounding.
      sounds(duration = 180) {
        sound.duration = duration
        sound.emit('playing')
      },
      // The song plays to its end.
      finish() {
        sound.currentTime = sound.duration
        sound.ended = true
        sound.emit('pause')
        sound.emit('ended')
      },
    }
    return sound
  }
  // A stand-in for the signed links. `missing` files get no link; `broken` makes the server fail.
  const fakeLinks = () => {
    const known = new Map()
    const links = {
      asked: [],
      forgotten: [],
      missing: new Set(),
      broken: false,
      known: (path) => known.get(path) ?? null,
      async get(paths) {
        links.asked.push(...paths)
        if (links.broken) throw new Error('No connection.')
        const found = new Map()
        for (const path of paths) {
          if (links.missing.has(path)) continue
          known.set(path, `link:${path}#${links.asked.length}`)
          found.set(path, known.get(path))
        }
        return found
      },
      forget(path) {
        links.forgotten.push(path)
        known.delete(path)
      },
    }
    return links
  }
  const song = (n) => ({
    songId: `song-${n}`,
    versionId: `mix-${n}`,
    title: `Song ${n}`,
    features: [],
    durationMs: 180000,
    audioPath: `songs/song-${n}/mix-${n}/audio.mp3`,
    releaseId: 'release',
    releaseTitle: 'Release',
    coverPath: null,
    theme: DEFAULT_THEME,
  })
  const three = [song(0), song(1), song(2)]
  const tick = () => new Promise((resolve) => setTimeout(resolve, 0))
  const setUp = () => {
    const sound = fakeSound()
    const links = fakeLinks()
    const player = createPlayer({ sound, links })
    return { sound, links, player, state: () => player.store.getState() }
  }
  // A player that is playing the first of three songs.
  const playing = async () => {
    const all = setUp()
    all.player.playQueue(three)
    await tick()
    all.sound.sounds()
    await tick()
    return all
  }

  {
    const { sound, links, player, state } = setUp()
    check('before anything is played the player is idle', state().status === 'idle' && state().index === -1 && show(player.position()) === show({ time: 0, duration: 0 }))
    player.toggle()
    player.next()
    player.previous()
    player.seek(10)
    check('its buttons do nothing then', state().status === 'idle' && sound.plays === 0)
    player.playQueue(three)
    check('a queue starts loading its first song', state().status === 'loading' && state().index === 0 && state().queue.length === 3 && sound.src === '')
    check('the time bar already knows the length of the song', show(player.position()) === show({ time: 0, duration: 180 }))
    await tick()
    check('the link arrives and the song is started', sound.src.startsWith(`link:${three[0].audioPath}`) && sound.plays === 1 && state().status === 'loading', sound.src)
    sound.sounds(181.5)
    check('once sound comes out the player says playing', state().status === 'playing')
    await tick()
    check('the link of the next song is fetched ahead of time', links.known(three[1].audioPath) !== null && links.known(three[2].audioPath) === null, show(links.asked))
    sound.currentTime = 42
    check('the time bar reads the sound itself', show(player.position()) === show({ time: 42, duration: 181.5 }))

    sound.finish()
    check('a song that ends starts the next one in the same breath', state().index === 1 && sound.src.startsWith(`link:${three[1].audioPath}`) && sound.plays === 2 && state().status === 'loading', `${state().index} ${sound.src} ${sound.plays}`)
    sound.sounds()
    await tick()
    sound.finish()
    sound.sounds()
    check('and so on to the last song', state().index === 2 && state().status === 'playing')
    sound.finish()
    check('the end of the queue stops the music on the last song', state().index === 2 && state().status === 'paused' && sound.plays === 3)
    player.toggle()
    check('play then starts the last song again', sound.plays === 4 && state().index === 2 && state().status === 'loading' && sound.currentTime === 0)
  }

  {
    const { sound, player, state } = await playing()
    player.toggle()
    check('pause stops the sound', state().status === 'paused' && sound.pauses === 1)
    player.toggle()
    check('play carries on with the same song, without loading it again', sound.plays === 2 && state().status === 'loading' && state().index === 0)
    sound.sounds()
    sound.emit('pause')
    check('a pause that comes from the phone shows as paused', state().status === 'paused')
    player.play()
    sound.sounds()
    sound.emit('waiting')
    check('a slow connection shows as loading', state().status === 'loading')
    sound.emit('playing')
    check('and as playing again when the sound is back', state().status === 'playing')

    player.next()
    check('Next goes to the second song', state().index === 1 && sound.plays === 4)
    sound.sounds()
    sound.currentTime = 2
    player.previous()
    check('Previous in the first seconds goes back one song', state().index === 0)
    sound.sounds()
    sound.currentTime = 50
    player.previous()
    check('Previous later on starts the song again', state().index === 0 && sound.currentTime === 0 && state().status === 'playing')
    player.previous()
    check('Previous on the first song starts it again', state().index === 0 && sound.currentTime === 0)
    player.jumpTo(2)
    sound.sounds()
    check('a song of the queue can be picked', state().index === 2 && state().status === 'playing')
    player.next()
    check('Next on the last song does nothing', state().index === 2 && state().status === 'playing')
    player.jumpTo(7)
    check('a song that is not in the queue cannot be picked', state().index === 2)

    player.seek(60)
    check('seeking moves the sound', sound.currentTime === 60)
    player.seek(999)
    check('seeking past the end stops just before it', sound.currentTime === 179.75, sound.currentTime)
    player.seek(-5)
    check('seeking before the start goes to the start', sound.currentTime === 0)
    const jumps = state().jumps
    sound.emit('seeked')
    check('a jump in the song is counted, so a paused time bar draws itself again', state().jumps === jumps + 1)
    check('the clock of the time bar never rounds up', show([clock(0), clock(59.9), clock(60), clock(187.4), clock(3725), clock(-3)]) === show(['0:00', '0:59', '1:00', '3:07', '1:02:05', '0:00']), show([clock(59.9), clock(3725)]))
  }

  {
    const { sound, player, state } = await playing()
    player.cycleRepeat()
    player.cycleRepeat()
    check('the repeat button is remembered', state().repeat === 'one')
    sound.finish()
    check('with repeat one the song plays again', state().index === 0 && sound.plays === 2 && state().status === 'loading')
    sound.sounds()
    player.cycleRepeat()
    player.cycleRepeat()
    player.jumpTo(2)
    sound.sounds()
    sound.finish()
    check('with repeat all the queue starts again after the last song', state().repeat === 'all' && state().index === 0 && state().status === 'loading')
    sound.sounds()
    player.previous()
    check('and Previous on the first song goes to the last', state().index === 2)
  }

  {
    const { sound, player, state } = await playing()
    player.jumpTo(1)
    sound.sounds()
    player.toggleShuffle()
    check('shuffle keeps the song that is playing and mixes the rest', state().shuffle && state().order[0] === 1 && show([...state().order].sort()) === '[0,1,2]' && state().index === 1 && sound.plays === 2, show(state().order))
    player.toggleShuffle()
    check('shuffle off gives the release order back', !state().shuffle && show(state().order) === '[0,1,2]' && state().index === 1)
    player.playQueue(three, { shuffle: true })
    check('a shuffled start plays any song first', state().order[0] === state().index && state().shuffle)
    player.playQueue(three, { index: 2 })
    check('shuffle stays on for the next queue, starting at the tapped song', state().shuffle && state().index === 2 && state().order[0] === 2)
    player.playQueue([])
    check('an empty queue changes nothing', state().queue.length === 3 && state().index === 2)
  }

  {
    const { sound, links, player, state } = setUp()
    player.playQueue(three)
    player.pause()
    await tick()
    check('paused before the song arrived: it stays quiet', sound.plays === 0 && state().status === 'paused' && sound.src !== '')
    player.toggle()
    check('and play starts it', sound.plays === 1 && state().status === 'loading')

    const late = setUp()
    late.player.playQueue(three)
    late.player.jumpTo(2)
    await tick()
    check('an answer for a song that is no longer wanted is dropped', late.state().index === 2 && late.sound.src.startsWith(`link:${three[2].audioPath}`) && late.sound.plays === 1, late.sound.src)

    const gone = setUp()
    gone.links.missing.add(three[0].audioPath)
    gone.player.playQueue(three)
    await tick()
    check('a song without a link says it is not available', gone.state().status === 'failed' && gone.state().message === NOT_AVAILABLE && gone.sound.plays === 0)
    gone.links.missing.clear()
    gone.player.toggle()
    await tick()
    check('play tries it again', gone.sound.plays === 1 && gone.state().status === 'loading' && gone.state().message === null)

    const offline = setUp()
    offline.links.broken = true
    offline.player.playQueue(three)
    await tick()
    check('no connection is said in words', offline.state().status === 'failed' && offline.state().message === 'No connection.')
    void links
  }

  {
    const { sound, links, player, state } = await playing()
    sound.currentTime = 75
    sound.emit('timeupdate')
    const before = sound.src
    sound.emit('error')
    check('a link that stopped working is dropped and a new one asked for', links.forgotten.includes(three[0].audioPath) && state().status === 'loading' && state().index === 0)
    await tick()
    check('the song carries on where it was', sound.src !== before && sound.src.startsWith(`link:${three[0].audioPath}`) && sound.currentTime === 75 && sound.plays === 2, `${sound.src} ${sound.currentTime}`)
    sound.emit('error')
    await tick()
    sound.emit('error')
    await tick()
    check('after two more tries it gives up and says so', state().status === 'failed' && state().message === CANNOT_PLAY && sound.plays === 3, `${state().status} ${sound.plays}`)
    player.toggle()
    await tick()
    check('play tries once more, from the same place', sound.plays === 4 && sound.currentTime === 75 && state().status === 'loading')
    sound.sounds()
    check('and it plays', state().status === 'playing' && state().message === null)

    player.stop()
    check('stop empties the player', state().status === 'idle' && state().queue.length === 0 && state().index === -1 && sound.src === '' && show(player.position()) === show({ time: 0, duration: 0 }))
    sound.emit('ended')
    sound.emit('error')
    check('and what the sound still reports is ignored', state().status === 'idle')
  }

  {
    const { sound, player, state } = setUp()
    sound.refuse = 'NotAllowedError'
    player.playQueue(three)
    await tick()
    await tick()
    check('a browser that wants a tap first leaves the song ready and paused', state().status === 'paused' && sound.src !== '' && state().message === null)
    sound.refuse = null
    player.toggle()
    sound.sounds()
    check('the play button then starts it', state().status === 'playing' && sound.plays === 2)
  }

  // What the player tells the counter of listens (step 2.1).
  {
    const calls = []
    const listens = {
      begin: (track) => calls.push(`begin ${track.songId}`),
      time: (seconds, sounding) => calls.push(`time ${seconds} ${sounding}`),
      jumped: () => calls.push('jumped'),
      paused: () => calls.push('paused'),
      finished: () => calls.push('finished'),
      stop: () => calls.push('stop'),
    }
    const moves = () => calls.filter((call) => !call.startsWith('time'))
    const sound = fakeSound()
    const player = createPlayer({ sound, links: fakeLinks(), listens })
    player.playQueue(three)
    await tick()
    check('choosing a song begins a pass through it', show(calls) === show(['begin song-0']), show(calls))
    sound.sounds()
    sound.currentTime = 1
    sound.emit('timeupdate')
    check('every move of the song’s clock is passed on, with whether it sounds', calls.at(-1) === 'time 1 true', calls.at(-1))
    player.seek(60)
    check('a seek is announced before the clock jumps', calls.at(-1) === 'jumped' && sound.currentTime === 60, calls.at(-1))
    player.pause()
    check('a pause is passed on', calls.at(-1) === 'paused', calls.at(-1))
    sound.emit('timeupdate')
    check('a clock that moves while paused is passed on as silent', calls.at(-1) === 'time 60 false', calls.at(-1))
    player.play()
    sound.sounds()

    calls.length = 0
    sound.currentTime = 75
    sound.emit('timeupdate')
    sound.emit('error')
    sound.emit('timeupdate')
    await tick()
    sound.sounds()
    check('trying a song again after a dropped connection is the same pass', show(calls) === show(['time 75 true']), show(calls))

    calls.length = 0
    sound.finish()
    await tick()
    check('a song that ends is finished, and the next one begins', show(moves()) === show(['finished', 'begin song-1']), show(calls))
    sound.sounds()
    calls.length = 0
    player.next()
    await tick()
    check('Next begins the following song', show(calls) === show(['begin song-2']), show(calls))
    sound.sounds()
    sound.currentTime = 10
    calls.length = 0
    player.previous()
    check('Previous back to the start of a song is a jump, not a new pass', show(calls) === show(['jumped']), show(calls))
    player.previous()
    await tick()
    check('Previous to the song before begins that one', show(calls) === show(['jumped', 'begin song-1']), show(calls))
    sound.sounds()
    player.cycleRepeat()
    player.cycleRepeat()
    calls.length = 0
    sound.finish()
    await tick()
    check('with repeat one, the song playing again is a new pass', show(moves()) === show(['finished', 'begin song-1']), show(calls))
    player.stop()
    check('stop is passed on', calls.includes('stop'), show(calls))

    const alone = fakeSound()
    const single = createPlayer({ sound: alone, links: fakeLinks(), listens })
    single.playQueue([three[0]])
    await tick()
    alone.sounds()
    calls.length = 0
    alone.finish()
    check('the last song of the queue just finishes', show(moves()) === show(['finished']), show(calls))
    single.play()
    await tick()
    check('playing it again after its end is a new pass', show(moves()) === show(['finished', 'begin song-0']), show(calls))
  }
  // The shuffle lock (step 2.5): what the app keeps of the server's answers,
  // and how the player obeys them.
  {
    const made = (heard, locked, more = {}) => ({ tracks: 3, heard, lockOn: true, locked, strict: false, completedAt: null, listenerNumber: null, ...more })
    const answers = { release: made(1, true) }
    const asked = []
    let hold = null
    const locks = createLocks(async (id) => {
      asked.push(id)
      if (hold) await hold
      if (answers[id] === 'fail') throw new Error('offline')
      return answers[id] ?? null
    })
    const sound = fakeSound()
    const player = createPlayer({ sound, links: fakeLinks(), shuffleLocked: (track) => locks.locked(track.releaseId) })
    locks.store.subscribe(() => player.checkShuffleLock())
    const state = () => player.store.getState()

    check('a release nothing is known of is not locked', locks.locked('release') === false && locks.known('release') === null && state().shuffleLocked === false)
    player.playQueue(three, { index: 1, shuffle: true })
    check('so shuffle works until the server has answered', state().shuffle && !state().shuffleLocked && state().order[0] === 1)
    await locks.refresh('release')
    check('the answer locks it: shuffle goes off and the songs are back in release order, with the same song playing', state().shuffleLocked && !state().shuffle && show(state().order) === '[0,1,2]' && state().index === 1, show(state()))
    player.toggleShuffle()
    check('the shuffle button does nothing while locked', !state().shuffle && show(state().order) === '[0,1,2]')
    player.playQueue(three, { shuffle: true })
    check('a shuffled start of a locked release plays it in order from the top', !state().shuffle && state().shuffleLocked && state().index === 0 && show(state().order) === '[0,1,2]')
    const open = three.map((track) => ({ ...track, releaseId: 'open' }))
    player.playQueue(open, { index: 2, shuffle: true })
    check('another release is not held back by it', state().shuffle && !state().shuffleLocked && state().order[0] === 2)
    player.playQueue(three, { index: 1 })
    check('back on the locked release shuffle is off again', !state().shuffle && state().shuffleLocked && state().index === 1 && show(state().order) === '[0,1,2]')
    player.playQueue([open[0], three[0]], { shuffle: true })
    check('one song of a locked release in the queue is enough to lock it', !state().shuffle && state().shuffleLocked)
    player.playQueue(three, { index: 1 })

    answers.release = made(3, false, { completedAt: '2026-12-14T10:00:00Z', listenerNumber: 2 })
    await locks.refresh('release')
    check('when the last track is heard the lock opens; shuffle stays off until it is asked for', !state().shuffleLocked && !state().shuffle && locks.known('release').listenerNumber === 2)
    player.toggleShuffle()
    check('and then the shuffle button works', state().shuffle && state().order[0] === 1)

    asked.length = 0
    let letGo
    hold = new Promise((resolve) => (letGo = resolve))
    const first = locks.refresh('release')
    const second = locks.refresh('release')
    locks.need('release')
    hold = null
    letGo()
    await first
    await second
    await tick()
    check('questions asked at the same moment share one, and one more follows for what changed meanwhile', asked.length === 2, show(asked))

    answers.release = 'fail'
    await locks.refresh('release')
    check('no answer leaves what was known', locks.known('release')?.heard === 3 && !locks.locked('release'))
    answers.release = made(3, false)

    asked.length = 0
    locks.need('release')
    locks.need('new')
    locks.need('new')
    await tick()
    check('a release is asked about by itself only when nothing is known of it', show(asked) === show(['new']), show(asked))
    check('a release the server has no answer for stays unknown', locks.known('new') === null)

    answers.late = made(0, true)
    hold = new Promise((resolve) => (letGo = resolve))
    const late = locks.refresh('late')
    locks.clear()
    check('logging out forgets it all', locks.known('release') === null && Object.keys(locks.store.getState()).length === 0)
    hold = null
    letGo()
    await late
    check('and an answer that arrives afterwards is dropped', locks.known('late') === null)

    answers.release = made(0, true)
    await locks.refresh('release')
    check('a lock closes on the player too', state().shuffleLocked && !state().shuffle)
    player.stop()
    check('stop clears the lock with everything else', !state().shuffleLocked && state().queue.length === 0)
  }

  // What the server says of a listener's progress, and the words made of it.
  {
    const row = { tracks: 7, heard: 4, lock_on: true, shuffle_locked: true, strict: false, completed_at: null, listener_number: null }
    check('the answer is read from a list of one row or from the row itself', show(progressOf([row])) === show(progressOf(row)) && show(progressOf(row)) === show({ tracks: 7, heard: 4, lockOn: true, locked: true, strict: false, completedAt: null, listenerNumber: null }))
    check('no row is no answer', progressOf([]) === null && progressOf(null) === null && progressOf(undefined) === null)
    check('odd values are tidied', show(progressOf({ tracks: '3', heard: 9, lock_on: 'yes', shuffle_locked: 1, strict: null, completed_at: 5, listener_number: 0 })) === show({ tracks: 3, heard: 3, lockOn: false, locked: false, strict: false, completedAt: null, listenerNumber: null }))
    check('a completion comes through', show(progressOf({ ...row, heard: 7, shuffle_locked: false, completed_at: '2026-12-14T10:00:00+00:00', listener_number: 2 })) === show({ tracks: 7, heard: 7, lockOn: true, locked: false, strict: false, completedAt: '2026-12-14T10:00:00+00:00', listenerNumber: 2 }))
    check('the locked button says how far the listener is', lockLabel({ tracks: 7, heard: 4, strict: false }) === '4 of 7 heard' && lockLabel({ tracks: 7, heard: 0, strict: false }) === '0 of 7 heard')
    check('and "in order" when the release wants that', lockLabel({ tracks: 7, heard: 2, strict: true }) === '2 of 7 heard in order')
    check('the hint says what opens it and how much is left', lockHint({ tracks: 7, heard: 4, strict: false }) === 'Shuffle opens once you have heard every track in full: 3 tracks to go.' && lockHint({ tracks: 7, heard: 6, strict: false }).endsWith(': 1 track to go.'))
    check('the strict hint names the order', lockHint({ tracks: 2, heard: 1, strict: true }) === 'Shuffle opens once you have heard every track in full, one after the other in order: 1 track to go.')
    check('the line along the button fills with the tracks heard', lockShare({ tracks: 4, heard: 1 }) === 0.25 && lockShare({ tracks: 4, heard: 4 }) === 1 && lockShare({ tracks: 0, heard: 0 }) === 0 && lockShare({ tracks: 2, heard: 5 }) === 1)
    check('a release follows the Rules screen, or says locked or not locked itself', show([null, true, false].map(lockChoiceOf)) === show(['rules', 'on', 'off']) && show(['rules', 'on', 'off'].map(shuffleLockOf)) === show([null, true, false]))
    check('its own choice wins over the Rules screen', locksShuffle('ep', true, false) && !locksShuffle('album', false, true) && locksShuffle('album', null, true) && !locksShuffle('ep', null, false))
    check('a single never locks shuffle', !locksShuffle('single', true, true) && !locksShuffle('single', null, true))
  }
}

// ---------------------------------------------------------------------------
// Lyrics (step 1.8): lines, their times, the timing tool's moves and LRC files.
{
  const show = (value) => JSON.stringify(value)
  const texts = (lines) => lines.map((line) => line.text)
  const times = (lines) => lines.map((line) => line.t)

  const pasted = fromPlain('  First line  \r\nSecond   line\n\n\n\nA new verse\nآخر سطر\n\n')
  check('pasted words become lines, tidied: one gap between verses, none at the ends', show(texts(pasted)) === show(['First line', 'Second line', '', 'A new verse', 'آخر سطر']) && times(pasted).every((t) => t === null), show(pasted))
  check('the words come back out as they went in', toPlain(pasted) === 'First line\nSecond line\n\nA new verse\nآخر سطر')
  check('nothing typed gives no lines', fromPlain('   \n \n').length === 0 && fromPlain('').length === 0)
  check('a very long paste is cut to the limits', fromPlain(Array.from({ length: 900 }, (_, n) => `line ${n}`).join('\n')).length === LYRIC_LINES_MAX && fromPlain('x'.repeat(900))[0].text.length === LYRIC_LINE_MAX)

  check('saved lyrics are read back, and anything that is not a line is left out', show(parseLyrics([{ t: 1.234, text: 'a' }, { t: null, text: 'b' }, { text: 'c' }, { t: -4, text: 'd' }, { t: 'x', text: 'e' }, 'f', null, { t: 3 }])) === show([{ t: 1.23, text: 'a' }, { t: null, text: 'b' }, { t: null, text: 'c' }, { t: null, text: 'd' }, { t: null, text: 'e' }]) && parseLyrics(null).length === 0 && parseLyrics({ t: 1, text: 'a' }).length === 0)

  check('the next line to tap is the first with words and no time', nextToTime(pasted) === 0 && lastTimed(pasted) === -1)
  let timed = setTime(pasted, 0, 4.567)
  timed = setTime(timed, 1, 8.2)
  check('a tap gives a line its time, to a hundredth of a second', show(times(timed)) === show([4.57, 8.2, null, null, null]) && times(pasted)[0] === null)
  check('the gap between verses is skipped: the next line to tap is the new verse', nextToTime(timed) === 3 && lastTimed(timed) === 1)
  check('how far the timing is, counted in lines with words', show(timingProgress(timed)) === show({ lines: 4, timed: 2 }) && !isSynced(timed))
  const undone = clearTime(timed, lastTimed(timed))
  check('undo takes the last tap back', show(times(undone)) === show([4.57, null, null, null, null]) && nextToTime(undone) === 1)
  timed = setTime(setTime(timed, 3, 15), 4, 19.5)
  check('with every line with words timed, the lyrics can move with the song', isSynced(timed) && nextToTime(timed) === -1 && lastTimed(timed) === 4 && !isSynced([]) && !isSynced(fromPlain('\n')))

  check('a nudge moves one line a tenth of a second', show(times(nudge(timed, 1, NUDGE_SECONDS))) === show([4.57, 8.3, null, 15, 19.5]) && show(times(nudge(timed, 1, -NUDGE_SECONDS))) === show([4.57, 8.1, null, 15, 19.5]))
  check('a line without a time cannot be nudged, and no line goes before the start', nudge(timed, 2, 1)[2].t === null && nudge(setTime(timed, 0, 0.05), 0, -NUDGE_SECONDS)[0].t === 0)
  check('shifting moves every timed line by the same amount', show(times(shiftAll(timed, -0.5))) === show([4.07, 7.7, null, 14.5, 19]) && show(times(shiftAll(timed, -100))) === show([0, 0, null, 0, 0]))
  check('timing again from a line takes the times away from there on', show(times(clearFrom(timed, 3))) === show([4.57, 8.2, null, null, null]) && nextToTime(clearFrom(timed, 3)) === 3)
  check('lines that start before the line above them are pointed out', show(outOfOrder(setTime(timed, 3, 6))) === '[3]' && outOfOrder(timed).length === 0)

  check('the line being sung is the last one that has started', lineAt(timed, 0) === -1 && lineAt(timed, 4.57) === 0 && lineAt(timed, 8.19) === 0 && lineAt(timed, 8.2) === 1 && lineAt(timed, 17) === 3 && lineAt(timed, 999) === 4)
  check('a gap with a time of its own switches the highlight off', lineAt([{ t: 1, text: 'a' }, { t: 5, text: '' }, { t: 9, text: 'b' }], 6) === -1 && lineAt([{ t: 1, text: 'a' }, { t: 5, text: '' }, { t: 9, text: 'b' }], 9) === 2)
  check('lyrics without times have no line being sung', lineAt(pasted, 50) === -1)

  const edited = mergeText(timed, 'First line\nSecond line, changed\nAn extra line\n\nA new verse\nآخر سطر')
  check('after the words are edited, lines that are still there keep their times', show(edited) === show([{ t: 4.57, text: 'First line' }, { t: null, text: 'Second line, changed' }, { t: null, text: 'An extra line' }, { t: null, text: '' }, { t: 15, text: 'A new verse' }, { t: 19.5, text: 'آخر سطر' }]), show(edited))
  check('a line whose words are corrected keeps its time', show(times(mergeText(timed, 'First line\nSecond lime\n\nA new verse\nآخر السطر'))) === show([4.57, 8.2, null, 15, 19.5]) && show(times(mergeText(timed, 'First line\n\n\nA new verse\nآخر سطر'))) === show([4.57, null, 15, 19.5]))
  check('taking a line out keeps the rest', show(times(mergeText(timed, 'First line\n\nA new verse\nآخر سطر'))) === show([4.57, null, 15, 19.5]) && mergeText(timed, '').length === 0)
  check('a line sung twice keeps both of its times', show(times(mergeText([{ t: 1, text: 'hey' }, { t: 2, text: 'ho' }, { t: 3, text: 'hey' }], 'hey\nho\nhey'))) === '[1,2,3]')

  const lrc = ['\uFEFF[ar:Somebody]', '[ti:A song]', '[00:12.50]First line', '[00:17.5]Second line', '[00:21]', '[01:02.345] Third <01:03.00>with <01:04.00>word times', '[00:30.00][01:10.00]Sung twice', 'no time here', '[02:00.00]'].join('\r\n')
  const read = parseLrc(lrc)
  check('an LRC file is read: times, a gap, a line sung twice, in the order of the song', show(read) === show([{ t: 12.5, text: 'First line' }, { t: 17.5, text: 'Second line' }, { t: 21, text: '' }, { t: 30, text: 'Sung twice' }, { t: 62.35, text: 'Third with word times' }, { t: 70, text: 'Sung twice' }]), show(read))
  check('its offset note moves every line', show(times(parseLrc('[offset:+500]\n[00:10.00]a\n[00:20.00]b'))) === '[9.5,19.5]' && show(times(parseLrc('[offset:-250]\n[00:10.00]a'))) === '[10.25]')
  check('plain words are told from an LRC file', isLrc(lrc) && isLrc('[1:02]hi') && !isLrc('First line\n[Chorus]\nSecond line') && !isLrc(''))
  check('the times are written the LRC way', lrcStamp(0) === '[00:00.00]' && lrcStamp(62.345) === '[01:02.35]' && lrcStamp(59.999) === '[01:00.00]' && lrcStamp(3725.5) === '[62:05.50]')
  check('lyrics written as LRC and read back are the same', show(parseLrc(toLrc(read))) === show(read) && toLrc(timed) === '[00:04.57]First line\n[00:08.20]Second line\n[00:15.00]A new verse\n[00:19.50]آخر سطر')

  check('a line reads from the side its first letter says', directionOf('آخر سطر') === 'rtl' && directionOf('"يا ليل" yeah') === 'rtl' && directionOf('Hello يا') === 'ltr' && directionOf('123 ...') === 'ltr' && directionOf('שלום') === 'rtl' && directionOf('') === 'ltr')
  check('the editor shows times to a tenth of a second', stamp(0) === '0:00.0' && stamp(4.57) === '0:04.6' && stamp(59.96) === '1:00.0' && stamp(125.31) === '2:05.3')
}

// ---------------------------------------------------------------------------
// Drop times (step 1.9): where a release stands, Cairo clock times, countdowns.
{
  const show = (value) => JSON.stringify(value)
  const at = (iso) => new Date(iso).getTime()
  const noon = at('2026-12-20T12:00:00Z')

  check('a draft is a draft, whatever its drop time', releaseState({ status: 'draft', release_at: null }, noon) === 'draft' && releaseState({ status: 'draft', release_at: '2026-12-01T00:00:00Z' }, noon) === 'draft')
  check('a scheduled release is waiting until its time, and out from that moment on', releaseState({ status: 'scheduled', release_at: '2026-12-20T12:00:01Z' }, noon) === 'scheduled' && releaseState({ status: 'scheduled', release_at: '2026-12-20T12:00:00Z' }, noon) === 'live')
  check('a release published by hand is out, also when this device’s clock runs behind the server’s', releaseState({ status: 'live', release_at: '2026-12-20T12:00:03Z' }, noon) === 'live' && releaseState({ status: 'live', release_at: '2026-12-19T00:00:00Z' }, noon) === 'live')
  check('a draft is planned for its drop time only when that is still ahead', plannedAt({ status: 'draft', release_at: '2026-12-25T19:00:00Z' }, noon) === '2026-12-25T19:00:00Z' && plannedAt({ status: 'draft', release_at: '2026-12-01T19:00:00Z' }, noon) === null && plannedAt({ status: 'draft', release_at: null }, noon) === null && plannedAt({ status: 'scheduled', release_at: '2026-12-25T19:00:00Z' }, noon) === null)

  check('a winter evening in Cairo is two hours ahead of world time', cairoInstant('2026-12-20', '21:00') === Date.UTC(2026, 11, 20, 19, 0), new Date(cairoInstant('2026-12-20', '21:00')).toISOString())
  check('a summer evening in Cairo is three hours ahead (summer time)', cairoInstant('2026-07-01', '21:00') === Date.UTC(2026, 6, 1, 18, 0), new Date(cairoInstant('2026-07-01', '21:00')).toISOString())
  check('a moment is shown as Cairo date and time', show(cairoFields(Date.UTC(2026, 11, 20, 19, 0))) === show({ date: '2026-12-20', time: '21:00' }) && show(cairoFields(Date.UTC(2026, 6, 1, 18, 5))) === show({ date: '2026-07-01', time: '21:05' }))
  check('midnight in Cairo belongs to the new day and reads 00:00', show(cairoFields(Date.UTC(2026, 11, 20, 22, 0))) === show({ date: '2026-12-21', time: '00:00' }) && cairoInstant('2026-12-21', '00:00') === Date.UTC(2026, 11, 20, 22, 0))
  const days = ['2026-01-15', '2026-04-23', '2026-04-25', '2026-08-09', '2026-10-29', '2026-10-31', '2027-02-28', '2028-02-29']
  check('date and time survive the trip there and back, through the year', days.every((day) => ['00:30', '03:15', '12:00', '23:59'].every((time) => { const fields = cairoFields(cairoInstant(day, time)); return fields.date === day && fields.time === time })))
  check('what is not a real date or time is refused', cairoInstant('2026-02-30', '10:00') === null && cairoInstant('2026-13-01', '10:00') === null && cairoInstant('2026-12-20', '24:00') === null && cairoInstant('2026-12-20', '10:60') === null && cairoInstant('20 Dec', '9pm') === null && cairoInstant('', '') === null)

  check('a countdown splits the time left into days, hours, minutes and seconds', show(countdown(((1 * 24 + 1) * 3600 + 61) * 1000)) === show({ days: 1, hours: 1, minutes: 1, seconds: 1, over: false }) && show(countdown(59_000)) === show({ days: 0, hours: 0, minutes: 0, seconds: 59, over: false }))
  check('it counts whole seconds, rounded up, and reaches zero exactly at the drop', countdown(1).seconds === 1 && !countdown(1).over && countdown(1000).seconds === 1 && countdown(1001).seconds === 2 && countdown(0).over && show(countdown(-5000)) === show({ days: 0, hours: 0, minutes: 0, seconds: 0, over: true }))
  check('the teaser text has a limit', TEASER_MAX === 280 && SCHEDULE_AHEAD_MS > 60_000)
}

// ---------------------------------------------------------------------------
// Installing the app (step 1.10): which way a device installs, counting visits, names.
{
  const show = (value) => JSON.stringify(value)
  const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1'
  const IPAD = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15'
  const ANDROID = 'Mozilla/5.0 (Linux; Android 16; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36'
  const ANDROID_FIREFOX = 'Mozilla/5.0 (Android 16; Mobile; rv:146.0) Gecko/146.0 Firefox/146.0'
  const EDGE = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0'
  const FIREFOX = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:146.0) Gecko/20100101 Firefox/146.0'
  const way = (userAgent, more = {}) => installWay({ userAgent, touchPoints: 0, standalone: false, canPrompt: false, ...more })

  check('an app that runs in its own window is installed, whatever the device', way(IPHONE, { standalone: true }) === 'installed' && way(EDGE, { standalone: true, canPrompt: true }) === 'installed')
  check('a browser that offers its install prompt gets the Install button', way(EDGE, { canPrompt: true }) === 'button' && way(ANDROID, { canPrompt: true, touchPoints: 5 }) === 'button')
  check('an iPhone gets the three steps, and so does an iPad that says it is a Mac', way(IPHONE, { touchPoints: 5 }) === 'iphone' && way(IPAD, { touchPoints: 5 }) === 'iphone')
  check('a real Mac with Safari is sent to the File menu', way(IPAD) === 'mac-safari')
  check('an Android phone without the prompt is sent to the browser menu, in any browser', way(ANDROID, { touchPoints: 5 }) === 'android-menu' && way(ANDROID_FIREFOX, { touchPoints: 5 }) === 'android-menu')
  check('Chrome or Edge on a computer without the prompt is sent to the address bar', way(EDGE) === 'desktop-menu')
  check('a browser that cannot install is told the app works in a tab', way(FIREFOX) === 'tab')

  const first = countVisit(NO_VISITS, 1_000_000)
  check('opening the app for the first time is visit one', show(first) === show({ count: 1, last: 1_000_000, reminded: false }))
  check('opening it again within half an hour is the same visit', countVisit(first, 1_000_000 + VISIT_GAP_MS - 1) === first)
  const second = countVisit(first, 1_000_000 + VISIT_GAP_MS)
  check('after half an hour it is a new visit', second.count === 2 && second.last === 1_000_000 + VISIT_GAP_MS)
  check('a clock that was set back does not freeze the count', countVisit(second, 5).count === 3)
  const third = countVisit(second, 1_000_000 + 3 * VISIT_GAP_MS)
  check('the reminder shows on the third visit, not before', REMIND_ON_VISIT === 3 && third.count === 3 && shouldRemind(third, 'iphone') && !shouldRemind(second, 'iphone') && !shouldRemind(first, 'button'))
  check('it shows once', !shouldRemind({ ...third, reminded: true }, 'iphone') && !shouldRemind({ ...third, count: 9, reminded: true }, 'button'))
  check('never where the app is installed, or cannot be', !shouldRemind(third, 'installed') && !shouldRemind(third, 'tab') && shouldRemind(third, 'desktop-menu') && shouldRemind(third, 'android-menu') && shouldRemind(third, 'mac-safari'))
  check('what was saved on the device is read back', show(readVisits(show(third))) === show(third) && show(readVisits(show({ ...third, reminded: true }))) === show({ ...third, reminded: true }))
  check('anything unreadable counts as no visits yet', [null, '', 'x', '[]', '{"count":"3"}', '{"count":1}', 'null', '{"count":null,"last":2}'].every((saved) => show(readVisits(saved)) === show(NO_VISITS)), show(['[]', 'null'].map(readVisits)))

  check('a name must have something in it and fit', nameProblem('') !== null && nameProblem('   ') !== null && nameProblem('Sam') === null && nameProblem(' عمر ') === null && nameProblem('x'.repeat(NAME_MAX)) === null && nameProblem('x'.repeat(NAME_MAX + 1)) !== null)
  check('there are faces and colors to choose from, each one once, each with a name', AVATAR_EMOJI.length === 24 && new Set(AVATAR_EMOJI.map((choice) => choice.emoji)).size === 24 && AVATAR_EMOJI.every((choice) => choice.name !== '' && choice.emoji.length <= 16) && AVATAR_COLORS.length === 10 && new Set(AVATAR_COLORS.map((choice) => choice.color)).size === 10 && AVATAR_COLORS.every((choice) => /^#[0-9a-f]{6}$/.test(choice.color) && choice.name !== ''))
  check('the starting avatar of a new account is among the choices', AVATAR_EMOJI.some((choice) => choice.emoji === '🎧') && AVATAR_COLORS.some((choice) => choice.color === '#7c3aed'))
}

// ---------------------------------------------------------------------------
// Counting listens (step 2.1): the counter run with a stand-in clock and a
// stand-in server.
{
  const show = (value) => JSON.stringify(value)
  const pass = () => new Promise((resolve) => setImmediate(resolve))
  // A song of 200 seconds: each hundredth of it is 2 seconds long.
  const track = { songId: 'song', versionId: 'mix', releaseId: 'release', durationMs: 200_000 }
  const setUp = () => {
    const world = { at: 1_000_000, sent: [], volume: 1, ids: 0, answer: { play: false, full: false }, fulls: [] }
    world.listens = createListens({
      now: () => world.at,
      newId: () => `listen-${++world.ids}`,
      volume: () => world.volume,
      send: async (report, leaving) => {
        world.sent.push({ ...report, leaving })
        return typeof world.answer === 'function' ? world.answer(report) : world.answer
      },
      onFull: (heard) => world.fulls.push(heard.songId),
    })
    // The song sounds from `from` seconds on for `seconds`, its clock moving four times a second.
    world.play = async (from, seconds) => {
      for (let step = 0; step <= seconds * 4; step++) {
        if (step > 0) world.at += 250
        world.listens.time(from + step / 4, true)
        await pass()
      }
    }
    world.last = () => world.sent.at(-1)
    return world
  }

  {
    const w = setUp()
    w.listens.begin(track)
    w.listens.time(0, false)
    w.listens.paused()
    await pass()
    check('nothing is reported before the song sounds', w.sent.length === 0)
    await w.play(0, 10)
    check(
      'the moment it sounds the server is told, with nothing heard yet',
      w.sent.length === 1 &&
        show({ ...w.sent[0], buckets: 0 }) === show({ sessionId: 'listen-1', songId: 'song', versionId: 'mix', releaseId: 'release', heardMs: 0, buckets: 0, exitMs: 0, end: null, leaving: false }) &&
        w.sent[0].buckets.length === 100 &&
        w.sent[0].buckets.every((part) => part === 0),
      show(w.sent),
    )
    await w.play(10, 4.75)
    check('then nothing for 15 seconds', w.sent.length === 1)
    await w.play(14.75, 1.25)
    check('after 15 seconds a report goes out with what was heard so far', w.sent.length === 2 && w.last().heardMs === 15000 && w.last().exitMs === 15000 && w.last().end === null, show(w.last()))
    check('its parts say which hundredths of the song were heard', show(w.last().buckets.slice(0, 9)) === show([1, 1, 1, 1, 1, 1, 1, 1, 0]) && w.last().buckets.slice(9).every((part) => part === 0), show(w.last().buckets))
    w.listens.paused()
    await pass()
    check('a pause reports at once', w.sent.length === 3 && w.last().heardMs === 16000, show(w.last()))
    w.listens.paused()
    await pass()
    check('and nothing is said twice', w.sent.length === 3)

    // A seek while paused, a minute later, then playing on from there.
    w.at += 60_000
    w.listens.jumped()
    w.listens.time(100, false)
    w.at += 250
    w.listens.time(100, false)
    await w.play(100, 4)
    w.listens.paused()
    await pass()
    check('a jump in the song adds nothing, only what plays after it', w.last().heardMs === 20000 && w.last().exitMs === 104000 && show(w.last().buckets.slice(49, 53)) === show([0, 1, 1, 0]), show(w.last()))

    w.volume = 0
    await w.play(104, 3)
    w.volume = 1
    w.at += 250
    w.listens.time(109, true)
    await w.play(109, 1)
    w.listens.paused()
    await pass()
    check('nothing is heard with the volume at zero, and a clock that leaps counts nothing', w.last().heardMs === 21000 && w.last().exitMs === 110000, show(w.last()))

    w.at += 30_000
    w.listens.time(110.25, true)
    await w.play(110.25, 1)
    w.listens.paused()
    await pass()
    check('the first step after a long silence counts nothing', w.last().heardMs === 22000, show(w.last()))

    w.listens.finished()
    await pass()
    check('the end of the song closes the session as finished, at the end of the song', w.last().end === 'finished' && w.last().exitMs === 200000 && w.last().heardMs === 22000 && w.last().sessionId === 'listen-1', show(w.last()))
    const count = w.sent.length
    w.listens.time(0, true)
    w.listens.paused()
    w.listens.finished()
    await pass()
    check('after that the session says no more', w.sent.length === count)

    w.listens.begin(track)
    await w.play(0, 2)
    check('playing the song again is a new session', w.sent.length === count + 1 && w.last().sessionId === 'listen-2' && w.last().heardMs === 0, show(w.last()))
    w.listens.begin({ ...track, songId: 'other' })
    await pass()
    check('moving on to another song closes it as skipped, with what was heard', w.sent.length === count + 2 && w.last().sessionId === 'listen-2' && w.last().end === 'skipped' && w.last().heardMs === 2000, show(w.last()))
    w.listens.begin(track)
    w.listens.begin({ ...track, songId: 'other' })
    await pass()
    check('a song that never sounded leaves no session', w.sent.length === count + 2)
    check('every report carries whole numbers the server accepts', w.sent.every((report) => Number.isInteger(report.heardMs) && Number.isInteger(report.exitMs) && report.buckets.length === 100 && report.buckets.every((part) => Number.isInteger(part) && part >= 0)))
  }

  {
    const w = setUp()
    w.listens.begin(track)
    await w.play(0, 5)
    w.listens.hidden()
    await pass()
    check('going to the background reports at once, as closed, with a request that outlives the page', w.sent.length === 2 && w.last().end === 'closed' && w.last().leaving === true && w.last().heardMs === 5000, show(w.last()))
    w.listens.hidden()
    await pass()
    check('once', w.sent.length === 2)
    await w.play(5, 16)
    check('music that plays on in the background keeps reporting, still as closed', w.sent.length === 3 && w.last().end === 'closed' && w.last().leaving === false && w.last().heardMs === 20000, show(w.last()))
    w.listens.shown()
    await w.play(21, 15)
    check('back in front the session is open again', w.sent.length === 4 && w.last().end === null && w.last().heardMs === 35000, show(w.last()))
    w.listens.stop()
    await pass()
    check('logging out closes the session', w.sent.length === 5 && w.last().end === 'closed' && w.last().leaving === true && w.last().heardMs === 36000, show(w.last()))
  }

  {
    const w = setUp()
    w.listens.begin({ ...track, durationMs: 10_000 })
    for (let round = 0; round < 3; round++) {
      w.listens.jumped()
      await w.play(0, 9.75)
    }
    w.listens.paused()
    await pass()
    check('counting stops just above the length of the song (the server refuses more than 105%)', w.last().heardMs === 10400 && Math.max(...w.last().buckets) === 2, show(w.last()))
  }

  {
    // Songs whose hundredths are no round numbers, entered exactly on the edge of each one.
    let fine = true
    for (const durationMs of [18_181, 12_121, 187_333, 200_000]) {
      const w = setUp()
      w.listens.begin({ ...track, durationMs })
      w.listens.time(0, true)
      for (let part = 1; part < 100; part++) {
        const edge = (part * durationMs) / 100 / 1000
        w.listens.jumped()
        w.listens.time(edge, true)
        w.at += 100
        w.listens.time(edge + 0.1, true)
      }
      w.listens.paused()
      await pass()
      // 99 stretches of a tenth of a second, one at the start of each part but the first.
      if (Math.abs(w.last().heardMs - 9900) > 1 || w.last().buckets[0] !== 0 || w.last().buckets.reduce((sum, part) => sum + part, 0) > 99) fine = false
    }
    check('a place exactly on the edge between two parts of a song is counted like any other', fine)
  }

  {
    const w = setUp()
    w.answer = 'retry'
    w.listens.begin(track)
    await w.play(0, 1)
    check('a report that cannot be sent waits', w.sent.length === 1)
    await w.play(1, 4.5)
    check('and is tried again after 5 seconds', w.sent.length === 2 && w.last().heardMs === 0, show(w.sent.length))
    w.listens.paused()
    await pass()
    check('a newer report of the same session takes its place', w.sent.length === 3 && w.last().heardMs === 5500, show(w.last()))
    w.answer = { play: true, full: false }
    w.listens.flush()
    await pass()
    check('back on the network it goes out', w.sent.length === 4 && w.last().heardMs === 5500)
    w.listens.flush()
    await pass()
    check('and only once', w.sent.length === 4)
    w.answer = 'retry'
    w.listens.finished()
    await pass()
    for (let again = 0; again < 10; again++) {
      w.listens.flush()
      await pass()
    }
    check('after five tries a report is given up', w.sent.length === 4 + SEND_TRIES, w.sent.length)
  }

  {
    const w = setUp()
    w.answer = 'refused'
    w.listens.begin(track)
    await w.play(0, 1)
    w.listens.flush()
    await pass()
    check('what the server refuses is not sent again', w.sent.length === 1)
  }

  {
    const w = setUp()
    let release = () => undefined
    w.answer = () => new Promise((resolve) => (release = resolve))
    w.listens.begin(track)
    await w.play(0, 1)
    w.listens.paused()
    await pass()
    check('reports go out one at a time', w.sent.length === 1)
    release({ play: true, full: true })
    await pass()
    check('the next one follows the answer', w.sent.length === 2 && w.last().heardMs === 1000, show(w.sent.length))
    release({ play: true, full: true })
    await pass()
    check('the first full listen of a session is announced, once', show(w.fulls) === show(['song']), show(w.fulls))
  }
}

// ---------------------------------------------------------------------------
// The Rules screen (step 2.2): what may be typed, the plus and minus steps,
// and the sentences that say what a number means.
{
  const show = (value) => JSON.stringify(value)
  const rule = (key) => RULES.find((one) => one.key === key)
  check('there are five number rules, each once, each starting inside its own limits', RULES.length === 5 && new Set(RULES.map((one) => one.key)).size === 5 && RULES.every((one) => one.start >= one.min && one.start <= one.max && one.step >= 1 && one.title && one.says))
  check('they start as the plan says: 30 seconds, 80%, 10 a day, 24 hours, 20 reactions, shuffle locked', show(RULES.map((one) => one.start)) === show([30, 80, 10, 24, 20]) && SHUFFLE_LOCK.start === true)
  check('a typed number is read, spaces around it and all', typedNumber(' 45 ') === 45 && typedNumber('0') === 0 && typedNumber('007') === 7)
  check('anything else is not a number', ['', ' ', 'abc', '4.5', '-3', '1e3', '12 seconds', '٣٠', '1234567'].every((text) => typedNumber(text) === null))
  check('a number inside the limits is fine', ['1', '30', '600'].every((text) => ruleProblem(rule('play_seconds'), text) === null) && ruleProblem(rule('reactions_per_song'), '0') === null)
  check('one outside them is refused, with the limits in words', ruleProblem(rule('play_seconds'), '0') === 'Type a whole number from 1 to 600.' && ruleProblem(rule('play_seconds'), '601') !== null && ruleProblem(rule('full_listen_percent'), '101') === 'Type a whole number from 1 to 100.' && ruleProblem(rule('day_one_hours'), '') !== null)
  check('plus and minus go to the next round step', stepped(rule('play_seconds'), '30', 1) === 35 && stepped(rule('play_seconds'), '30', -1) === 25 && stepped(rule('play_seconds'), '32', 1) === 35 && stepped(rule('play_seconds'), '32', -1) === 30)
  check('and stop at the limits', stepped(rule('play_seconds'), '600', 1) === 600 && stepped(rule('play_seconds'), '3', -1) === 1 && stepped(rule('play_seconds'), '1', -1) === 1 && stepped(rule('full_listen_percent'), '98', 1) === 100 && stepped(rule('reactions_per_song'), '0', -1) === 0)
  check('from a box that holds no number they start at the starting value', stepped(rule('daily_full_listen_cap'), 'abc', 1) === 11 && stepped(rule('daily_full_listen_cap'), '', -1) === 9)
  check('a play is said as a time into a 3-minute song', ruleExample(rule('play_seconds'), 30) === 'A 3-minute song counts as a play 0:30 in.' && ruleExample(rule('play_seconds'), 95).includes('1:35') && ruleExample(rule('play_seconds'), 200).includes('nearly all of it'))
  check('a full listen too', ruleExample(rule('full_listen_percent'), 80) === 'A 3-minute song is a full listen after 2:24 of it was heard.' && ruleExample(rule('full_listen_percent'), 50).includes('1:30'))
  check('100% says that it is counted from 98%', ruleExample(rule('full_listen_percent'), 100).includes('2:56') && ruleExample(rule('full_listen_percent'), 100).includes('counted from 98%') && !ruleExample(rule('full_listen_percent'), 98).includes('counted from'))
  check('long Day One windows are also said in days', ruleExample(rule('day_one_hours'), 24) === null && ruleExample(rule('day_one_hours'), 72) === 'That is 3 days.' && ruleExample(rule('day_one_hours'), 60) === 'That is 2.5 days.')
  check('the words after a number fit the number', rule('play_seconds').unit(1) === 'second' && rule('play_seconds').unit(30) === 'seconds' && rule('day_one_hours').unit(1).startsWith('hour '))
}

// ---------------------------------------------------------------------------
// The Stats screens (step 2.3): adding up listens.
{
  const show = (value) => JSON.stringify(value)
  const row = (songId, userId, starts, plays, fulls, through = fulls, skips = 0, heardMs = plays * 60_000, lastAt = '2026-12-14T10:00:00Z', releaseId = 'r1') => ({
    releaseId, songId, userId, starts, plays, fulls, through, skips, heardMs, firstAt: '2026-12-01T10:00:00Z', lastAt,
  })
  const rows = [
    row('s1', 'ann', 4, 3, 2, 3, 1, 495_000, '2026-12-14T12:00:00Z'),
    row('s1', 'bob', 2, 2, 2, 2, 0, 196_400, '2026-12-13T12:00:00Z'),
    row('s2', 'ann', 1, 1, 1),
    row('s2', 'cat', 3, 0, 0, 0, 3, 9_000, '2026-12-14T18:00:00Z'),
    row('s3', 'bob', 1, 1, 0, 0, 0, 40_000, '2026-12-12T12:00:00Z', 'r2'),
  ]
  const all = totalsOf(rows)
  check('totals add every row up', show([all.starts, all.plays, all.fulls, all.through, all.skips, all.heardMs]) === show([11, 7, 5, 6, 4, 800_400]), show(all))
  check('a listener is a friend with at least one play: starting a song is not enough', all.listeners === 2 && totalsOf([rows[3]]).listeners === 0)
  check('the last listen is the latest one of anybody', all.lastAt === '2026-12-14T18:00:00Z' && totalsOf([]).lastAt === null)
  check('no rows give zeros', show(totalsOf([])) === show({ starts: 0, plays: 0, fulls: 0, through: 0, skips: 0, heardMs: 0, listeners: 0, lastAt: null }))
  check('the finish rate is heard-in-full over starts, in whole percent', finishRate({ starts: 4, through: 3 }) === 75 && finishRate({ starts: 3, through: 1 }) === 33 && finishRate({ starts: 3, through: 2 }) === 67 && finishRate({ starts: 5, through: 5 }) === 100)
  check('never started has no finish rate, and reads as a dash', finishRate({ starts: 0, through: 0 }) === null && rateText({ starts: 0, through: 0 }) === '–' && rateText({ starts: 2, through: 1 }) === '50%')
  check('it never goes above 100%', finishRate({ starts: 2, through: 3 }) === 100)
  const piles = pilesBy(rows, 'songId')
  check('rows are piled by song, by friend or by release', piles.size === 3 && piles.get('s1').length === 2 && pilesBy(rows, 'userId').get('ann').length === 2 && pilesBy(rows, 'releaseId').get('r2').length === 1)
  check('listening time is said in words', listenedFor(0) === '0 sec' && listenedFor(45_900) === '45 sec' && listenedFor(60_000) === '1 min' && listenedFor(59 * 60_000 + 59_000) === '59 min' && listenedFor(3_600_000) === '1 h' && listenedFor(3_900_000) === '1 h 5 min' && listenedFor(-5) === '0 sec')
  const people = peopleOf(rows.filter((one) => one.releaseId === 'r1'), ['dan', 'cat', 'bob', 'ann'])
  check('friends come keenest first: most songs heard in full, then most full listens', show(people.map((line) => line.userId)) === show(['ann', 'bob', 'cat', 'dan']), show(people.map((line) => line.userId)))
  check('each friend has their own sums', show([people[0].plays, people[0].fulls, people[0].songsPlayed, people[0].songsFull]) === show([4, 3, 2, 2]) && show([people[1].plays, people[1].songsFull]) === show([2, 1]))
  check('someone who only started songs has no song played', people[2].starts === 3 && people[2].songsPlayed === 0 && people[2].songsFull === 0)
  check('a friend who has not listened gets a line of zeros', people[3].starts === 0 && people[3].lastAt === null && people[3].listeners === 0)
  check('a listener who is not in the list still gets a line', peopleOf(rows, []).length === 3)
  check('with equal numbers the given order is kept', show(peopleOf([], ['b', 'a', 'c']).map((line) => line.userId)) === show(['b', 'a', 'c']))
  check('a bar is its share of the longest one, and stays visible above zero', barShare(5, 10) === 50 && barShare(10, 10) === 100 && barShare(1, 1000) === 2 && barShare(0, 10) === 0 && barShare(3, 0) === 0 && barShare(20, 10) === 100)
  const now = Date.parse('2026-12-14T12:00:00Z')
  check('how long ago: minutes, hours, days', timeAgo('2026-12-14T11:59:30Z', now) === 'just now' && timeAgo('2026-12-14T11:15:00Z', now) === '45 min ago' && timeAgo('2026-12-14T11:00:00Z', now) === '1 hour ago' && timeAgo('2026-12-14T02:00:00Z', now) === '10 hours ago' && timeAgo('2026-12-13T10:00:00Z', now) === 'yesterday' && timeAgo('2026-12-10T12:00:00Z', now) === '4 days ago')
  check('more than 30 days back is left to the date', timeAgo('2026-11-01T12:00:00Z', now) === null && timeAgo('2026-11-14T12:00:00Z', now) === '30 days ago')
}

// ---------------------------------------------------------------------------
// The drop-off map (step 2.4): from the numbers to the drawing and the words.
{
  const show = (value) => JSON.stringify(value)
  const flat = (value) => new Array(100).fill(value)
  check('a map always has exactly 100 whole numbers, none below zero', hundred([3, 2.4, -1, 'x', null]).length === 100 && show(hundred([3, 2.4, -1, 'x', null]).slice(0, 6)) === show([3, 2, 0, 0, 0, 0]) && hundred(null).every((value) => value === 0) && hundred(new Array(150).fill(1)).length === 100)
  check('a part is named by the moment it begins at', clockAt(0, 180_000) === '0:00' && clockAt(40, 180_000) === '1:12' && clockAt(100, 180_000) === '3:00' && clockAt(50, 75_500) === '0:37' && clockAt(140, 180_000) === '3:00')
  check('or by its percent when the length of the song is unknown', clockAt(40, 0) === '40%' && clockAt(100, 0) === '100%')
  check('the numbers along the side are round and reach the highest value', show(sideNumbers(0)) === show([0, 1]) && show(sideNumbers(3)) === show([0, 1, 2, 3]) && show(sideNumbers(7)) === show([0, 2, 4, 6, 8]) && show(sideNumbers(12)) === show([0, 5, 10, 15]) && show(sideNumbers(41)) === show([0, 20, 40, 60]) && show(sideNumbers(130)) === show([0, 50, 100, 150]))
  check('there are never more than five of them', [1, 2, 3, 4, 5, 9, 10, 11, 19, 20, 21, 99, 100, 101, 999, 1000, 12345].every((highest) => { const side = sideNumbers(highest); return side.length >= 2 && side.length <= 5 && side.at(-1) >= highest }))
  const steps = [...new Array(40).fill(2), ...new Array(60).fill(1)]
  check('the outline is one flat step per part, as high as the part was heard', outline(steps, 2, 50).startsWith('M0 0H1H2') && outline(steps, 2, 50).includes('H40V25H41') && outline(steps, 2, 50).endsWith('H100') && outline(flat(0), 1, 50).startsWith('M0 50H1'))
  check('a value above the top of the chart is drawn at the top', outline(flat(9), 3, 50).startsWith('M0 0H1'))
  check('the filled shape is the outline closed along the bottom', filled(steps, 2, 50) === `${outline(steps, 2, 50)}V50H0Z`)
  check('a spot across the chart falls in one of its 100 parts', partAt(0, 200) === 0 && partAt(100, 200) === 50 && partAt(199.9, 200) === 99 && partAt(200, 200) === 99 && partAt(-5, 200) === 0 && partAt(900, 200) === 99 && partAt(10, 0) === 0)
  const exits = hundred([0, 0, 0, 0, 0, 1, ...new Array(34).fill(0), 2, 0, 0, 2])
  check('the stops are listed in song order', show(stopsOf(exits)) === show([{ part: 5, count: 1 }, { part: 40, count: 2 }, { part: 43, count: 2 }]) && stopsOf(flat(0)).length === 0)
  check('the worst stop is where most listens stopped, the earliest on a tie', show(worstStop(exits)) === show({ part: 40, count: 2 }) && worstStop(flat(0)) === null)
  const table = stretches({ heard: steps, exits })
  check('the table has ten stretches of 10%', table.length === 10 && show(table[0]) === show({ from: 0, to: 10, heard: 2, stops: 1 }) && show(table[4]) === show({ from: 40, to: 50, heard: 1, stops: 4 }) && show(table[9]) === show({ from: 90, to: 100, heard: 1, stops: 0 }))
  check('an average is given to one decimal', stretches({ heard: [1, 2, 2, ...new Array(97).fill(0)], exits: flat(0) })[0].heard === 0.5)
  check('the summary says how the listens ended, and where most stopped', dropoffSummary({ heard: steps, exits, listens: 8, finished: 3 }, 180_000) === '8 listens. 3 played to the end, 5 stopped before it. Most stops, 2, were around 1:12.')
  check('it names no worst place when every stop stands alone', dropoffSummary({ heard: steps, exits: hundred([0, 1, 0, 1]), listens: 3, finished: 1 }, 180_000) === '3 listens. 1 played to the end, 2 stopped before it.')
  check('and is short when all played through, or nobody started', dropoffSummary({ heard: flat(2), exits: flat(0), listens: 2, finished: 2 }, 180_000) === '2 listens. All of them played to the end.' && dropoffSummary({ heard: flat(1), exits: flat(0), listens: 1, finished: 1 }, 180_000) === '1 listen. It played to the end.' && dropoffSummary({ heard: flat(0), exits: flat(0), listens: 0, finished: 0 }, 180_000) === 'Nobody has started this song yet.')
}

// ---------------------------------------------------------------------------
// The waveform and the visualizers (step 3.1): from the analysis file to what is drawn.
{
  const show = (value) => JSON.stringify(value)
  const near = (a, b, by = 1e-6) => Math.abs(a - b) <= by

  // --- The waveform ---
  check('a bar is 3 pixels with 2 between: 68 fit across a phone, and never fewer than 12', barCount(342) === 68 && barCount(343) === 69 && barCount(20) === 12 && barCount(0) === 0 && barCount(-5) === 0)
  check('there are never more bars than the song has peaks', barCount(10_000) === 800 && barCount(10_000, 100) === 100)
  const ramp = Uint8Array.from({ length: 800 }, (_, at) => Math.floor(at / 100) * 32)
  const eight = waveBars(ramp, 8)
  check('each bar is as tall as the loudest moment of its stretch, the tallest full height', eight.length === 8 && eight[7] === 1 && near(eight[4], 128 / 224) && near(eight[1], 32 / 224), show(eight))
  check('a silent stretch still shows as a dot', eight[0] === WAVE_FLOOR && waveBars(new Uint8Array(800), 5).every((bar) => bar === WAVE_FLOOR))
  const spike = new Uint8Array(800)
  spike[401] = 90
  check('one loud moment is not lost between bars, and a quiet song is drawn to full height', show(waveBars(spike, 4)) === show([WAVE_FLOOR, WAVE_FLOOR, 1, WAVE_FLOOR]))
  check('more bars than peaks repeats peaks instead of leaving holes', waveBars(Uint8Array.from([255, 0, 255]), 6).length === 6 && show(waveBars(Uint8Array.from([255, 0, 255]), 6)) === show([1, 1, WAVE_FLOOR, WAVE_FLOOR, 1, 1]))
  check('no bars asked for, none made', waveBars(ramp, 0).length === 0)
  check('the bars are spread from edge to edge', barLeft(0, 68, 342) === 0 && near(barLeft(67, 68, 342), 342 - WAVE_BAR) && near(barLeft(1, 68, 342) - barLeft(0, 68, 342), (342 - WAVE_BAR) / 67) && barLeft(0, 1, 342) === 0)
  check('with 68 bars across 342 pixels, neighbours stand about 2 pixels apart', near((342 - WAVE_BAR) / 67 - WAVE_BAR, WAVE_GAP, 0.1))

  // --- What the visualizers read ---
  // Three moments: silence, then bass only at full strength, then everything at half.
  const levels = new Uint8Array(3 * BAND_COUNT)
  for (let band = 0; band < 4; band++) levels[BAND_COUNT + band] = 255
  for (let band = 0; band < BAND_COUNT; band++) levels[2 * BAND_COUNT + band] = 128
  const song = { levels }
  check('the analysis has twenty moments a second', frameCount(song) === 3 && frameCount({ levels: new Uint8Array(0) }) === 0)
  check('at a saved moment the bands are read as they are, from 0 to 1', show([...levelsAt(song, 0.05)].map((value) => Math.round(value * 100))) === show([100, 100, 100, 100, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]))
  const between = levelsAt(song, 0.025)
  check('between two moments they glide', near(between[0], 0.5) && near(between[4], 0) && near(levelsAt(song, 0.075)[0], (255 + 128) / 2 / 255) && near(levelsAt(song, 0.075)[10], 64 / 255))
  check('before the start and after the end the first and last moments hold', near(levelsAt(song, -3)[0], 0) && near(levelsAt(song, 99)[9], 128 / 255) && near(levelsAt(song, 99)[0], 128 / 255))
  check('a song without an analysis, or a clock that says nothing, reads as silence', levelsAt({ levels: new Uint8Array(0) }, 1).every((value) => value === 0) && levelsAt(song, Number.NaN).every((value) => value === 0))
  const into = new Float32Array(BAND_COUNT)
  check('the answer is written into the list given, so nothing new is made for every picture', levelsAt(song, 0.05, into) === into && into[0] === 1)
  const bassy = levelsAt(song, 0.05)
  check('the bands fall into bass, middle and high notes', bassOf(bassy) === 1 && midsOf(bassy) === 0 && highsOf(bassy) === 0 && near(energyOf(bassy), 0.25))

  // --- Smoothing ---
  check('a value follows its target quickly on the way up, slowly on the way down', follow(0, 1, 0.05, 24, 6.5) > 0.65 && follow(1, 0, 0.05, 24, 6.5) > 0.7 && follow(1, 0, 0.05, 24, 6.5) < 0.75)
  check('it never overshoots, and no time passing changes nothing', follow(0, 1, 10, 24, 6.5) <= 1 && follow(0.2, 1, 0, 24, 6.5) === 0.2 && follow(0.2, 1, -1, 24, 6.5) === 0.2 && follow(0.4, 0.4, 0.1, 24, 6.5) === 0.4)
  let value = 0
  for (let step = 0; step < 60; step++) value = follow(value, 0.8, 1 / 60, 24, 6.5)
  check('after a second it has arrived', near(value, 0.8, 0.001), value)

  // --- Auto ---
  const whole = (bands) => ({ levels: Uint8Array.from({ length: 200 * BAND_COUNT }, (_, at) => bands[at % BAND_COUNT]) })
  const calm = whole(new Array(BAND_COUNT).fill(60))
  const boomy = whole([...new Array(4).fill(240), ...new Array(6).fill(150), ...new Array(6).fill(90)])
  const bright = whole(new Array(BAND_COUNT).fill(170))
  check('Auto gives a calm song Particles', autoStyle(calm) === 'particles')
  check('a song led by its bass Glow', autoStyle(boomy) === 'glow')
  check('and any other song Bars', autoStyle(bright) === 'bars')
  check('a song with no analysis at all gets Particles too', autoStyle({ levels: new Uint8Array(0) }) === 'particles')
  check('the same song always gets the same answer', autoStyle(boomy) === 'glow' && autoStyle(boomy) === autoStyle(boomy))
  check('a song set to a style keeps it; only Auto picks', styleFor('bars', calm) === 'bars' && styleFor('glow', bright) === 'glow' && styleFor('particles', boomy) === 'particles' && styleFor('auto', boomy) === 'glow')
  check('there are four settings, Auto first, each with a name and a line that explains it', show(VISUALIZER_STYLES.map((entry) => entry.value)) === show(['auto', 'glow', 'bars', 'particles']) && VISUALIZER_STYLES.every((entry) => entry.label && entry.says.length > 20) && styleLabel('glow') === 'Glow' && styleLabel('auto') === 'Auto')
  check('anything else is not a setting', isSetting('bars') && isSetting('auto') && !isSetting('Bars') && !isSetting('') && !isSetting(null) && !isSetting(3))

  // --- The loudest stretch, for the editor's preview ---
  const swell = { levels: Uint8Array.from({ length: 400 * BAND_COUNT }, (_, at) => { const frame = Math.floor(at / BAND_COUNT); return frame >= 200 && frame < 300 ? 220 : 40 }) }
  check('the loudest five seconds of a song are found', loudestStart(swell, 5) === 10, loudestStart(swell, 5))
  check('a stretch longer than the loud part still covers it', loudestStart(swell, 8) >= 7 && loudestStart(swell, 8) <= 10, loudestStart(swell, 8))
  check('a stretch longer than the song starts at its start, and so does no song at all', loudestStart(swell, 500) === 0 && loudestStart({ levels: new Uint8Array(0) }, 5) === 0)

  // --- Colors ---
  const theme = { accent: '#FF6663', deep: '#020a26', muted: '#9aa5c4', text: '#f2f5ff' }
  check('the accent comes first, then the cover colors that show against the backdrop (a dark blue on a darker blue does not)', show(visualizerColors(theme, ['#0b3954', '#ff6663', '#e0ff4f', '#bfd7ea', '#fefffe'])) === show(['#ff6663', '#e0ff4f', '#bfd7ea', '#fefffe']), show(visualizerColors(theme, ['#0b3954', '#ff6663', '#e0ff4f', '#bfd7ea', '#fefffe'])))
  check('a color too close to the backdrop is left out', !visualizerColors(theme, ['#030b28', '#e0ff4f']).includes('#030b28') && visualizerColors(theme, ['#030b28', '#e0ff4f']).includes('#e0ff4f'))
  check('there are never more than four, and none twice', visualizerColors(theme, ['#ff6663', '#FF6663', '#e0ff4f', '#bfd7ea', '#fefffe', '#aaffaa']).length === 4 && new Set(visualizerColors(theme, ['#ff6663', '#FF6663', '#e0ff4f'])).size === visualizerColors(theme, ['#ff6663', '#FF6663', '#e0ff4f']).length)
  check('without a cover there are still two colors to paint with', show(visualizerColors(theme, null)) === show(['#ff6663', '#9aa5c4']) && visualizerColors({ ...theme, muted: '#ff6663' }, []).length === 2)

  // --- Particles ---
  check('the same seed gives the same numbers, all from 0 up to 1', show([seeded(7)(), seeded(7)()]) === show([seeded(7)(), seeded(7)()]) && seeded(7)() !== seeded(8)() && Array.from({ length: 500 }, seeded(3)).every((number) => number >= 0 && number < 1))
  const specks = makeParticles(40, seeded(1))
  check('particles start spread over the whole screen', specks.length === 40 && specks.every((speck) => speck.x >= 0 && speck.x < 1 && speck.y >= 0 && speck.y < 1 && speck.size >= 0 && speck.size < 1 && speck.pace >= 0.35 && speck.pace <= 1) && makeParticles(0).length === 0 && makeParticles(-3).length === 0)
  const quiet = makeParticles(40, seeded(1))
  const loud = makeParticles(40, seeded(1))
  stepParticles(quiet, 1, 0, seeded(2))
  stepParticles(loud, 1, 1, seeded(2))
  const climbed = (now) => now.reduce((sum, speck, at) => sum + (specks[at].y - speck.y), 0) / now.length
  check('they climb, slowly in silence', climbed(quiet) > 0 && climbed(quiet) < DRIFT_SLOW, climbed(quiet))
  check('each at its own pace', near(quiet[0].y, specks[0].y - DRIFT_SLOW * specks[0].pace) && near(quiet[1].y, specks[1].y - DRIFT_SLOW * specks[1].pace))
  check('and many times faster when the music is at full strength', loud.every((speck, at) => speck.y === 1.04 || near(speck.y, specks[at].y - DRIFT_FAST * specks[at].pace)) && loud.some((speck) => speck.y !== 1.04) && DRIFT_FAST / DRIFT_SLOW >= 20)
  const top = [{ x: 0.5, y: -0.03, size: 0.5, pace: 1, sway: 0, color: 0 }]
  stepParticles(top, 0.1, 1, () => 0.25)
  check('one that leaves at the top comes back in at the bottom, somewhere else', top[0].y === 1.04 && top[0].x === 0.25, show(top[0]))
  const still = makeParticles(5, seeded(4))
  const before = show(still)
  stepParticles(still, 0, 1)
  check('no time passing moves nothing', show(still) === before)
}

// ---------------------------------------------------------------------------
// Loop videos (step 3.2): the rules a file has to meet, and where it is kept.
{
  const MB = 1024 * 1024
  const file = (name, type, size) => ({ name, type, size })
  check('an MP4 of a few megabytes is fine', loopFileProblem(file('clip.mp4', 'video/mp4', 3 * MB)) === null)
  check('exactly 8 MB is still fine', loopFileProblem(file('clip.mp4', 'video/mp4', LOOP_MAX_BYTES)) === null && LOOP_MAX_BYTES === 8 * MB)
  check('one byte more is too big, and the words never say "8.0 MB"', (loopFileProblem(file('clip.mp4', 'video/mp4', LOOP_MAX_BYTES + 1)) ?? '').startsWith('This video is 8.1 MB. A loop video can be 8 MB at most'), loopFileProblem(file('clip.mp4', 'video/mp4', LOOP_MAX_BYTES + 1)))
  check('a big one says how big it is', (loopFileProblem(file('clip.mp4', 'video/mp4', 23.44 * MB)) ?? '').startsWith('This video is 23.5 MB.'))
  check('another kind of video is refused, and so is a picture', [file('clip.webm', 'video/webm', MB), file('clip.mov', 'video/quicktime', MB), file('cover.png', 'image/png', MB), file('song.mp3', 'audio/mpeg', MB)].every((one) => (loopFileProblem(one) ?? '').startsWith('A loop video has to be an MP4 file.')))
  check('a file the computer has no kind for goes by its name', loopFileProblem(file('CLIP.MP4', '', MB)) === null && loopFileProblem(file('clip.m4v', '', MB)) === null && loopFileProblem(file('clip.mov', '', MB)) !== null && loopFileProblem(file('clip', '', MB)) !== null)
  check('an empty file is refused', loopFileProblem(file('clip.mp4', 'video/mp4', 0)) === 'This file is empty.')

  const start = (text) => Uint8Array.from([0, 0, 0, 24, ...[...text].map((letter) => letter.charCodeAt(0))])
  check('an MP4 says so near its start', looksLikeMp4(start('ftypisom')) && looksLikeMp4(start('ftypmp42')))
  check('anything else does not', !looksLikeMp4(start('RIFFxxxx')) && !looksLikeMp4(Uint8Array.from([0, 0, 0, 24, 102, 116, 121])) && !looksLikeMp4(new Uint8Array(0)) && !looksLikeMp4(Uint8Array.from([...'not a video'].map((letter) => letter.charCodeAt(0)))))

  check('up to ten seconds is fine, and a hair over still counts as ten', loopLengthProblem(2) === null && loopLengthProblem(10) === null && loopLengthProblem(LOOP_MAX_SECONDS + LOOP_SLACK_SECONDS) === null && LOOP_MAX_SECONDS === 10)
  check('longer is refused, with its length', (loopLengthProblem(10.3) ?? '').startsWith('This video is 10.3 seconds long. A loop video can be 10 seconds at most') && (loopLengthProblem(11.6) ?? '').startsWith('This video is 11.6 seconds long.'))
  check('a length that says nothing is refused too', [0, -1, Number.NaN, Number.POSITIVE_INFINITY].every((seconds) => (loopLengthProblem(seconds) ?? '').startsWith('This video could not be read.')))

  check('a loop video lives in the folder of its song, under a new name every time', loopPath('abc', '1a2b3c4d') === 'songs/abc/loop-1a2b3c4d.mp4' && loopPath('abc', 'x') !== loopPath('abc', 'y'))
  check('sizes read in megabytes, small ones in kilobytes', formatSize(3.44 * MB) === '3.4 MB' && formatSize(MB) === '1.0 MB' && formatSize(640 * 1024) === '640 KB' && formatSize(63475) === '62 KB' && formatSize(10) === '1 KB')
  check('what is known about a clip is said in one line', loopFacts(2, 63475) === '2.0 seconds, 62 KB' && loopFacts(9.96, 7.5 * MB) === '10.0 seconds, 7.5 MB')
}

// ---------------------------------------------------------------------------
// The release tour and end credits (step 3.3): which cards a tour has, how
// long each stays, the rules for its two files, and when credits roll.
{
  const MB = 1024 * 1024
  const none = { note: null, noteAudioPath: null, introVideoPath: null }
  const same = (cards, words) => cards.join(' ') === words
  check('an EP without a note: the cover, the tracks, Start listening', same(tourCards('ep', none, 5), 'cover tracks start'))
  check('with a note the note card comes second', same(tourCards('album', { ...none, note: 'Hello' }, 12), 'cover note tracks start'))
  check('a voice note alone brings the note card too', same(tourCards('ep', { ...none, noteAudioPath: 'releases/a/note-1.mp3' }, 3), 'cover note tracks start'))
  check('a note of spaces only is no note', same(tourCards('ep', { ...none, note: '   ' }, 3), 'cover tracks start') && !hasNote({ note: ' ', noteAudioPath: null }) && hasNote({ note: 'x', noteAudioPath: null }))
  check('a single has the first card only, also with a note', same(tourCards('single', { ...none, note: 'Hello' }, 1), 'cover'))
  check('an intro video takes the place of the cover reveal', same(tourCards('ep', { ...none, introVideoPath: 'releases/a/intro-1.mp4', note: 'Hi' }, 4), 'intro note tracks start'))
  check('on a single too', same(tourCards('single', { ...none, introVideoPath: 'releases/a/intro-1.mp4' }, 1), 'intro'))
  check('a release with no tracks to list leaves the tracklist out', same(tourCards('ep', none, 0), 'cover start'))

  check('the cover card stays a little over four seconds', cardTime('cover', null, 5) === COVER_MS && COVER_MS >= 4000 && COVER_MS <= 5000)
  check('a short note stays four seconds, a long one nine at most', noteTime('Hi') === 4000 && noteTime('x'.repeat(NOTE_MAX)) === 9000 && noteTime(null) === 4000)
  check('in between, a longer note stays longer', noteTime('x'.repeat(60)) === 5800 && noteTime('x'.repeat(100)) > noteTime('x'.repeat(60)))
  check('the tracks come 120 ms apart', TRACK_STAGGER_MS === 120)
  check('the tracklist stays until every row is in and can be read', tracksTime(5) === 1400 + 5 * 120 + 2200 && tracksTime(1) < tracksTime(5) && tracksTime(40) === 7000)
  check('the last card and the intro video wait', cardTime('start', null, 5) === null && cardTime('intro', null, 5) === null)
  const about = (content, tracks) => tourCards('ep', content, tracks).reduce((sum, card) => sum + (cardTime(card, content.note, tracks) ?? 0), 0)
  check('a tour of five tracks with a note runs about fifteen seconds', about({ ...none, note: 'x'.repeat(70) }, 5) > 12000 && about({ ...none, note: 'x'.repeat(70) }, 5) < 18000)

  const file = (name, type, size) => ({ name, type, size })
  check('a voice note can be an MP3 or an M4A', noteAudioKind(file('note.mp3', 'audio/mpeg', MB)) === 'mp3' && noteAudioKind(file('note.m4a', 'audio/mp4', MB)) === 'm4a' && noteAudioKind(file('note.m4a', 'audio/x-m4a', MB)) === 'm4a')
  check('a file the computer has no kind for goes by its name', noteAudioKind(file('NOTE.M4A', '', MB)) === 'm4a' && noteAudioKind(file('note.MP3', '', MB)) === 'mp3' && noteAudioKind(file('note.wav', '', MB)) === null)
  check('other sound files, pictures and videos are refused', [file('note.wav', 'audio/wav', MB), file('note.ogg', 'audio/ogg', MB), file('cover.png', 'image/png', MB), file('clip.mp4', 'video/mp4', MB)].every((one) => (noteAudioProblem(one) ?? '').startsWith('A voice note has to be an MP3 or M4A file')))
  check('up to 10 MB is fine, more is refused with its size', noteAudioProblem(file('note.mp3', 'audio/mpeg', NOTE_AUDIO_MAX_BYTES)) === null && (noteAudioProblem(file('note.mp3', 'audio/mpeg', NOTE_AUDIO_MAX_BYTES + 1)) ?? '').startsWith('This recording is 10.1 MB. A voice note can be 10 MB at most'))
  check('an empty recording is refused', noteAudioProblem(file('note.mp3', 'audio/mpeg', 0)) === 'This file is empty.')
  check('up to three minutes is fine, longer is refused with its length', noteAudioLengthProblem(42) === null && noteAudioLengthProblem(180.6) === null && (noteAudioLengthProblem(200) ?? '').startsWith('This recording is 3:20 long. A voice note can be 3 minutes at most'))
  check('a length that says nothing is refused', [0, -1, Number.NaN, Number.POSITIVE_INFINITY].every((seconds) => (noteAudioLengthProblem(seconds) ?? '').startsWith('This recording could not be read.')))

  check('an intro video has to be an MP4', introFileProblem(file('intro.mp4', 'video/mp4', 5 * MB)) === null && introFileProblem(file('INTRO.MP4', '', MB)) === null && (introFileProblem(file('intro.mov', 'video/quicktime', MB)) ?? '').startsWith('An intro video has to be an MP4 file'))
  check('up to 20 MB, and the words say how big a bigger one is', introFileProblem(file('intro.mp4', 'video/mp4', INTRO_MAX_BYTES)) === null && INTRO_MAX_BYTES === 20 * MB && (introFileProblem(file('intro.mp4', 'video/mp4', 31.02 * MB)) ?? '').startsWith('This video is 31.1 MB. An intro video can be 20 MB at most'))
  check('up to thirty seconds, longer is refused with its length', introLengthProblem(12) === null && introLengthProblem(30.4) === null && (introLengthProblem(41.26) ?? '').startsWith('This video is 41.3 seconds long. An intro video can be 30 seconds at most'))

  check('both files live in the folder of their release, under a new name every time', noteAudioPath('abc', '1a2b', 'm4a') === 'releases/abc/note-1a2b.m4a' && noteAudioPath('abc', '1a2b', 'mp3') === 'releases/abc/note-1a2b.mp3' && introVideoPath('abc', '9z') === 'releases/abc/intro-9z.mp4')
  check('what is known about a recording is said in one line', soundFacts(42.7, 640 * 1024) === '0:42, 640 KB' && soundFacts(125, 2.5 * MB) === '2:05, 2.5 MB')

  check('credits roll for an EP or album that has any', rollsCredits('ep', 2, 0) && rollsCredits('album', 0, 3) && !rollsCredits('ep', 0, 0))
  check('never for a single', !rollsCredits('single', 2, 5))

  const at = (completedAt) => ({ completedAt })
  const before = new Map()
  check('a release first heard of is not new, completed or not', newlyCompleted(before, { a: at(null), b: at('2026-12-01T10:00:00Z') }).length === 0)
  check('nothing changed: nothing new', newlyCompleted(before, { a: at(null), b: at('2026-12-01T10:00:00Z') }).length === 0)
  check('the one that goes from open to completed is new', newlyCompleted(before, { a: at('2026-12-14T18:00:00Z'), b: at('2026-12-01T10:00:00Z') }).join() === 'a')
  check('and only once', newlyCompleted(before, { a: at('2026-12-14T18:00:00Z'), b: at('2026-12-01T10:00:00Z') }).length === 0)
  check('after a logout everything is forgotten', newlyCompleted(before, {}).length === 0 && before.size === 0)
  check('so the next listener starts fresh', newlyCompleted(before, { a: at('2026-12-14T18:00:00Z') }).length === 0)

  check('the credits climb at a steady pace', rollSeconds(800, 2000) === 2800 / ROLL_SPEED && rollSeconds(800, 4000) > rollSeconds(800, 2000))
  check('a short roll still takes its time', rollSeconds(400, 10) === ROLL_SHORTEST_SECONDS && rollSeconds(-5, Number.NaN) >= ROLL_SHORTEST_SECONDS)
}

// ---------------------------------------------------------------------------
// Lyric moments and line notes (step 3.4): what a line can carry besides its
// words and its time, and when a moment plays.
{
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
  const song = [
    { t: 1, text: 'First line' },
    { t: 4, text: 'Second line', effect: 'hit' },
    { t: null, text: '' },
    { t: 8, text: 'Third line', note: 'Written on a train.' },
    { t: 12, text: 'Fourth line', effect: 'flash', note: 'The loud one.' },
  ]

  check('there are four moments: Hit, Glow, Shake, Flash', LYRIC_EFFECTS.map((effect) => effect.value).join() === 'hit,glow,shake,flash' && effectLabel('hit') === 'Hit' && effectLabel('flash') === 'Flash')
  check('nothing else counts as one', isEffect('glow') && !isEffect('spin') && !isEffect('') && !isEffect(null) && !isEffect(3))

  check('saved lines come back with their moment and their note', same(parseLyrics(song), song))
  check('a moment the app does not know is left out, the line stays', same(parseLyrics([{ t: 1, text: 'One', effect: 'spin' }]), [{ t: 1, text: 'One' }]))
  check('a note is trimmed, and one of spaces only is no note', same(parseLyrics([{ t: 1, text: 'One', note: '  Hello  ' }, { t: 2, text: 'Two', note: '   ' }, { t: 3, text: 'Three', note: 7 }]), [{ t: 1, text: 'One', note: 'Hello' }, { t: 2, text: 'Two' }, { t: 3, text: 'Three' }]))
  check('a note is cut at 400 letters', parseLyrics([{ t: 1, text: 'One', note: 'x'.repeat(500) }])[0].note.length === LINE_NOTE_MAX && LINE_NOTE_MAX === 400)
  check('a gap carries neither', same(parseLyrics([{ t: 1, text: '', effect: 'hit', note: 'No' }]), [{ t: 1, text: '' }]))

  const withGlow = setEffect(song, 0, 'glow')
  check('a line is given a moment, and the list it came from is left as it was', withGlow[0].effect === 'glow' && song[0].effect === undefined && withGlow[1] === song[1])
  check('one moment a line: a new one takes the place of the old', setEffect(song, 1, 'shake')[1].effect === 'shake')
  check('taking a moment away leaves no trace, and keeps the note', same(setEffect(song, 4, null)[4], { t: 12, text: 'Fourth line', note: 'The loud one.' }) && same(setEffect(song, 1, null)[1], { t: 4, text: 'Second line' }))
  check('the same moment again, a gap, or a line that is not there change nothing', setEffect(song, 1, 'hit') === song && setEffect(song, 2, 'hit') === song && setEffect(song, 99, 'hit') === song && setEffect(song, 0, null) === song)

  check('a line is given a note', setNote(song, 0, 'Hello')[0].note === 'Hello' && song[0].note === undefined)
  check('while typing, a space at the end stays', setNote(song, 0, 'Hello ')[0].note === 'Hello ')
  check('an emptied note is gone, and the moment stays', same(setNote(song, 4, '')[4], { t: 12, text: 'Fourth line', effect: 'flash' }) && same(setNote(song, 3, '   ')[3], { t: 8, text: 'Third line' }))
  check('a note is cut at 400 letters as it is typed', setNote(song, 0, 'x'.repeat(450))[0].note.length === 400)
  check('the same note again, a gap, or a line that is not there change nothing', setNote(song, 3, 'Written on a train.') === song && setNote(song, 2, 'x') === song && setNote(song, 99, 'x') === song)
  check('what is saved has trimmed notes and nothing empty', same(toSaved(setNote(setNote(song, 0, ' Hi '), 1, '  ')), [{ t: 1, text: 'First line', note: 'Hi' }, ...song.slice(1)]))
  check('moments and notes are counted', same(extrasCount(song), { moments: 2, notes: 2 }) && same(extrasCount([]), { moments: 0, notes: 0 }))

  // The time tools leave them alone.
  check('timing, nudging and moving lines keep moments and notes', same(nudge(song, 1, 0.1)[1], { t: 4.1, text: 'Second line', effect: 'hit' }) && shiftAll(song, 1)[4].note === 'The loud one.' && setTime(song, 3, 9)[3].note === 'Written on a train.' && clearFrom(song, 0)[1].effect === 'hit' && clearTime(song, 4)[4].effect === 'flash')

  // Editing the words.
  const corrected = mergeText(song, 'First line\nSecond line, fixed\n\nThird line\nFourth line')
  check('a line whose words are corrected keeps its time, its moment and its note', same(corrected[1], { t: 4, text: 'Second line, fixed', effect: 'hit' }) && same(corrected[3], song[3]) && same(corrected[4], song[4]))
  const added = mergeText(song, 'A new opening\nFirst line\nSecond line\n\nThird line\nFourth line')
  check('a line that is added has none, and the others keep theirs', same(added[0], { t: null, text: 'A new opening' }) && same(added[2], song[1]) && same(added[5], song[4]))
  const removed = mergeText(song, 'First line\n\nThird line\nFourth line')
  check('a line that is taken out takes its moment with it', same(removed.map((line) => line.effect ?? '-'), ['-', '-', '-', 'flash']) && removed[2].note === 'Written on a train.')

  // Reading the words again from a file.
  const fromFile = parseLrc('[00:02.00]First line\n[00:05.00]Second line\n[00:09.00]Third line\n[00:13.00]A line that is new')
  const kept = keepExtras(song, fromFile)
  check('lines read from a file take over the moments and notes of the same words', same(kept, [{ t: 2, text: 'First line' }, { t: 5, text: 'Second line', effect: 'hit' }, { t: 9, text: 'Third line', note: 'Written on a train.' }, { t: 13, text: 'A line that is new' }]))
  const chorus = [{ t: 1, text: 'La la', effect: 'glow' }, { t: 2, text: 'La la' }, { t: 3, text: 'La la', note: 'Third time' }]
  check('lines sung more than once keep theirs in order', same(keepExtras(chorus, [{ t: 5, text: 'La la' }, { t: 6, text: 'La la' }]), [{ t: 5, text: 'La la', effect: 'glow' }, { t: 6, text: 'La la', note: 'Third time' }]))
  check('with nothing to take over, the new lines are as they came', same(keepExtras([], fromFile), fromFile) && same(keepExtras(song, []), []))
  check('an LRC file holds the times and the words only', toLrc(song) === '[00:01.00]First line\n[00:04.00]Second line\n[00:08.00]Third line\n[00:12.00]Fourth line')

  // When a moment plays.
  check('a moment plays as its line starts', momentDue(song, 1, 4) === 'hit' && momentDue(song, 1, 4.3) === 'hit' && momentDue(song, 4, 12.05) === 'flash')
  check('but not when the words are opened in the middle of the line', momentDue(song, 1, 4 + MOMENT_WINDOW_SECONDS + 0.1) === null && momentDue(song, 1, 6) === null)
  check('a line without one plays nothing, nor does no line at all', momentDue(song, 0, 1) === null && momentDue(song, -1, 0) === null && momentDue(song, 99, 0) === null)
  check('a line without a time never plays its moment', momentDue([{ t: null, text: 'One', effect: 'hit' }], 0, 0) === null)

  check('a Hit stays until a little before the next line', hitTime(song, 1) === 2200 && hitTime([{ t: 1, text: 'One', effect: 'hit' }, { t: 2.6, text: 'Two' }], 0) === 1450)
  check('never shorter than a blink, never longer than a wait', hitTime([{ t: 1, text: 'One' }, { t: 1.2, text: 'Two' }], 0) === HIT_SHORTEST_MS && hitTime(song, 4) === HIT_LONGEST_MS && HIT_SHORTEST_MS === 900 && HIT_LONGEST_MS === 2200)
}

// ---------------------------------------------------------------------------
// New mixes and deluxe tracks (step 3.5): what the mixes of a song are called
// and how they are listed, which tracks are deluxe, new or out, and when a
// deluxe track drops.
{
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
  const first = { id: 'a', label: '', createdAt: '2026-12-01T10:00:00+00:00' }
  const second = { id: 'b', label: '  Radio   edit ', createdAt: '2026-12-05T10:00:00+00:00' }
  const third = { id: 'c', label: '', createdAt: '2026-12-09T10:00:00+00:00' }

  check('mixes are put in the order they were uploaded', same(oldestFirst([third, first, second]).map((mix) => mix.id), ['a', 'b', 'c']))
  check('two uploaded in the same instant keep a steady order', same(oldestFirst([{ ...first, id: 'z' }, first]).map((mix) => mix.id), ['a', 'z']))
  check('a list shows the newest mix first', same(listMixes([first, second, third], 'c').map((named) => named.mix.id), ['c', 'b', 'a']))
  check('a mix without a name is called by its number, counted from the first one uploaded', same(listMixes([third, first, second], 'c').map((named) => named.name), ['Mix 3', 'Radio edit', 'Mix 1']))
  check('the mix friends hear is marked, whichever it is', same(listMixes([first, second, third], 'a').map((named) => named.current), [false, false, true]) && listMixes([first], null)[0].current === false)
  check('the list changes nothing in what it was given', first.label === '' && second.label === '  Radio   edit ')
  check('a typed name loses the spaces around it and rows of spaces inside', tidyMixName('  2027   remaster ') === '2027 remaster' && tidyMixName('   ') === '')
  check('a name is cut at 60 letters, without a space left at its end', tidyMixName('x'.repeat(59) + ' yz').length === 59 && tidyMixName('y'.repeat(80)).length === MIX_NAME_MAX && MIX_NAME_MAX === 60)
  check('a track says how many mixes it has', mixCount(2) === '2 mixes' && mixCount(3) === '3 mixes')

  const queue = [
    { songId: 's1', versionId: 'v1', durationMs: 1000, audioPath: 'p1', analysisPath: 'a1', title: 'One' },
    { songId: 's2', versionId: 'v2', durationMs: 2000, audioPath: 'p2', analysisPath: 'a2', title: 'Two' },
  ]
  const swapped = withMix(queue, { id: 'old', songId: 's2', durationMs: 2500, audioPath: 'p-old', analysisPath: null }, 'Demo')
  check('a queue with one song in an older mix: that mix\u2019s sound, length and name', same(swapped[1], { songId: 's2', versionId: 'old', durationMs: 2500, audioPath: 'p-old', analysisPath: null, title: 'Two', mixName: 'Demo' }))
  check('the other songs and the queue it came from are left alone', swapped[0] === queue[0] && queue[1].versionId === 'v2' && queue[1].mixName === undefined)

  // Deluxe tracks.
  const day = 86_400_000
  const now = Date.parse('2026-12-20T12:00:00Z')
  const standard = { id: 1, edition: 'standard', availableAt: null }
  const out = { id: 2, edition: 'deluxe', availableAt: '2026-12-19T12:00:00Z' }
  const coming = { id: 3, edition: 'deluxe', availableAt: '2026-12-21T12:00:00Z' }
  const old = { id: 4, edition: 'deluxe', availableAt: '2026-11-01T12:00:00Z' }
  check('the tracks fall into the release as it came out, and the deluxe tracks', same(byEdition([out, standard, coming]), { standard: [standard], deluxe: [out, coming] }) && same(byEdition([]), { standard: [], deluxe: [] }))
  check('a track without a time of its own is out; a deluxe track is out from its time on', isOut(standard, now) && isOut(out, now) && !isOut(coming, now) && isOut(coming, Date.parse(coming.availableAt)))
  check('a deluxe track that came out lately and was not played is new', isNew(out, false, now))
  check('it stops being new once it was played', !isNew(out, true, now))
  check('and after thirty days, played or not', NEW_DAYS === 30 && isNew(out, false, Date.parse(out.availableAt) + 30 * day - 1) && !isNew(out, false, Date.parse(out.availableAt) + 30 * day) && !isNew(old, false, now))
  check('a track of the release as it came out is never new, nor one that is not out yet', !isNew(standard, false, now) && !isNew(coming, false, now) && !isNew({ edition: 'deluxe', availableAt: null }, false, now))

  check('deluxe tracks added "right away" carry no time: the server takes the moment', same(deluxeDrop('now', '', '', now), { at: null }) && same(deluxeDrop('now', '2020-01-01', '10:00', now), { at: null }))
  check('a set time is read on Cairo\u2019s clock', same(deluxeDrop('later', '2026-12-25', '21:00', now), { at: '2026-12-25T19:00:00.000Z' }))
  check('a day or time that is missing or not real is refused', 'problem' in deluxeDrop('later', '', '21:00', now) && 'problem' in deluxeDrop('later', '2026-12-25', '', now) && 'problem' in deluxeDrop('later', '2026-02-30', '21:00', now))
  check('so is a time that has passed', deluxeDrop('later', '2026-12-20', '13:59', now).problem?.includes('passed') === true && 'at' in deluxeDrop('later', '2026-12-20', '14:01', now))
}

// ---------------------------------------------------------------------------
// Extras (step 4.1): the kinds, the rules that open them and what each still
// needs, what a friend reads under a locked one, and where the files go.
{
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
  const home = { releaseId: 'rel', songId: null }
  const songHome = { releaseId: 'rel', songId: 'song' }
  const none = { threshold: null, songId: null, releaseId: null, unlockAt: null }
  const always = { type: 'always', ...none }
  const now = Date.parse('2026-12-20T12:00:00Z')
  const nameOf = (id) => ({ song: 'Night Drive' })[id] ?? null
  // The Rules screen has a function of the same name.
  const ruleProblem = extraRuleProblem

  check('a release can get a note, audio or photos; a song also a loop video and a visualizer style', same(kindsFor(false), ['note', 'audio', 'images']) && same(kindsFor(true), ['note', 'audio', 'images', 'video', 'visualizer']))
  check('every kind has a name, also the hidden track that is made elsewhere', EXTRA_KINDS.every((kind) => kindLabel(kind.value) === kind.label) && kindLabel('hidden_track') === 'Hidden track' && kindLabel('images') === 'Photos')
  check('there are six rules, and only those count as one', EXTRA_RULES.length === 6 && EXTRA_RULES.every((rule) => isRule(rule.value)) && !isRule('never') && !isRule(null))

  // Picking a rule.
  check('picking the rule it already has changes nothing', ruleOf('always', always, home) === always)
  check('listens of a song start at three, of the extra\u2019s own song', same(ruleOf('song_listens', always, songHome), { ...none, type: 'song_listens', threshold: LISTENS_DEFAULT, songId: 'song' }) && LISTENS_DEFAULT === 3)
  check('for a release\u2019s extra the song still has to be picked', ruleOf('song_listens', always, home).songId === null)
  check('completing means completing this release', same(ruleOf('release_complete', always, home), { ...none, type: 'release_complete', releaseId: 'rel' }))
  check('a group goal starts at 25: of the song for a song\u2019s extra, of the whole release otherwise', same(ruleOf('group_goal', always, songHome), { ...none, type: 'group_goal', threshold: GROUP_GOAL_DEFAULT, songId: 'song' }) && same(ruleOf('group_goal', always, home), { ...none, type: 'group_goal', threshold: 25, releaseId: 'rel' }))
  check('a rule keeps only what its kind uses', same(ruleOf('manual', { type: 'song_listens', threshold: 5, songId: 'song', releaseId: null, unlockAt: null }, songHome), { ...none, type: 'manual' }) && same(ruleOf('always', { type: 'date', ...none, unlockAt: '2026-12-25T19:00:00.000Z' }, home), { ...none, type: 'always' }))
  check('a song picked before is kept when the rule turns to listens', ruleOf('song_listens', { type: 'group_goal', threshold: 25, songId: 'other', releaseId: null, unlockAt: null }, songHome).songId === 'other')

  // What a rule still needs.
  check('always, by hand and a finished rule need nothing', ruleProblem(always) === null && ruleProblem({ type: 'manual', ...none }) === null && ruleProblem({ type: 'song_listens', ...none, threshold: 3, songId: 'song' }) === null && ruleProblem({ type: 'release_complete', ...none, releaseId: 'rel' }) === null)
  check('listens need a song and a number', ruleProblem({ type: 'song_listens', ...none, threshold: 3 })?.includes('Pick the song') === true && ruleProblem({ type: 'song_listens', ...none, songId: 'song' })?.includes('how many') === true && ruleProblem({ type: 'song_listens', ...none, songId: 'song', threshold: 0 }) !== null && ruleProblem({ type: 'song_listens', ...none, songId: 'song', threshold: 2.5 }) !== null)
  check('a date needs a real day and time', ruleProblem({ type: 'date', ...none }) !== null && ruleProblem({ type: 'date', ...none, unlockAt: 'soon' }) !== null && ruleProblem({ type: 'date', ...none, unlockAt: '2026-12-25T19:00:00.000Z' }) === null)
  check('a group goal needs something to count and a number', ruleProblem({ type: 'group_goal', ...none, threshold: 25 })?.includes('counted') === true && ruleProblem({ type: 'group_goal', ...none, releaseId: 'rel' }) !== null && ruleProblem({ type: 'group_goal', ...none, releaseId: 'rel', threshold: 25 }) === null)
  check('a rule that lost its release says so', ruleProblem({ type: 'release_complete', ...none }) !== null)
  check('a number of listens is a whole number from 1 up', parseThreshold(' 12 ') === 12 && parseThreshold('1') === 1 && parseThreshold('100000') === 100000 && parseThreshold('100001') === null && parseThreshold('0') === null && parseThreshold('3.5') === null && parseThreshold('-2') === null && parseThreshold('five') === null && parseThreshold('') === null)

  // In words, for the admin.
  check('listens of a song, in a sentence', ruleSentence({ type: 'song_listens', ...none, threshold: 3, songId: 'song' }, nameOf, now) === 'Opens for a friend after 3 full listens of \u201cNight Drive\u201d.' && ruleSentence({ type: 'song_listens', ...none, threshold: 1, songId: 'song' }, nameOf, now).includes('after 1 full listen of'))
  check('a song that is not on the release is said to be so', ruleSentence({ type: 'song_listens', ...none, threshold: 3, songId: 'gone' }, nameOf, now).includes('a song that is not on this release'))
  check('a group goal of the release, and of a song', ruleSentence({ type: 'group_goal', ...none, threshold: 25, releaseId: 'rel' }, nameOf, now) === 'Opens for everyone once all friends together have 25 full listens of this release.' && ruleSentence({ type: 'group_goal', ...none, threshold: 25, songId: 'song' }, nameOf, now).endsWith('of \u201cNight Drive\u201d.'))
  check('a date ahead "opens", a date behind "is open since", on Cairo\u2019s clock', ruleSentence({ type: 'date', ...none, unlockAt: '2026-12-25T19:00:00.000Z' }, nameOf, now) === 'Opens for everyone Fri 25 Dec, 21:00 (Cairo time).' && ruleSentence({ type: 'date', ...none, unlockAt: '2026-12-19T19:00:00.000Z' }, nameOf, now).startsWith('Open for everyone since Sat 19 Dec, 21:00'))
  check('the other rules, in a sentence', ruleSentence(always, nameOf, now).startsWith('Open for every friend') && ruleSentence({ type: 'manual', ...none }, nameOf, now).includes('by hand') && ruleSentence({ type: 'release_complete', ...none, releaseId: 'rel' }, nameOf, now).includes('every track of this release'))
  check('a rule that is not finished says so and nothing else', ruleSentence({ type: 'date', ...none }, nameOf, now).startsWith('Not finished'))
  check('a title loses its spare spaces and is cut at 80 letters', tidyTitle('  First   demo ') === 'First demo' && tidyTitle('x'.repeat(100)).length === EXTRA_TITLE_MAX && EXTRA_TITLE_MAX === 80)

  // What a friend reads under a locked extra.
  check('listens: 2 of 5 listens', lockedLine({ ruleType: 'song_listens', have: 2, need: 5, unlockAt: null }) === '2 of 5 listens' && lockedLine({ ruleType: 'song_listens', have: 0, need: 1, unlockAt: null }) === '0 of 1 listen')
  check('never more than it needs', lockedLine({ ruleType: 'song_listens', have: 9, need: 5, unlockAt: null }) === '5 of 5 listens')
  check('the group goal reads like the spec: Crew listens 18 / 25', lockedLine({ ruleType: 'group_goal', have: 18, need: 25, unlockAt: null }) === 'Crew listens 18 / 25')
  check('completing a release counts tracks', lockedLine({ ruleType: 'release_complete', have: 3, need: 7, unlockAt: null }) === '3 of 7 tracks heard')
  check('a date says when', lockedLine({ ruleType: 'date', have: null, need: null, unlockAt: '2026-12-25T19:00:00.000Z' }) === 'Opens Fri 25 Dec, 21:00')
  check('anything else is simply locked', lockedLine({ ruleType: 'manual', have: null, need: null, unlockAt: null }) === 'Locked' && lockedLine({ ruleType: 'song_listens', have: null, need: null, unlockAt: null }) === 'Locked' && lockedLine({ ruleType: 'date', have: null, need: null, unlockAt: null }) === 'Locked')
  check('how far along, from 0 to 1', lockedShare({ ruleType: 'group_goal', have: 5, need: 20, unlockAt: null }) === 0.25 && lockedShare({ ruleType: 'group_goal', have: 30, need: 20, unlockAt: null }) === 1 && lockedShare({ ruleType: 'manual', have: null, need: null, unlockAt: null }) === null && lockedShare({ ruleType: 'song_listens', have: 1, need: 0, unlockAt: null }) === null)

  // Files.
  check('every file of an extra is inside its own folder', [extraAudioPath('e1', 'abc', 'm4a'), extraVideoPath('e1', 'abc'), extraImagePath('e1', 4, 'abc')].every((path) => path.startsWith(extraFolder('e1') + '/')) && extraFolder('e1') === 'extras/e1')
  check('the files are named for what they are', extraAudioPath('e1', 'abc', 'mp3') === 'extras/e1/audio-abc.mp3' && extraVideoPath('e1', 'abc') === 'extras/e1/loop-abc.mp4' && extraImagePath('e1', 4, 'abc') === 'extras/e1/photo-004-abc.jpg')
  const folder = ['extras/e1/photo-010-zz.jpg', 'extras/e1/audio-abc.mp3', 'extras/e1/photo-002-aa.jpg', 'extras/e1/photo-003-bb.jpg']
  check('the photos of a folder come in their order, and only the photos', same(photosIn(folder), ['extras/e1/photo-002-aa.jpg', 'extras/e1/photo-003-bb.jpg', 'extras/e1/photo-010-zz.jpg']))
  check('the next photo gets one more than the highest number', nextPhotoNumber(folder) === 11 && nextPhotoNumber([]) === 1 && nextPhotoNumber(['extras/e1/audio-abc.mp3']) === 1)
  check('audio must be MP3 or M4A, not empty, and 20 MB at most', extraAudioProblem({ name: 'a.wav', type: 'audio/wav', size: 10 }, null)?.includes('MP3 or M4A') === true && extraAudioProblem({ name: 'a.mp3', type: 'audio/mpeg', size: 0 }, 'mp3') === 'This file is empty.' && extraAudioProblem({ name: 'a.mp3', type: 'audio/mpeg', size: EXTRA_AUDIO_MAX_BYTES + 1 }, 'mp3')?.includes('20 MB at most') === true && extraAudioProblem({ name: 'a.mp3', type: 'audio/mpeg', size: EXTRA_AUDIO_MAX_BYTES }, 'mp3') === null)
  check('a photo is saved with its longer side at 1600 at most, in its own shape', same(photoSize(4000, 3000), { width: 1600, height: 1200 }) && same(photoSize(3000, 4000), { width: 1200, height: 1600 }))
  check('and never made bigger than it is', same(photoSize(800, 600), { width: 800, height: 600 }) && same(photoSize(5000, 3), { width: 1600, height: 1 }))
}

// ---------------------------------------------------------------------------
// Extras on the listener screens (step 4.2): how the list from the server is
// sorted onto the release page, the crew's goal bars, what a locked row
// says, what an open extra changes on Now Playing, and the unlock reveal.
{
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
  const extra = (id, more = {}) => ({
    id, releaseId: 'rel', songId: null, kind: 'note', title: '', position: 1, unlocked: false, body: null, mediaPath: null,
    ruleType: 'manual', ruleSongId: null, ruleReleaseId: null, unlockAt: null, have: null, need: null, ...more,
  })
  const ofSong = (id, songId, more = {}) => extra(id, { releaseId: null, songId, ...more })
  const nameOf = (id) => ({ s1: 'Night Drive', s2: 'Slow Burn' })[id] ?? null
  const when = (iso) => `on ${iso.slice(0, 10)}`

  check('a row is called by its title, or by what kind of thing it is', extraName(extra('a', { title: ' First demo ' })) === 'First demo' && extraName(extra('a', { kind: 'images' })) === 'Photos' && extraName(extra('a', { kind: 'hidden_track' })) === 'Hidden track')
  check('notes, audio and photos open in a panel; the rest do not', ['note', 'audio', 'images'].every(opensInSheet) && !['video', 'visualizer', 'hidden_track'].some(opensInSheet))

  // Sorting the list.
  const list = [
    extra('r1', { unlocked: true }),
    extra('r2', { kind: 'audio' }),
    ofSong('a1', 's1', { unlocked: true }),
    ofSong('a2', 's1', { kind: 'video' }),
    ofSong('b1', 's2', { kind: 'images' }),
    ofSong('h1', null, { kind: 'hidden_track', title: 'One more' }),
    ofSong('h2', 's9', { kind: 'hidden_track', unlocked: true }),
  ]
  const groups = groupExtras(list)
  check('the release\u2019s own extras stay together, in their order', same(groups.release.map((one) => one.id), ['r1', 'r2']))
  check('each song has its own, open and locked alike', same(Object.keys(groups.songs), ['s1', 's2']) && same(groups.songs.s1.map((one) => one.id), ['a1', 'a2']) && same(groups.songs.s2.map((one) => one.id), ['b1']))
  check('a hidden track that is still locked is a row to show', same(groups.hidden.map((one) => one.id), ['h1']))
  check('one that has opened is a song to mark, and no row', same(groups.found, ['s9']) && !groups.release.concat(...Object.values(groups.songs)).some((one) => one.kind === 'hidden_track'))
  check('an empty list sorts into nothing', same(groupExtras([]), { release: [], songs: {}, hidden: [], found: [] }))
  check('how much of a song\u2019s page is open', same(behindCount(groups.songs.s1), { open: 1, all: 2 }) && same(behindCount(undefined), { open: 0, all: 0 }))

  // The goal bars.
  const goal = (id, more) => extra(id, { ruleType: 'group_goal', ruleReleaseId: 'rel', have: 18, need: 25, title: id, ...more })
  const goals = goalsOf([goal('Demo'), goal('Photos'), goal('Far', { need: 100 }), goal('Song goal', { ruleReleaseId: null, ruleSongId: 's1', have: 30, need: 25, unlocked: true }), extra('x', { ruleType: 'song_listens', have: 1, need: 3 }), goal('Broken', { have: null })])
  check('extras that wait for the same count of the same thing share one bar', goals.length === 3 && same(goals.find((one) => one.key === 'release:25')?.opens, ['Demo', 'Photos']))
  check('goals under way come first, the nearest first; reached ones last', same(goals.map((one) => one.key), ['release:25', 'release:100', 's1:25']))
  check('a reached goal is full and never over', same(goals[2], { key: 's1:25', have: 25, need: 25, songId: 's1', done: true, opens: ['Song goal'] }))
  check('the bar reads like the spec', goalLine(goals[0]) === 'Crew listens 18 / 25')
  check('other rules and goals without numbers make no bar', goalsOf([extra('x', { ruleType: 'song_listens', have: 1, need: 3 }), goal('y', { need: 0 })]).length === 0)
  check('what a goal opens, in a few words', namesLine([]) === '' && namesLine(['A']) === 'A' && namesLine(['A', 'B']) === 'A and B' && namesLine(['A', 'B', 'C', 'D']) === 'A, B and 2 more')

  // A locked row.
  check('listens of a song name the song', lockedDetail(extra('a', { ruleType: 'song_listens', ruleSongId: 's1', have: 2, need: 5 }), nameOf, when) === '2 of 5 listens of \u201cNight Drive\u201d')
  check('a song the listener cannot see is not named', lockedDetail(extra('a', { ruleType: 'song_listens', ruleSongId: 'gone', have: 2, need: 5 }), nameOf, when) === '2 of 5 listens')
  check('a goal on a song names it too; one on the release does not', lockedDetail(goal('a', { ruleReleaseId: null, ruleSongId: 's2' }), nameOf, when) === 'Crew listens 18 / 25 of \u201cSlow Burn\u201d' && lockedDetail(goal('a'), nameOf, when) === 'Crew listens 18 / 25')
  check('a date is said the way the screen wants it', lockedDetail(extra('a', { ruleType: 'date', unlockAt: '2026-12-25T19:00:00.000Z' }), nameOf, when) === 'Opens on 2026-12-25')
  check('completing counts tracks, and by hand is simply locked', lockedDetail(extra('a', { ruleType: 'release_complete', ruleReleaseId: 'rel', have: 3, need: 7 }), nameOf, when) === '3 of 7 tracks heard' && lockedDetail(extra('a'), nameOf, when) === 'Locked')

  // Looks.
  const looks = looksOf([
    ofSong('v1', 's1', { kind: 'video', unlocked: true, mediaPath: 'extras/v1/loop-a.mp4' }),
    ofSong('v2', 's1', { kind: 'video', unlocked: true, mediaPath: 'extras/v2/loop-b.mp4' }),
    ofSong('v3', 's1', { kind: 'video' }),
    ofSong('z1', 's1', { kind: 'visualizer', unlocked: true, body: 'bars' }),
    ofSong('z2', 's2', { kind: 'visualizer', unlocked: true, body: 'auto' }),
    ofSong('z3', 's2', { kind: 'visualizer', unlocked: true, body: 'sparkles' }),
    ofSong('n1', 's2', { kind: 'note', unlocked: true, body: 'bars' }),
  ])
  check('an open loop video and visualizer style replace the song\u2019s own; the last open one wins', same(looks, { s1: { loopVideo: 'extras/v2/loop-b.mp4', visualizer: 'bars' } }))
  check('locked ones, and styles that are not styles, change nothing', looks.s2 === undefined)

  // The reveal.
  const now = [extra('always', { unlocked: true, ruleType: 'always' }), extra('seen', { unlocked: true }), extra('new', { unlocked: true, ruleType: 'song_listens' }), extra('locked')]
  check('what opened since the last look: open, once locked, not shown yet', same(newlyOpen(now, new Set(['seen'])).map((one) => one.id), ['new']))
  check('every kind has its words in the reveal', ['note', 'audio', 'images', 'video', 'visualizer', 'hidden_track'].every((kind) => revealKind(kind).length > 3) && revealKind('hidden_track') === 'A hidden track')
  check('the reveal counts what opened', revealTitle(1) === 'Unlocked' && revealTitle(3) === '3 unlocked')

  // What the device remembers.
  check('the device\u2019s note of shown unlocks reads back, whatever was saved', same(readSeen('["a","b"]'), ['a', 'b']) && same(readSeen(null), []) && same(readSeen('not json'), []) && same(readSeen('{"a":1}'), []) && same(readSeen('["a",3,null]'), ['a']))
  check('new ones are added once, the oldest go first', same(withSeen(['a', 'b'], ['b', 'c']), ['a', 'b', 'c']) && withSeen(Array.from({ length: 400 }, (_, index) => 'x' + index), ['new']).length === 400 && withSeen(Array.from({ length: 400 }, (_, index) => 'x' + index), ['new'])[0] === 'x1')

  // The keeper of extras.
  {
    const seen = new Map()
    const memory = { read: (user) => new Set(seen.get(user) ?? []), add: (user, ids) => seen.set(user, [...(seen.get(user) ?? []), ...ids]) }
    const answers = { rel: [extra('a', { ruleType: 'song_listens' })] }
    const asked = []
    let hold = null
    const unlocks = createUnlocks({
      load: async (id) => {
        asked.push(id)
        if (hold) await hold
        if (answers[id] === 'fail') throw new Error('offline')
        return answers[id] ?? []
      },
      seen: memory,
    })
    const state = () => unlocks.store.getState()

    unlocks.put('rel', [extra('a', { unlocked: true, ruleType: 'song_listens' })])
    check('with nobody logged in as a friend, nothing is revealed', state().reveal === null && state().lists.rel.length === 1)
    unlocks.setPerson('early')
    check('a list that came before the app knew who is there is looked through once it knows', same(state().reveal?.extras.map((one) => one.id), ['a']))
    check('a reveal that never reached the screen is not remembered as shown', seen.get('early') === undefined)
    unlocks.clear()
    unlocks.setPerson('me')
    unlocks.put('rel', [extra('a', { ruleType: 'song_listens' }), extra('free', { unlocked: true, ruleType: 'always' })])
    check('locked extras and always-open ones set off nothing', state().reveal === null)
    answers.rel = [extra('a', { unlocked: true, ruleType: 'song_listens' }), extra('b', { unlocked: true, ruleType: 'group_goal' })]
    await unlocks.refresh('rel')
    check('asking the server again finds what opened, and offers it', same(state().reveal?.extras.map((one) => one.id), ['a', 'b']) && state().reveal.releaseId === 'rel')
    unlocks.shown()
    check('it is noted as shown the moment it is on screen', same(seen.get('me'), ['a', 'b']))
    answers.other = [extra('c', { unlocked: true })]
    await unlocks.refresh('other')
    check('one reveal at a time: what opens meanwhile waits', same(state().reveal.extras.map((one) => one.id), ['a', 'b']) && state().lists.other.length === 1)
    unlocks.closeReveal()
    check('closing the reveal brings up what waited', same(state().reveal?.extras.map((one) => one.id), ['c']) && state().reveal.releaseId === 'other')
    unlocks.closeReveal()
    check('then there is nothing left to show', state().reveal === null)
    await unlocks.refresh('rel')
    check('what was shown once is never offered again', state().reveal === null)

    asked.length = 0
    let release
    hold = new Promise((resolve) => (release = resolve))
    const first = unlocks.refresh('rel')
    const second = unlocks.refresh('rel')
    release()
    hold = null
    await Promise.all([first, second])
    await new Promise((resolve) => setTimeout(resolve, 0))
    check('two questions at the same moment share one, and one more is asked after it', asked.length === 2)
    answers.rel = 'fail'
    await unlocks.refresh('rel')
    check('no answer: what was known stays', state().lists.rel.length === 2)

    unlocks.clear()
    unlocks.setPerson('you')
    answers.rel = [extra('a', { unlocked: true, ruleType: 'song_listens' })]
    await unlocks.refresh('rel')
    unlocks.closeReveal()
    check('another person on the same device gets their own reveal, noted when it is closed at the latest', same(seen.get('you'), ['a']) && state().reveal === null)
    unlocks.clear()
    check('logging out forgets the lists and the reveal', same(state(), { lists: {}, reveal: null }))
  }
}

// ---------------------------------------------------------------------------
// Ticket stubs and what plays after a listen (step 4.3): reading the server's
// stubs, putting them on a shelf, their words, and the stage that plays the
// end credits, the stub and the unlock reveal one at a time and in order.
{
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
  const row = (more = {}) => ({ release_id: 'rel', completed_at: '2026-12-14T20:00:00+00:00', listener_number: 2, listeners: 6, ...more })

  check('a stub from the server is read as it is', same(stubRows([row()]), [{ releaseId: 'rel', completedAt: '2026-12-14T20:00:00+00:00', listenerNumber: 2, listeners: 6 }]))
  check('a stub never has fewer listeners than its own number', stubRows([row({ listeners: 1 })])[0].listeners === 2 && stubRows([row({ listeners: null })])[0].listeners === 2)
  check('rows that make no sense are left out', stubRows([row({ release_id: '' }), row({ completed_at: 'soon' }), row({ listener_number: 0 }), row({ listener_number: 1.5 }), null, 'x']).length === 0 && stubRows(null).length === 0 && stubRows({}).length === 0)

  const theme = { background: '#000000' }
  const releases = [
    { id: 'a', title: 'Alpha', type: 'ep', coverPath: 'releases/a/cover.jpg', theme },
    { id: 'b', title: 'Beta', type: 'single', coverPath: null, theme },
    { id: 'c', title: 'Aardvark', type: 'album', coverPath: null, theme },
  ]
  const shelf = stubsOf(
    stubRows([row({ release_id: 'a', completed_at: '2026-12-01T10:00:00Z' }), row({ release_id: 'b', completed_at: '2026-12-10T10:00:00Z', listener_number: 1 }), row({ release_id: 'gone' }), row({ release_id: 'c', completed_at: '2026-12-01T10:00:00Z' })]),
    releases,
  )
  check('a shelf has the newest stub first; stubs of the same moment go by title', same(shelf.map((stub) => stub.title), ['Beta', 'Aardvark', 'Alpha']))
  check('a stub of a release the viewer does not have is left out', shelf.length === 3 && !shelf.some((stub) => stub.releaseId === 'gone'))
  check('a stub carries what it shows of its release', shelf[2].coverPath === 'releases/a/cover.jpg' && shelf[2].type === 'ep' && shelf[2].theme === theme && shelf[2].listenerNumber === 2)
  check('the number reads like the spec: #2 of 6', stubNumber(shelf[2]) === '#2' && stubOutOf(shelf[2]) === 'of 6' && stubLine(shelf[2]) === 'Listener #2 of 6')
  check('the first to finish is told so', stubPraise({ listenerNumber: 1 }) === 'You were the first to hear all of it.' && stubPraise({ listenerNumber: 2 }) === 'You heard all of it.')
  check('a shelf counts its stubs', shelfCount(0) === 'No stubs yet' && shelfCount(1) === '1 stub' && shelfCount(4) === '4 stubs')
  check('an empty shelf speaks to whoever looks at it', emptyShelf({ mine: true, admin: false, name: 'Sara' }).startsWith('Hear every track') && emptyShelf({ mine: false, admin: false, name: 'Sara' }) === 'Sara has not finished a release yet.' && emptyShelf({ mine: true, admin: true, name: 'Omar' }).startsWith('Ticket stubs are for your friends') && emptyShelf({ mine: false, admin: true, name: 'Omar' }) === 'The artist does not collect stubs.')

  // The stage.
  {
    const stage = createStage()
    const state = () => stage.store.getState()
    const on = () => state().current?.key ?? null
    const line = () => state().waiting.map((item) => item.key).join(',')

    check('an empty stage shows nothing', on() === null && line() === '')
    stage.offer({ kind: 'unlock', key: 'u1' })
    check('what is offered to a free stage starts at once', on() === 'u1' && line() === '')
    stage.offer({ kind: 'unlock', key: 'u2' })
    stage.offer({ kind: 'stub', key: 's1' })
    stage.offer({ kind: 'credits', key: 'c1' })
    check('what is on stays on; the rest waits', on() === 'u1' && line() === 'u2,s1,c1')
    stage.offer({ kind: 'stub', key: 's1' })
    stage.offer({ kind: 'unlock', key: 'u1' })
    check('the same thing offered twice is in line once, and what was on never comes back', line() === 'u2,s1,c1')
    stage.done()
    check('the next is the one that belongs first: credits before a stub before an unlock', on() === 'c1' && line() === 'u2,s1')
    stage.done()
    check('then the stub', on() === 's1')
    stage.done()
    check('then the unlock', on() === 'u2' && line() === '')
    stage.done()
    stage.done()
    check('closing with nothing on does nothing', on() === null)

    const letGo = stage.hold()
    stage.offer({ kind: 'unlock', key: 'u3' })
    check('while something is still being found out, nothing starts', on() === null && line() === 'u3')
    const second = stage.hold()
    letGo()
    letGo()
    check('one hold let go, twice even, does not free the stage while another is on', on() === null)
    stage.offer({ kind: 'stub', key: 's2' })
    second()
    check('when the last hold is let go, the one that belongs first starts: the stub, though the unlock came first', on() === 's2' && line() === 'u3')

    stage.setOpen(false)
    stage.done()
    check('a stage that is shut (a tour is up, the app is in a pocket) starts nothing', on() === null && line() === 'u3')
    stage.setOpen(true)
    check('and goes on when it opens', on() === 'u3')
    stage.setOpen(false)
    check('shutting the stage leaves what is on alone', on() === 'u3')
    stage.setOpen(true)

    stage.offer({ kind: 'credits', key: 'c2' })
    stage.clear()
    check('logging out empties the stage', on() === null && line() === '')
    stage.offer({ kind: 'credits', key: 'c2' })
    check('and the next person starts fresh', on() === 'c2')
  }
}

const failed = results.filter((passed) => !passed).length
console.log(`\n${results.length - failed} of ${results.length} checks passed`)
process.exit(failed ? 1 : 0)
