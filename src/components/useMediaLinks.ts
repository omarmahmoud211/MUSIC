import { useEffect, useState } from 'react'
import { mediaLinks } from '../lib/media.ts'

const NONE = new Map<string, string>()

// Addresses for showing files (covers), by their place in storage. A file
// that is missing, or that this person may not open, simply has none; the
// screen then shows an empty box in its place.
export function useMediaLinks(paths: (string | null | undefined)[]): Map<string, string> {
  const [links, setLinks] = useState(NONE)
  // One piece of text, so that a new list with the same files changes nothing.
  const wanted = [...new Set(paths.filter((path): path is string => Boolean(path)))].sort().join('\n')

  useEffect(() => {
    if (!wanted) return
    let cancelled = false
    mediaLinks(wanted.split('\n')).then(
      (next) => {
        if (!cancelled) setLinks(next)
      },
      () => {
        // The screen works without pictures.
      },
    )
    return () => {
      cancelled = true
    }
  }, [wanted])

  return links
}
