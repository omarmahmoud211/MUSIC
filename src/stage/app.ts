import type { Reveal } from '../extras/unlockStore.ts'
import type { Award, Badge } from '../lib/badgeInfo.ts'
import type { ReleaseView } from '../lib/library.ts'
import type { Stub } from '../lib/stubInfo.ts'
import { createStage } from './stage.ts'

// The one stage of the app: what plays over the screen after a listen.
export type AppItem =
  | { kind: 'credits'; key: string; view: ReleaseView }
  | { kind: 'stub'; key: string; stub: Stub }
  | { kind: 'badge'; key: string; awards: readonly Award[]; badges: Badge[] }
  | { kind: 'unlock'; key: string; reveal: Reveal }

export const stage = createStage<AppItem>()
