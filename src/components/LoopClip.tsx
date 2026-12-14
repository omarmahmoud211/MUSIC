import { useEffect, useRef, type ComponentProps } from 'react'

// A silent video that plays over and over, and pauses while the tab is
// hidden. Saying "muted, autoplay" on the element is not enough everywhere, so
// it is also started by hand; a device that refuses to play it (a phone
// saving its battery, say) is reported through onRefused.
export default function LoopClip({
  src,
  play = true,
  onRefused,
  ...rest
}: {
  src: string
  // False keeps it still until the person starts it (for less motion).
  play?: boolean
  onRefused?: () => void
} & Omit<ComponentProps<'video'>, 'src' | 'muted' | 'loop' | 'autoPlay' | 'playsInline'>) {
  const video = useRef<HTMLVideoElement>(null)
  const refused = useRef(onRefused)
  useEffect(() => {
    refused.current = onRefused
  })

  useEffect(() => {
    const element = video.current
    if (!element || !play) return
    // Said again here: a video only starts by itself when it is silent.
    element.muted = true
    const sync = () => {
      if (document.hidden) {
        element.pause()
        return
      }
      element.play().catch((error: unknown) => {
        // Stopped by a pause or a new address: nothing is wrong.
        const name = error instanceof DOMException ? error.name : ''
        if (name === 'NotAllowedError' || name === 'NotSupportedError') refused.current?.()
      })
    }
    sync()
    document.addEventListener('visibilitychange', sync)
    return () => document.removeEventListener('visibilitychange', sync)
  }, [src, play])

  return <video ref={video} src={src} muted loop playsInline autoPlay={play} preload="auto" disablePictureInPicture disableRemotePlayback {...rest} />
}
