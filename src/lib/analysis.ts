// The audio analysis file of a song.
//
// The player never passes sound through the browser's audio tools (that would
// stop the music on a locked iPhone), so nothing can listen to a song while it
// plays. Instead the admin's browser looks at the whole song once, when it is
// uploaded, and saves two small lists. Every visual later reads them by
// playback time:
//   peaks   how loud each 800th of the song is: the shape of the waveform
//   levels  for every 20th of a second, how strong each of 16 bands of pitch
//           is, from the lowest notes to the highest: what the visualizers
//           move to
//
// Nothing here needs a browser, so the checks can run it too.

export const ANALYSIS_VERSION = 1
export const PEAK_COUNT = 800
export const BAND_COUNT = 16
export const FRAMES_PER_SECOND = 20
// A level of 255 is the loudest the song gets. Every step down is
// LEVEL_RANGE_DB / 255 decibels quieter, and 0 is anything below that range.
export const LEVEL_RANGE_DB = 60

// How many samples are looked at for one moment (about a 20th of a second).
const FFT_SIZE = 2048
// The 16 bands split this range of pitch evenly, the way the ear hears it.
const LOWEST_HZ = 40
const HIGHEST_HZ = 16000
// The loudest level counts as "the loudest the song gets" only up to this
// share of all levels, so that one click does not flatten everything else.
const LOUDEST_SHARE = 0.999
// A song quieter than this everywhere is treated as silence, not turned up.
const QUIETEST_SONG_DB = -40
const SILENCE = 1e-4

export interface Analysis {
  // The length of the song in seconds.
  duration: number
  // PEAK_COUNT numbers from 0 to 255.
  peaks: Uint8Array
  // BAND_COUNT numbers from 0 to 255 for each 20th of a second, low notes
  // first: frame 0 band 0, frame 0 band 1, ... frame 1 band 0, ...
  levels: Uint8Array
}

export interface AnalyzeOptions {
  // Called now and then during the work, so the screen can stay alive.
  pause?: () => Promise<void>
}

export interface Fft {
  size: number
  // Replaces the two lists (real and imaginary parts) with their transform.
  transform(re: Float64Array, im: Float64Array): void
}

// A fast Fourier transform for lists of `size` numbers (a power of two): it
// turns a stretch of sound into how much of each pitch is in it.
export function createFft(size: number): Fft {
  const bits = Math.round(Math.log2(size))
  if (size < 2 || 1 << bits !== size) throw new Error('The size must be a power of two.')
  const reversed = new Uint32Array(size)
  for (let i = 0; i < size; i += 1) {
    let r = 0
    for (let b = 0; b < bits; b += 1) r |= ((i >> b) & 1) << (bits - 1 - b)
    reversed[i] = r
  }
  const cos = new Float64Array(size / 2)
  const sin = new Float64Array(size / 2)
  for (let i = 0; i < size / 2; i += 1) {
    cos[i] = Math.cos((2 * Math.PI * i) / size)
    sin[i] = Math.sin((2 * Math.PI * i) / size)
  }

  return {
    size,
    transform(re, im) {
      for (let i = 0; i < size; i += 1) {
        const j = reversed[i]
        if (j > i) {
          const r = re[i]
          re[i] = re[j]
          re[j] = r
          const m = im[i]
          im[i] = im[j]
          im[j] = m
        }
      }
      for (let half = 1; half < size; half <<= 1) {
        const stride = size / (half << 1)
        for (let start = 0; start < size; start += half << 1) {
          for (let k = 0, t = 0; k < half; k += 1, t += stride) {
            const a = start + k
            const b = a + half
            const xr = re[b] * cos[t] + im[b] * sin[t]
            const xi = im[b] * cos[t] - re[b] * sin[t]
            re[b] = re[a] - xr
            im[b] = im[a] - xi
            re[a] += xr
            im[a] += xi
          }
        }
      }
    },
  }
}

interface Bands {
  // For each band: the first pitch slot it covers, and how much of that slot
  // and of each following one belongs to it.
  first: Int32Array
  weights: Float64Array[]
}

function makeBands(sampleRate: number): Bands {
  const first = new Int32Array(BAND_COUNT)
  const weights: Float64Array[] = []
  const slotsPerHz = FFT_SIZE / sampleRate
  const top = FFT_SIZE / 2 - 1
  for (let band = 0; band < BAND_COUNT; band += 1) {
    const low = LOWEST_HZ * (HIGHEST_HZ / LOWEST_HZ) ** (band / BAND_COUNT) * slotsPerHz
    const high = LOWEST_HZ * (HIGHEST_HZ / LOWEST_HZ) ** ((band + 1) / BAND_COUNT) * slotsPerHz
    // Slot k covers k - 0.5 to k + 0.5. Slot 0 is no pitch at all, so it is left out.
    const from = Math.min(top, Math.max(1, Math.floor(low + 0.5)))
    const to = Math.min(top, Math.max(from, Math.floor(high + 0.5)))
    const share = new Float64Array(to - from + 1)
    for (let k = from; k <= to; k += 1) share[k - from] = Math.max(0, Math.min(high, k + 0.5) - Math.max(low, k - 0.5))
    first[band] = from
    weights.push(share)
  }
  return { first, weights }
}

