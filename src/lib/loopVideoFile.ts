import { loopFileProblem, loopLengthProblem, looksLikeMp4 } from './loopVideo.ts'

// Looks at a video file the admin picked, in the browser, before anything is
// uploaded: is it an MP4, small enough, short enough, and can this browser
// play it at all? Fails with the reason in words.

export interface LoopVideoFacts {
  seconds: number
  width: number
  height: number
}

function lengthOf(file: Blob): Promise<LoopVideoFacts> {
  return new Promise((resolve, reject) => {
    const address = URL.createObjectURL(file)
    const video = document.createElement('video')
    const done = (finish: () => void) => {
      clearTimeout(timer)
      video.removeAttribute('src')
      video.load()
      URL.revokeObjectURL(address)
      finish()
    }
    const unreadable = () => done(() => reject(new Error('This browser cannot play this video. Export it as MP4 (H.264) and pick it again.')))
    const timer = setTimeout(unreadable, 15000)
    video.preload = 'metadata'
    video.muted = true
    video.onloadedmetadata = () => {
      const facts = { seconds: video.duration, width: video.videoWidth, height: video.videoHeight }
      done(() => resolve(facts))
    }
    video.onerror = unreadable
    video.src = address
  })
}

export async function readLoopVideo(file: File): Promise<LoopVideoFacts> {
  const problem = loopFileProblem(file)
  if (problem) throw new Error(problem)
  const start = new Uint8Array(await file.slice(0, 12).arrayBuffer())
  if (!looksLikeMp4(start)) throw new Error('This file is named like an MP4 but is not one. Export the clip as MP4 and pick it again.')
  const facts = await lengthOf(file)
  const tooLong = loopLengthProblem(facts.seconds)
  if (tooLong) throw new Error(tooLong)
  if (facts.width === 0 || facts.height === 0) throw new Error('This file has sound but no picture. Pick a video.')
  return facts
}
