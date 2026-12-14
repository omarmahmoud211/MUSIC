import { useEffect, useState } from 'react'
import type { Analysis } from '../../lib/analysis.ts'
import { analysisOf } from '../../lib/analysisStore.ts'

// The analysis of a mix (the shape of its waveform, and what the visualizers
// move to):
//   undefined  still on its way (or it could not be fetched)
//   null       the song has none this app can read
// Either way the screen shows a plain time bar and no visualizer.
export function useAnalysisState(versionId: string | null | undefined, path: string | null | undefined): Analysis | null | undefined {
  const [loaded, setLoaded] = useState<{ id: string; analysis: Analysis | null } | null>(null)

  useEffect(() => {
    if (!versionId || !path) return
    let cancelled = false
    analysisOf(versionId, path).then(
      (analysis) => {
        if (!cancelled) setLoaded({ id: versionId, analysis })
      },
      () => {
        // The song plays without its visuals.
      },
    )
    return () => {
      cancelled = true
    }
  }, [versionId, path])

  if (!versionId || !path) return null
  return loaded && loaded.id === versionId ? loaded.analysis : undefined
}

// The same, for screens that do not care why there is none.
export function useAnalysis(versionId: string | null | undefined, path: string | null | undefined): Analysis | null {
  return useAnalysisState(versionId, path) ?? null
}
