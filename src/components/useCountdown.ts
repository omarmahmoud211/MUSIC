import { useEffect, useRef, useState } from 'react'
import { countdown, type Countdown } from '../lib/schedule.ts'
import { serverNow } from '../lib/upcoming.ts'

// The numbers of a countdown to a moment, by the server's clock. The screen
// is drawn again once a second, when a number changes. `onZero` is called
// once, when the moment has come.
export function useCountdown(until: string, onZero?: () => void): Countdown {
  const target = new Date(until).getTime()
  const [left, setLeft] = useState(() => countdown(target - serverNow()))
  const done = useRef(onZero)
  useEffect(() => {
    done.current = onZero
  })

  useEffect(() => {
    let told = false
    let shown = -1
    const look = () => {
      const now = countdown(target - serverNow())
      const total = ((now.days * 24 + now.hours) * 60 + now.minutes) * 60 + now.seconds
      if (total !== shown) {
        shown = total
        setLeft(now)
      }
      if (now.over && !told) {
        told = true
        done.current?.()
      }
    }
    look()
    const timer = setInterval(look, 250)
    return () => clearInterval(timer)
  }, [target])

  return left
}