// Looks at a whole decoded song. `channels` is the sound itself: one list of
// samples (numbers from -1 to 1) per channel, left then right.
export async function analyzeAudio(channels: ArrayLike<number>[], sampleRate: number, options: AnalyzeOptions = {}): Promise<Analysis> {
  const left = channels[0] ?? []
  const right = channels[1] ?? left
  const length = Math.min(left.length, right.length)
  const { pause } = options

  // --- The waveform: how loud each 800th of the song is ----------------------
  const loudness = new Float64Array(PEAK_COUNT)
  let loudest = 0
  for (let p = 0; p < PEAK_COUNT; p += 1) {
    const from = Math.floor((p * length) / PEAK_COUNT)
    const to = Math.floor(((p + 1) * length) / PEAK_COUNT)
    let sum = 0
    for (let i = from; i < to; i += 1) {
      const sample = (left[i] + right[i]) * 0.5
      sum += sample * sample
    }
    loudness[p] = to > from ? Math.sqrt(sum / (to - from)) : 0
    if (loudness[p] > loudest) loudest = loudness[p]
    if (pause && p % 50 === 49) await pause()
  }
  const peaks = new Uint8Array(PEAK_COUNT)
  if (loudest > SILENCE) {
    for (let p = 0; p < PEAK_COUNT; p += 1) peaks[p] = Math.round((255 * loudness[p]) / loudest)
  }

  // --- The levels: 16 bands of pitch, 20 times a second ----------------------
  const frames = Math.ceil((length * FRAMES_PER_SECOND) / sampleRate)
  const fft = createFft(FFT_SIZE)
  const bands = makeBands(sampleRate)
  // The stretch of sound fades in and out at its ends, so that cutting it out
  // of the song does not add pitches that are not there.
  const fade = new Float64Array(FFT_SIZE)
  for (let n = 0; n < FFT_SIZE; n += 1) fade[n] = 0.5 - 0.5 * Math.cos((2 * Math.PI * n) / FFT_SIZE)
  const re = new Float64Array(FFT_SIZE)
  const im = new Float64Array(FFT_SIZE)
  const energy = new Float32Array(frames * BAND_COUNT)

  for (let frame = 0; frame < frames; frame += 1) {
    const middle = Math.round(((frame + 0.5) * sampleRate) / FRAMES_PER_SECOND)
    const from = middle - FFT_SIZE / 2
    for (let n = 0; n < FFT_SIZE; n += 1) {
      const i = from + n
      re[n] = i >= 0 && i < length ? (left[i] + right[i]) * 0.5 * fade[n] : 0
      im[n] = 0
    }
    fft.transform(re, im)
    for (let band = 0; band < BAND_COUNT; band += 1) {
      const share = bands.weights[band]
      const start = bands.first[band]
      let sum = 0
      for (let j = 0; j < share.length; j += 1) {
        const k = start + j
        sum += share[j] * (re[k] * re[k] + im[k] * im[k])
      }
      energy[frame * BAND_COUNT + band] = sum
    }
    if (pause && frame % 128 === 127) await pause()
  }

  // The energy one pure tone at full volume puts into its band.
  const fullVolume = 1.5 * (FFT_SIZE / 4) ** 2
  const sorted = energy.slice().sort()
  const reference = Math.max(sorted[Math.floor(LOUDEST_SHARE * (sorted.length - 1))] ?? 0, fullVolume * 10 ** (QUIETEST_SONG_DB / 10))
  const levels = new Uint8Array(frames * BAND_COUNT)
  for (let i = 0; i < energy.length; i += 1) {
    if (energy[i] <= 0) continue
    const decibels = 10 * Math.log10(energy[i] / reference)
    levels[i] = Math.round(255 * Math.min(1, Math.max(0, 1 + decibels / LEVEL_RANGE_DB)))
  }

  return { duration: length / sampleRate, peaks, levels }
}

// --- The file ------------------------------------------------------------------
// analysis.json holds the peaks as a list of numbers and the levels packed as
// base64 text, which keeps a three-minute song under 100 kB.

const PACK = 0x8000

function toBase64(bytes: Uint8Array): string {
  let text = ''
  for (let at = 0; at < bytes.length; at += PACK) text += String.fromCharCode(...bytes.subarray(at, at + PACK))
  return btoa(text)
}

function fromBase64(text: string): Uint8Array {
  const raw = atob(text)
  const bytes = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i += 1) bytes[i] = raw.charCodeAt(i)
  return bytes
}

export function encodeAnalysis(analysis: Analysis): string {
  return JSON.stringify({
    version: ANALYSIS_VERSION,
    duration: Math.round(analysis.duration * 1000) / 1000,
    peaks: Array.from(analysis.peaks),
    fps: FRAMES_PER_SECOND,
    bands: BAND_COUNT,
    range: LEVEL_RANGE_DB,
    levels: toBase64(analysis.levels),
  })
}

// Reads analysis.json back. Gives null when the text is not an analysis file
// this app knows, so a visual can simply leave itself out.
export function parseAnalysis(text: string): Analysis | null {
  try {
    const file: unknown = JSON.parse(text)
    if (typeof file !== 'object' || file === null) return null
    const { version, duration, peaks, fps, bands, range, levels } = file as Record<string, unknown>
    if (version !== ANALYSIS_VERSION || fps !== FRAMES_PER_SECOND || bands !== BAND_COUNT || range !== LEVEL_RANGE_DB) return null
    if (typeof duration !== 'number' || !(duration >= 0) || typeof levels !== 'string') return null
    if (!Array.isArray(peaks) || peaks.length !== PEAK_COUNT) return null
    if (!peaks.every((peak) => Number.isInteger(peak) && peak >= 0 && peak <= 255)) return null
    const unpacked = fromBase64(levels)
    if (unpacked.length % BAND_COUNT !== 0) return null
    return { duration, peaks: Uint8Array.from(peaks as number[]), levels: unpacked }
  } catch {
    return null
  }
}
