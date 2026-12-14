import { parseAnalysis, type Analysis } from './analysis.ts'
import { mediaLinks } from './media.ts'

// Fetches the analysis file of a mix (see analysis.ts): the shape of its
// waveform and what the visualizers move to. The storage decides who gets
// it: a friend only for a song they may play.
//
// A song's analysis never changes (a new mix gets a new file), so what this
// tab has fetched is kept. Only the last few are, to keep memory small.

const KEEP = 8
const known = new Map<string, Promise<Analysis | null>>()

async function fetchAnalysis(path: string): Promise<Analysis | null> {
  const link = (await mediaLinks([path])).get(path)
  if (!link) return null
  const answer = await fetch(link)
  if (!answer.ok) throw new Error(`Could not load the analysis file (${answer.status}).`)
  return parseAnalysis(await answer.text())
}

// The analysis of a mix, or null when it has none this app can read. Fails
// when the file could not be fetched; the next call then tries again.
export function analysisOf(versionId: string, path: string): Promise<Analysis | null> {
  const have = known.get(versionId)
  if (have) {
    // Asked for again: it moves to the end of the line.
    known.delete(versionId)
    known.set(versionId, have)
    return have
  }
  const asked = fetchAnalysis(path)
  known.set(versionId, asked)
  asked.catch(() => {
    if (known.get(versionId) === asked) known.delete(versionId)
  })
  while (known.size > KEEP) {
    const oldest = known.keys().next().value
    if (oldest === undefined) break
    known.delete(oldest)
  }
  return asked
}

export function forgetAnalyses(): void {
  known.clear()
}
