import { useEffect, useState } from 'react'

// The time, for screens that say things like "in 3 hours" or decide whether a
// drop time has come. It moves on every half minute, so such a screen stays
// right while it is left open.
export function useNow(everyMs: number = 30_000): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), everyMs)
    return () => clearInterval(timer)
  }, [everyMs])
  return now
}
