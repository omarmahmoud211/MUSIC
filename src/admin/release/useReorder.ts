import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from 'react'

// Lets the rows of a list be dragged into a new order by a handle, with a
// finger or with a mouse. Put `listRef` on the list (one child per row) and
// `handle(index)` on each row's handle.
//
// While a row is held, nothing really moves in the list: the held row follows
// the finger and the rows it passes step aside. The order changes once, when
// the row is let go.
//
// The rows are moved by writing their style directly. Going through React for
// every move of the finger would redraw the whole list each time, and show
// the row one picture behind the finger.

// Near the top or bottom of the window the page scrolls by itself, so a row
// can be carried further than one screen.
const EDGE = 96
const FASTEST_SCROLL = 14
// How the rows that step aside get there.
const GLIDE = 'transform 150ms ease'

interface Grip {
  pointerId: number
  handle: HTMLElement
  rows: HTMLElement[]
  from: number
  // Where the row would land if it were let go now.
  to: number
  // Where the finger was inside the list when the drag began.
  startY: number
  clientY: number
  // The middle of each row as it lay when the drag began.
  middles: number[]
  // How far a row steps aside: the height of the held row plus the gap.
  step: number
}

export interface Reorder {
  listRef: RefObject<HTMLOListElement | null>
  // The row being held right now, or -1.
  held: number
  handle(index: number): {
    onPointerDown(event: ReactPointerEvent<HTMLElement>): void
    onPointerMove(event: ReactPointerEvent<HTMLElement>): void
    onPointerUp(event: ReactPointerEvent<HTMLElement>): void
    onPointerCancel(event: ReactPointerEvent<HTMLElement>): void
    onLostPointerCapture(event: ReactPointerEvent<HTMLElement>): void
  }
}

export function useReorder(onMove: (from: number, to: number) => void): Reorder {
  const listRef = useRef<HTMLOListElement>(null)
  const grip = useRef<Grip | null>(null)
  // The next look at whether the page should scroll, while a row is held.
  const frame = useRef(0)
  const [held, setHeld] = useState(-1)

  useEffect(() => () => cancelAnimationFrame(frame.current), [])

  // Puts the held row under the finger, and moves the rows it has passed out
  // of its way.
  const follow = () => {
    const now = grip.current
    const list = listRef.current
    if (!now || !list) return
    const shift = now.clientY - list.getBoundingClientRect().top - now.startY
    now.rows[now.from].style.transform = `translateY(${shift}px)`
    const middle = now.middles[now.from] + shift
    let to = now.from
    for (let index = 0; index < now.middles.length; index += 1) {
      if (Math.abs(now.middles[index] - middle) < Math.abs(now.middles[to] - middle)) to = index
    }
    if (to === now.to) return
    now.to = to
    now.rows.forEach((row, index) => {
      if (index === now.from) return
      const aside = index > now.from && index <= to ? -now.step : index < now.from && index >= to ? now.step : 0
      row.style.transform = aside === 0 ? '' : `translateY(${aside}px)`
    })
  }

  const scrollNearEdges = () => {
    const now = grip.current
    if (!now) return
    const bottom = window.innerHeight - EDGE
    let move = 0
    if (now.clientY < EDGE) move = -Math.ceil(((EDGE - now.clientY) / EDGE) * FASTEST_SCROLL)
    else if (now.clientY > bottom) move = Math.ceil(((now.clientY - bottom) / EDGE) * FASTEST_SCROLL)
    if (move !== 0) {
      const before = window.scrollY
      window.scrollBy(0, move)
      if (window.scrollY !== before) follow()
    }
    frame.current = requestAnimationFrame(scrollNearEdges)
  }

  const letGo = (pointerId: number, keep: boolean) => {
    const was = grip.current
    if (!was || was.pointerId !== pointerId) return
    cancelAnimationFrame(frame.current)
    grip.current = null
    // Everything written to the rows is taken back in one go, so no row
    // glides anywhere: the list is simply in its new order.
    for (const row of was.rows) {
      row.style.transition = ''
      row.style.transform = ''
      row.style.position = ''
      row.style.zIndex = ''
    }
    setHeld(-1)
    if (keep && was.to !== was.from) onMove(was.from, was.to)
  }

  return {
    listRef,
    held,
    handle(index) {
      return {
        onPointerDown(event) {
          const list = listRef.current
          if (!list || (event.pointerType === 'mouse' && event.button !== 0)) return
          const earlier = grip.current
          if (earlier) {
            // A second finger is ignored while a row is held. A hold whose
            // handle is gone (the list was redrawn under the finger) is over.
            if (earlier.handle.isConnected && earlier.handle.hasPointerCapture(earlier.pointerId)) return
            letGo(earlier.pointerId, false)
          }
          const rows = [...list.children] as HTMLElement[]
          if (rows.length < 2 || index >= rows.length) return
          // Keeps the browser from selecting text or scrolling instead.
          event.preventDefault()
          const handle = event.currentTarget
          handle.setPointerCapture(event.pointerId)
          const top = list.getBoundingClientRect().top
          const boxes = rows.map((row) => row.getBoundingClientRect())
          rows.forEach((row, at) => {
            if (at === index) {
              row.style.position = 'relative'
              row.style.zIndex = '5'
            } else {
              row.style.transition = GLIDE
            }
          })
          grip.current = {
            pointerId: event.pointerId,
            handle,
            rows,
            from: index,
            to: index,
            startY: event.clientY - top,
            clientY: event.clientY,
            middles: boxes.map((box) => box.top - top + box.height / 2),
            step: boxes[index].height + Math.max(0, boxes[1].top - boxes[0].bottom),
          }
          frame.current = requestAnimationFrame(scrollNearEdges)
          setHeld(index)
        },
        onPointerMove(event) {
          const now = grip.current
          if (!now || event.pointerId !== now.pointerId) return
          now.clientY = event.clientY
          follow()
        },
        onPointerUp(event) {
          letGo(event.pointerId, true)
        },
        onPointerCancel(event) {
          letGo(event.pointerId, false)
        },
        // After a normal let-go this comes too, and finds nothing left to do.
        onLostPointerCapture(event) {
          letGo(event.pointerId, false)
        },
      }
    },
  }
}
