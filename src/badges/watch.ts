import { loadAwards } from '../lib/badges.ts'
import { badgeSeen } from '../lib/unlockSeen.ts'
import { createBadgeWatch } from './badgeWatch.ts'

// The one badge watcher of the app, wired to the server and to this device.
export const badgeWatch = createBadgeWatch({ load: loadAwards, seen: badgeSeen, now: () => Date.now() })
