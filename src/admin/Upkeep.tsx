import { useEffect, useState } from 'react'
import { ErrorNote } from '../components/form.tsx'
import { messageOf } from '../lib/errors.ts'
import { DATABASE_LIMIT_BYTES, exportData, loadUsage, MEDIA_LIMIT_BYTES, sizeWords, type Usage } from '../lib/upkeep.ts'
import { plural } from '../lib/words.ts'
import { card, quietButton } from './parts.tsx'

// On the admin's first screen: how full the free plan is, and a button that
// downloads everything as one file.
export default function Upkeep() {
  const [usage, setUsage] = useState<Usage | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let cancelled = false
    loadUsage().then(
      (next) => !cancelled && setUsage(next),
      (failure: unknown) => !cancelled && setError(messageOf(failure)),
    )
    return () => {
      cancelled = true
    }
  }, [])

  const download = async () => {
    setBusy(true)
    setError(null)
    try {
      const file = new Blob([JSON.stringify(await exportData(), null, 2)], { type: 'application/json' })
      const link = document.createElement('a')
      link.href = URL.createObjectURL(file)
      link.download = `music-export-${new Date().toISOString().slice(0, 10)}.json`
      link.click()
      setTimeout(() => URL.revokeObjectURL(link.href), 10_000)
    } catch (failure) {
      setError(messageOf(failure))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section aria-labelledby="upkeep-heading" data-upkeep="" className={`${card} flex flex-col gap-4`}>
      <h2 id="upkeep-heading" className="text-lg font-semibold">
        Storage
      </h2>
      {usage && (
        <>
          <Meter label={`Songs, covers and videos (${plural(usage.mediaFiles, 'file', 'files')})`} used={usage.mediaBytes} limit={MEDIA_LIMIT_BYTES} />
          <Meter label="Database" used={usage.databaseBytes} limit={DATABASE_LIMIT_BYTES} />
        </>
      )}
      {!usage && !error && <p className="text-sm text-neutral-400">Loading…</p>}
      {error && <ErrorNote>{error}</ErrorNote>}
      <div className="flex flex-col items-start gap-2">
        <button type="button" disabled={busy} onClick={() => void download()} className={quietButton}>
          {busy ? 'Collecting…' : 'Download everything as a file'}
        </button>
        <p className="text-sm text-neutral-400">One file with every table and the list of media files, as a backup. The songs themselves stay on the server.</p>
      </div>
    </section>
  )
}

function Meter({ label, used, limit }: { label: string; used: number; limit: number }) {
  const part = Math.min(used / limit, 1)
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex justify-between gap-3 text-sm">
        <span className="text-neutral-300">{label}</span>
        <span className="text-neutral-400 tabular-nums">
          {sizeWords(used)} of {sizeWords(limit)}
        </span>
      </div>
      <div role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(part * 100)} className="h-2 overflow-hidden rounded-full bg-neutral-800">
        <div className={`h-full rounded-full ${part > 0.9 ? 'bg-red-500' : part > 0.7 ? 'bg-amber-400' : 'bg-emerald-500'}`} style={{ width: `${Math.max(part * 100, 1)}%` }} />
      </div>
    </div>
  )
}
