// Tells whether a file really is an MP3 by looking at its bytes, without
// decoding it. A browser happily decodes WAV and other formats too, and the
// storage plan only has room for MP3, so the name of the file is not trusted.

export interface Mp3Info {
  // Bytes before the first frame of sound: tags such as the title, the artist
  // or an embedded picture.
  tagBytes: number
  // Of the first frame, in kbit/s. A file with a changing bitrate has others too.
  bitrate: number
  // In Hz.
  sampleRate: number
  channels: 1 | 2
}

// How far past the tag the first frame is looked for.
const SEARCH_BYTES = 128 * 1024
// A real MP3 has frame after frame. Three in a row rule out a lucky match
// inside some other kind of file.
const FRAMES_IN_A_ROW = 3

// kbit/s by index, for MPEG-1 Layer III and for MPEG-2 / 2.5 Layer III.
const BITRATES_V1 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320]
const BITRATES_V2 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160]
// Hz by index, for MPEG-1. MPEG-2 halves these and MPEG-2.5 quarters them.
const SAMPLE_RATES = [44100, 48000, 32000]

interface Frame {
  length: number
  bitrate: number
  sampleRate: number
  channels: 1 | 2
}

// Reads the four-byte header of a Layer III frame, or gives null when the
// bytes at this place are not one.
function readFrame(bytes: Uint8Array, at: number): Frame | null {
  if (at < 0 || at + 4 > bytes.length) return null
  const b1 = bytes[at + 1]
  const b2 = bytes[at + 2]
  if (bytes[at] !== 0xff || (b1 & 0xe0) !== 0xe0) return null
  const version = (b1 >> 3) & 3 // 3 = MPEG-1, 2 = MPEG-2, 0 = MPEG-2.5, 1 = not used
  const layer = (b1 >> 1) & 3 // 1 = Layer III
  const bitrateIndex = b2 >> 4
  const rateIndex = (b2 >> 2) & 3
  if (version === 1 || layer !== 1 || bitrateIndex === 0 || bitrateIndex === 15 || rateIndex === 3) return null

  const bitrate = (version === 3 ? BITRATES_V1 : BITRATES_V2)[bitrateIndex]
  const sampleRate = SAMPLE_RATES[rateIndex] / (version === 3 ? 1 : version === 2 ? 2 : 4)
  const padding = (b2 >> 1) & 1
  const length = Math.floor(((version === 3 ? 144 : 72) * bitrate * 1000) / sampleRate) + padding
  return { length, bitrate, sampleRate, channels: bytes[at + 3] >> 6 === 3 ? 1 : 2 }
}

// What the first sound frame says about the file, or null when the file is not
// an MP3.
export function inspectMp3(bytes: Uint8Array): Mp3Info | null {
  let start = 0
  // An ID3v2 tag: "ID3", two version bytes, one flags byte, then its size in
  // four bytes of seven bits each.
  if (bytes.length >= 10 && bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) {
    const size = ((bytes[6] & 0x7f) << 21) | ((bytes[7] & 0x7f) << 14) | ((bytes[8] & 0x7f) << 7) | (bytes[9] & 0x7f)
    start = 10 + size + (bytes[5] & 0x10 ? 10 : 0)
  }

  const last = Math.min(bytes.length - 4, start + SEARCH_BYTES)
  for (let at = start; at <= last; at += 1) {
    const first = readFrame(bytes, at)
    if (!first) continue
    let next = at + first.length
    let inARow = 1
    while (inARow < FRAMES_IN_A_ROW) {
      const frame = readFrame(bytes, next)
      if (!frame || frame.sampleRate !== first.sampleRate) break
      next += frame.length
      inARow += 1
    }
    if (inARow === FRAMES_IN_A_ROW) {
      return { tagBytes: at, bitrate: first.bitrate, sampleRate: first.sampleRate, channels: first.channels }
    }
  }
  return null
}
