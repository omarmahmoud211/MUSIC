import { analyzeAudio, encodeAnalysis } from './analysis.ts'
import { inspectMp3 } from './mp3.ts'
import { formatBytes, SONG_BYTES_MAX } from './songs.ts'

// Reads a song the admin picked, in the admin's own browser: makes sure it is
// an MP3, measures how long it is and builds its analysis file. Nothing is
// uploaded here.

// Every song is decoded at this rate, so that the same file gives the same
// analysis on every device.
const DECODE_RATE = 44100
// The longest stretch of work before the screen gets a turn, in milliseconds.
const WORK_SLICE = 12

export interface PreparedSong {
  durationMs: number
  // analysis.json, ready to upload.
  analysis: Blob
  // kbit/s, averaged over the whole song.
  bitrate: number
}

// Gives the screen a turn in the middle of long work. A message is used rather
// than a timer, because browsers slow timers to a crawl in a tab that is not
// in front, and an upload should not stall when the admin looks elsewhere.
function makePause(): () => Promise<void> {
  const channel = new MessageChannel()
  let last = performance.now()
  return () => {
    if (performance.now() - last < WORK_SLICE) return Promise.resolve()
    return new Promise((resolve) => {
      channel.port1.onmessage = () => {
        last = performance.now()
        resolve()
      }
      channel.port2.postMessage(null)
    })
  }
}

export async function prepareSong(file: Blob): Promise<PreparedSong> {
  if (file.size === 0) throw new Error('That file is empty.')
  if (file.size > SONG_BYTES_MAX) {
    throw new Error(`That file is ${formatBytes(file.size)}. The storage takes at most ${formatBytes(SONG_BYTES_MAX)} per song.`)
  }

  let bytes: ArrayBuffer
  try {
    bytes = await file.arrayBuffer()
  } catch {
    throw new Error('That file could not be opened. Pick it again.')
  }
  const info = inspectMp3(new Uint8Array(bytes))
  if (!info) throw new Error('That file is not an MP3. Export the song as an MP3 (320 kbps) and add it again.')

  let sound: AudioBuffer
  try {
    // Decoding empties `bytes`. The file itself is untouched and is what gets uploaded.
    sound = await new OfflineAudioContext(1, 1, DECODE_RATE).decodeAudioData(bytes)
  } catch {
    throw new Error('This browser could not read the song. The file may be damaged, or too long for this device.')
  }
  const durationMs = Math.round(sound.duration * 1000)
  if (durationMs < 1) throw new Error('That song has no sound in it.')

  const channels = [sound.getChannelData(0)]
  if (sound.numberOfChannels > 1) channels.push(sound.getChannelData(1))
  const analysis = await analyzeAudio(channels, sound.sampleRate, { pause: makePause() })

  return {
    durationMs,
    analysis: new Blob([encodeAnalysis(analysis)], { type: 'application/json' }),
    bitrate: Math.round(((file.size - info.tagBytes) * 8) / sound.duration / 1000),
  }
}
