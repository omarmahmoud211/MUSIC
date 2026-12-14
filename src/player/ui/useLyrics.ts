import { useEffect, useState } from 'react'
import type { LyricLine } from '../../lib/lyrics.ts'
import { lyricsOf } from '../../lib/lyricsStore.ts'

const NONE: LyricLine[] = []

// The lyrics of a mix, once they have arrived. Empty while they are on their
// way, and when the song has none.
export function useLyrics(versionId: string | undefined): LyricLine[] {
  const [loaded, setLoaded] = useState<{ id: string; lines: LyricLine[] } | null>(null)

  useEffect(() => {
    if (!versionId) return
    let cancelled = false
    lyricsOf(versionId).then(
      (lines) => {
        if (!cancelled) setLoaded({ id: versionId, lines })
      },
      () => {
        // The song plays without its words.
      },
    )
    return () => {
      cancelled = true
    }
  }, [versionId])

  return loaded && loaded.id === versionId ? loaded.lines : NONE
}
