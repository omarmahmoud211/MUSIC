import { useStore } from 'zustand'
import { loadReleaseExtras } from '../lib/extraRead.ts'
import type { FriendExtra } from '../lib/extraView.ts'
import { unlockSeen } from '../lib/unlockSeen.ts'
import { createUnlocks } from './unlockStore.ts'

// The app's one keeper of extras: the last list the server gave for each
// release, and what has opened since the listener last looked.
export const unlocks = createUnlocks({ load: (releaseId) => loadReleaseExtras(releaseId), seen: unlockSeen })

// The extras of a release as last heard from the server, or null when
// nothing is known of it yet.
export function useExtras(releaseId: string | null | undefined): readonly FriendExtra[] | null {
  return useStore(unlocks.store, (state) => (releaseId ? (state.lists[releaseId] ?? null) : null))
}
