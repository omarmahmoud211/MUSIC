// A song's loop video: a short silent clip that plays over and over behind
// the song on the Now Playing screen. The rules a file has to meet, and where
// it is kept.
//
// This file needs no server and no browser, so the checks can run it.

export const LOOP_MAX_BYTES = 8 * 1024 * 1024
export const LOOP_MAX_SECONDS = 10
// Video editors make "ten seconds" a hair longer more often than not (10.03,
// 10.07), so a clip this much over still counts as ten.
export const LOOP_SLACK_SECONDS = 0.25

// "3.4 MB", "640 KB".
export function formatSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  return `${Math.max(Math.round(bytes / 1024), 1)} KB`
}

// What is wrong with a file before it is even opened, in words, or null.
export function loopFileProblem(file: { name: string; type: string; size: number }): string | null {
  const mp4 = file.type === 'video/mp4' || (file.type === '' && /\.(mp4|m4v)$/i.test(file.name))
  if (!mp4) return 'A loop video has to be an MP4 file. Export or convert the clip as MP4 and pick it again.'
  if (file.size === 0) return 'This file is empty.'
  if (file.size > LOOP_MAX_BYTES) {
    // Rounded up, so that a file a hair over the limit never reads "8.0 MB".
    const megabytes = (Math.ceil((file.size / (1024 * 1024)) * 10) / 10).toFixed(1)
    return `This video is ${megabytes} MB. A loop video can be 8 MB at most: make it shorter, smaller or lower in quality and pick it again.`
  }
  return null
}

// An MP4 file says so near its start: the letters "ftyp" from the fifth byte on.
export function looksLikeMp4(start: Uint8Array): boolean {
  return start.length >= 8 && start[4] === 0x66 && start[5] === 0x74 && start[6] === 0x79 && start[7] === 0x70
}

// What is wrong with how long a clip is, in words, or null.
export function loopLengthProblem(seconds: number): string | null {
  if (!Number.isFinite(seconds) || seconds <= 0) return 'This video could not be read. Export it as MP4 once more and pick it again.'
  if (seconds > LOOP_MAX_SECONDS + LOOP_SLACK_SECONDS) {
    return `This video is ${seconds.toFixed(1)} seconds long. A loop video can be 10 seconds at most: cut it shorter and pick it again.`
  }
  return null
}

// Where a loop video is kept. Every upload gets a new name (`token` is a few
// random letters), so a phone never shows the old clip in place of a new one.
export const loopPath = (songId: string, token: string): string => `songs/${songId}/loop-${token}.mp4`

// "8.0 seconds, 3.4 MB".
export function loopFacts(seconds: number, bytes: number): string {
  return `${seconds.toFixed(1)} seconds, ${formatSize(bytes)}`
}
