// Makes buttons answer the hand. Anything with the class "react" (see
// src/index.css) gets a light that follows the pointer across it, and on a
// phone a light where the finger lands. A metal button's shine also turns
// toward the pointer.
//
// One listener for the whole page does this, so buttons need no code of
// their own: the class is enough.

const LIT_MS = 380

function place(target: EventTarget | null, x: number, y: number): HTMLElement | null {
  if (!(target instanceof Element)) return null
  const button = target.closest<HTMLElement>('.react')
  if (!button) return null
  const box = button.getBoundingClientRect()
  button.style.setProperty('--mx', `${Math.round(x - box.left)}px`)
  button.style.setProperty('--my', `${Math.round(y - box.top)}px`)
  if (button.classList.contains('tilt')) {
    // How far from the middle, from -1 to 1 each way: what leans, leans toward it.
    const lean = (at: number, size: number) => (size > 0 ? Math.min(Math.max((at / size) * 2 - 1, -1), 1).toFixed(2) : '0')
    button.style.setProperty('--tx', lean(x - box.left, box.width))
    button.style.setProperty('--ty', lean(y - box.top, box.height))
  }
  if (button.classList.contains('metal')) {
    // The shine turns to face the pointer: up to a third of a turn either way.
    const across = box.width > 0 ? (x - box.left) / box.width - 0.5 : 0
    button.style.setProperty('--shine-turn', `${Math.round(across * 120)}deg`)
  }
  return button
}

let started = false

// Call once when the app starts.
export function startReactive(): void {
  if (started || typeof document === 'undefined') return
  started = true
  const fading = new WeakMap<HTMLElement, number>()

  document.addEventListener(
    'pointermove',
    (event) => {
      // A finger has no hover: its light is set when it lands.
      if (event.pointerType === 'mouse' || event.pointerType === 'pen') place(event.target, event.clientX, event.clientY)
    },
    { passive: true },
  )
  document.addEventListener(
    'pointerdown',
    (event) => {
      const button = place(event.target, event.clientX, event.clientY)
      if (!button) return
      window.clearTimeout(fading.get(button))
      button.setAttribute('data-lit', '')
      fading.set(
        button,
        window.setTimeout(() => button.removeAttribute('data-lit'), LIT_MS),
      )
    },
    { passive: true },
  )
}
