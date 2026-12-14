import { useSyncExternalStore, type ReactNode } from 'react'
import { Link, useParams } from 'react-router'
import { ErrorNote } from '../../components/form.tsx'
import type { Track } from '../../lib/tracks.ts'
import { quietButton } from '../parts.tsx'
import { useWizard } from './wizard.ts'

// Finds the song a page is about (the one named in the address) in the
// wizard's tracklist, and shows the page once it is there. While the list
// loads, when it failed, and when the song is not on this release, it says so
// instead.

export interface FoundTrack {
  track: Track
  // Its place on the release, counted from 1, and how many tracks there are.
  number: number
  count: number
}

export default function TrackOfRoute({ back, children }: { back: ReactNode; children: (found: FoundTrack) => ReactNode }) {
  const { songId = '' } = useParams()
  const { work } = useWizard()
  const list = useSyncExternalStore(work.tracks.subscribe, work.tracks.state)

  if (list.status !== 'ready') {
    return (
      <div className="flex flex-col gap-4">
        {back}
        {list.status === 'loading' ? (
          <p className="text-neutral-400">Loading…</p>
        ) : (
          <>
            <ErrorNote>{list.message}</ErrorNote>
            <button type="button" onClick={() => void work.tracks.load()} className={`${quietButton} self-start`}>
              Try again
            </button>
          </>
        )}
      </div>
    )
  }

  const index = list.tracks.findIndex((track) => track.songId === songId)
  if (index < 0) {
    return (
      <div className="flex flex-col gap-4">
        {back}
        <h2 className="text-lg font-semibold">No such track</h2>
        <p className="text-neutral-400">It may have been removed from this release.</p>
      </div>
    )
  }
  return children({ track: list.tracks[index], number: index + 1, count: list.tracks.length })
}

export function BackLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link to={to} className="self-start text-sm text-neutral-400 underline underline-offset-4">
      ← {children}
    </Link>
  )
}
