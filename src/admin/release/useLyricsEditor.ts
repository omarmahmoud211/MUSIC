import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { messageOf } from '../../lib/errors.ts'
import type { LyricLine } from '../../lib/lyrics.ts'
import { loadLyrics, rememberLyrics, saveLyrics } from '../../lib/lyricsStore.ts'
import { createSaver, type SaveState } from '../../lib/saver.ts'
import { useFlushOnLeave } from '../useFlushOnLeave.ts'

// The lyrics of one mix while the admin works on them: loaded once, changed
// on the screen at once, and saved by themselves a moment after the last
// change (and right away when the screen is left).

export interface LyricsEditor {
  load: { status: 'loading' | 'ready' } | { status: 'error'; message: string }
  lines: LyricLine[]
  saving: SaveState
  // Changes the lines. The function gets the lines as they are right now, so
  // two taps close together both count.
  update(change: (lines: LyricLine[]) => LyricLine[]): void
  flush(): Promise<void>
  reload(): void
}

export function useLyricsEditor(versionId: string): LyricsEditor {
  const [load, setLoad] = useState<LyricsEditor['load']>({ status: 'loading' })
  const [lines, setLines] = useState<LyricLine[]>([])
  const [saving, setSaving] = useState<SaveState>({ status: 'idle' })
  const [tries, setTries] = useState(0)
  const latest = useRef<LyricLine[]>([])

  const saver = useMemo(
    () =>
      createSaver<{ lines: LyricLine[] }>(async (changes) => {
        if (!changes.lines) return
        await saveLyrics(versionId, changes.lines)
        // The player shows the new words without asking the server again.
        rememberLyrics(versionId, changes.lines)
      }, setSaving),
    [versionId],
  )
  useFlushOnLeave(saver)

  useEffect(() => {
    let cancelled = false
    loadLyrics(versionId).then(
      (found) => {
        if (cancelled) return
        latest.current = found
        rememberLyrics(versionId, found)
        setLines(found)
        setLoad({ status: 'ready' })
      },
      (error: unknown) => {
        if (!cancelled) setLoad({ status: 'error', message: messageOf(error) })
      },
    )
    return () => {
      cancelled = true
    }
  }, [versionId, tries])

  const update = useCallback<LyricsEditor['update']>(
    (change) => {
      const next = change(latest.current)
      // Nothing changed: nothing to save.
      if (next === latest.current) return
      latest.current = next
      setLines(next)
      saver.change({ lines: next })
    },
    [saver],
  )

  const reload = useCallback(() => {
    setLoad({ status: 'loading' })
    setTries((count) => count + 1)
  }, [])

  return { load, lines, saving, update, flush: saver.flush, reload }
}
