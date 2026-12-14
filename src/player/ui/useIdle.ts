import { useCallback, useEffect, useRef, useState } from 'react'

// True once nothing has moved for `ms` milliseconds. `wake` says "something
// moved": call it on a mouse move, a tap, a key.
export function useIdle(ms: number): { idle: boolean; wake: () => void } {
  const [idle, setIdle] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  const wake = useCallback(() => {
    setIdle(false)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setIdle(true), ms)
  }, [ms])

  // The count starts the moment the screen is there.
  useEffect(() => {
    timer.current = setTimeout(() => setIdle(true), ms)
    return () => clearTimeout(timer.current)
  }, [ms])

  return { idle, wake }
}
