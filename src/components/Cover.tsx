import { useState } from 'react'

// A release's cover: a square that is there from the start (so nothing jumps
// when the picture arrives) with the picture fading in on top.
export default function Cover({
  src,
  alt = '',
  eager = false,
  className = '',
}: {
  // The address of the picture, once known.
  src: string | undefined
  // Leave empty when the title stands right next to the cover.
  alt?: string
  // true for the one big cover at the top of a page; the rest load when they come near the screen.
  eager?: boolean
  className?: string
}) {
  const [shown, setShown] = useState<string | null>(null)

  return (
    <div className={`aspect-square overflow-hidden rounded-xl bg-surface shadow-xl shadow-black/40 ${className}`}>
      {src && (
        <img
          src={src}
          alt={alt}
          loading={eager ? 'eager' : 'lazy'}
          decoding="async"
          onLoad={() => setShown(src)}
          className={`h-full w-full object-cover transition-opacity duration-300 ${shown === src ? 'opacity-100' : 'opacity-0'}`}
        />
      )}
    </div>
  )
}
