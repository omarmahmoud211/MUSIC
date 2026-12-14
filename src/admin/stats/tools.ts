import { useEffect, useRef, useState } from 'react'
import { messageOf } from '../../lib/errors.ts'
import { timeAgo } from '../../lib/statsInfo.ts'
import { cairoDate } from '../../lib/time.ts'

// Helpers shared by the Stats screens that are not things on the screen.

export type Loaded<T> = { status: 'loading' } | { status: 'failed'; message: string; retry: () => void } | { status: 'ready'; value: T }

// Loads what a screen shows: once for each `key`, and again on "Try again".
export function useLoaded<T>(load: () => Promise<T>, key: string): Loaded<T> {
  const [tries, setTries] = useState(0)
  const [answer, setAnswer] = useState<{ to: string; value?: T; message?: string } | null>(null)
  const latest = useRef(load)
  useEffect(() => {
    latest.current = load
  })
  const wanted = `${key}#${tries}`

  useEffect(() => {
    let cancelled = false
    latest.current().then(
      (value) => {
        if (!cancelled) setAnswer({ to: wanted, value })
      },
      (error: unknown) => {
        if (!cancelled) setAnswer({ to: wanted, message: messageOf(error) })
      },
    )
    return () => {
      cancelled = true
    }
  }, [wanted])

  if (!answer || answer.to !== wanted) return { status: 'loading' }
  if (answer.message !== undefined) return { status: 'failed', message: answer.message, retry: () => setTries((count) => count + 1) }
  return { status: 'ready', value: answer.value as T }
}

// "2 hours ago", or the date when it is long ago.
export function ago(iso: string, now: number): string {
  return timeAgo(iso, now) ?? `on ${cairoDate(iso)}`
}
