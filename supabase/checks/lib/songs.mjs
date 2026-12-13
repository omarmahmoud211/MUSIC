// Shared by the checks that need song files: the small test song, bigger songs
// made from it, and uploading a song in pieces the way the app does.

import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { inspectMp3 } from '../../../src/lib/mp3.ts'

// tus-js-client is written for browsers and for older Node programs, so it is
// loaded the old way.
const { Upload } = createRequire(import.meta.url)('tus-js-client')

// Three seconds: a low note, silence, a high note. 320 kbps, like a real song.
export const TEST_SONG = fileURLToPath(new URL('../fixtures/tones.mp3', import.meta.url))
export const TEST_SONG_SECONDS = 3.0302

export const testSong = () => new Uint8Array(readFileSync(TEST_SONG))

// A longer song: the test song `times` times in a row. An MP3 is a row of
// small frames of sound, so songs can simply be glued together.
export function longSong(times) {
  const one = testSong()
  const frames = one.subarray(inspectMp3(one).tagBytes)
  const song = new Uint8Array(one.length + frames.length * (times - 1))
  song.set(one)
  for (let i = 1; i < times; i++) song.set(frames, one.length + frames.length * (i - 1))
  return song
}

// A real WAV file: a header, then one second of a plain note. Browsers can
// play it, so when the app refuses it, that is the app's own doing.
export function wavFile() {
  const samples = 44100
  const wav = new Uint8Array(44 + samples * 4)
  const view = new DataView(wav.buffer)
  const words = (at, text) => [...text].forEach((letter, i) => view.setUint8(at + i, letter.charCodeAt(0)))
  words(0, 'RIFF')
  view.setUint32(4, 36 + samples * 4, true)
  words(8, 'WAVEfmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 2, true)
  view.setUint32(24, 44100, true)
  view.setUint32(28, 44100 * 4, true)
  view.setUint16(32, 4, true)
  view.setUint16(34, 16, true)
  words(36, 'data')
  view.setUint32(40, samples * 4, true)
  for (let n = 0; n < samples; n++) {
    const value = Math.round(12000 * Math.sin((2 * Math.PI * 440 * n) / 44100))
    view.setInt16(44 + n * 4, value, true)
    view.setInt16(46 + n * 4, value, true)
  }
  return wav
}

export const fingerprint = (bytes) => createHash('sha256').update(bytes).digest('hex')

// The pieces the storage service takes are exactly this big.
export const PIECE_BYTES = 6 * 1024 * 1024

// Uploads bytes in pieces with the settings the app uses (src/lib/upload.ts)
// and says how it went: { ok, requests, progress } or { ok: false, status, body }.
// `token` is the login of the person uploading.
export function uploadInPieces(projectUrl, token, path, bytes, { contentType = 'audio/mpeg', cacheControl = '31536000' } = {}) {
  return new Promise((resolve) => {
    const requests = []
    const progress = []
    const upload = new Upload(Buffer.from(bytes), {
      endpoint: `${projectUrl.replace('.supabase.co', '.storage.supabase.co')}/storage/v1/upload/resumable`,
      headers: { authorization: `Bearer ${token}` },
      chunkSize: PIECE_BYTES,
      retryDelays: [0, 1000],
      uploadDataDuringCreation: true,
      storeFingerprintForResuming: false,
      metadata: { bucketName: 'media', objectName: path, contentType, cacheControl },
      onAfterResponse: (request, response) => requests.push(`${request.getMethod()} ${response.getStatus()}`),
      onProgress: (sent, total) => progress.push(sent / total),
      onSuccess: () => resolve({ ok: true, requests, progress }),
      onError: (error) =>
        resolve({
          ok: false,
          requests,
          status: error.originalResponse?.getStatus?.() ?? 0,
          body: String(error.originalResponse?.getBody?.() ?? error.message).slice(0, 300),
        }),
    })
    upload.start()
  })
}
