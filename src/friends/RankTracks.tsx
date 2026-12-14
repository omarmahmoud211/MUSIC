import { useEffect, useState } from 'react'
import { useReorder } from '../admin/release/useReorder.ts'
import { messageOf } from '../lib/errors.ts'
import { loadRanking, submitRanking, type RankingState } from '../lib/rankings.ts'
import { plural } from '../lib/words.ts'

// Rank the tracklist: a friend who has completed a release with three or
// more tracks drags its songs into their own order and sends it. After that
// they see the group's ranking; they can change their own at any time.
export default function RankTracks({ releaseId, completed, titleOf }: { releaseId: string; completed: boolean; titleOf: (songId: string) => string | null }) {
  const [state, setState] = useState<RankingState | null>(null)
  const [order, setOrder] = useState<string[]>([])
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const reorder = useReorder((from, to) =>
    setOrder((now) => {
      const next = [...now]
      next.splice(to, 0, ...next.splice(from, 1))
      return next
    }),
  )

  useEffect(() => {
    let cancelled = false
    loadRanking(releaseId).then(
      (next) => {
        if (cancelled) return
        setState(next)
        setOrder(next.mine && next.mine.length === next.songIds.length ? next.mine : next.songIds)
      },
      () => undefined,
    )
    return () => {
      cancelled = true
    }
    // Asked again when the release has just been completed.
  }, [releaseId, completed])

  if (!state || !state.can) return null
  const ranking = !state.mine || editing

  const send = async () => {
    setBusy(true)
    setProblem(null)
    try {
      await submitRanking(releaseId, order)
      setState(await loadRanking(releaseId))
      setEditing(false)
    } catch (error) {
      setProblem(messageOf(error))
    } finally {
      setBusy(false)
    }
  }
  const step = (index: number, by: number) =>
    setOrder((now) => {
      const next = [...now]
      const to = index + by
      if (to < 0 || to >= next.length) return now
      ;[next[index], next[to]] = [next[to], next[index]]
      return next
    })

  return (
    <section aria-labelledby="rank-heading" data-ranking={state.mine ? 'sent' : 'open'} className="flex flex-col gap-4 border-t border-ink/10 pt-8">
      <div className="flex flex-col gap-1">
        <h2 id="rank-heading" className="text-lg font-semibold">
          {ranking ? 'Rank the tracklist' : 'The crew’s ranking'}
        </h2>
        <p className="text-sm text-muted">{ranking ? 'Drag the songs into your order, best on top. Only the artist sees your own list.' : 'The average of everybody who sent theirs.'}</p>
      </div>

      {ranking ? (
        <>
          <ol ref={reorder.listRef} className="flex flex-col gap-2">
            {order.map((songId, index) => (
              <li key={songId} className={`glass flex items-center gap-3 rounded-2xl py-2 pr-2 pl-4 ${reorder.held === index ? 'shadow-2xl' : ''}`}>
                <span className="w-5 shrink-0 text-sm font-bold text-accent tabular-nums">{index + 1}</span>
                <span className="min-w-0 flex-1 truncate font-medium" dir="auto">
                  {titleOf(songId) ?? 'A track'}
                </span>
                <button type="button" aria-label="Move up" disabled={index === 0} onClick={() => step(index, -1)} className="react-soft h-9 w-9 rounded-full text-muted disabled:opacity-30">
                  ↑
                </button>
                <button type="button" aria-label="Move down" disabled={index === order.length - 1} onClick={() => step(index, 1)} className="react-soft h-9 w-9 rounded-full text-muted disabled:opacity-30">
                  ↓
                </button>
                <span {...reorder.handle(index)} aria-hidden="true" className="flex h-9 w-9 shrink-0 cursor-grab touch-none items-center justify-center text-lg text-muted select-none">
                  ≡
                </span>
              </li>
            ))}
          </ol>
          {problem && (
            <p role="alert" className="text-sm">
              {problem}
            </p>
          )}
          <div className="flex flex-wrap gap-3">
            <button type="button" disabled={busy} onClick={() => void send()} className="react metal rounded-full px-6 py-2.5 font-bold disabled:opacity-50">
              {busy ? 'Sending…' : state.mine ? 'Save my ranking' : 'Send my ranking'}
            </button>
            {state.mine && (
              <button type="button" disabled={busy} onClick={() => (setEditing(false), setOrder(state.mine ?? state.songIds))} className="react glass rounded-full px-5 py-2.5 font-semibold">
                Cancel
              </button>
            )}
          </div>
        </>
      ) : (
        <>
          <ol data-group-ranking="" className="flex flex-col gap-2">
            {(state.group ?? []).map((row, index) => (
              <li key={row.songId} className="glass flex items-center gap-3 rounded-2xl px-4 py-3">
                <span className="w-5 shrink-0 text-sm font-bold text-accent tabular-nums">{index + 1}</span>
                <span className="min-w-0 flex-1 truncate font-medium" dir="auto">
                  {titleOf(row.songId) ?? 'A track'}
                </span>
                <span className="shrink-0 text-xs text-muted">you: #{(state.mine ?? []).indexOf(row.songId) + 1}</span>
              </li>
            ))}
          </ol>
          <div className="flex flex-wrap items-center gap-3 text-sm text-muted">
            <span>{plural(state.group?.[0]?.voters ?? 0, 'ranking', 'rankings')} so far</span>
            <button type="button" onClick={() => setEditing(true)} className="underline underline-offset-4">
              Change mine
            </button>
          </div>
        </>
      )}
    </section>
  )
}
