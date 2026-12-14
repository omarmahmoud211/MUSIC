import { isHex, PALETTE_SIZE } from './color.ts'
import type { Database } from './database.types.ts'
import { buildTheme, picksOf, type Theme } from './theme.ts'

// What every screen knows about releases without asking the server: the
// types, their names, and how the colors of a release are read. Kept apart
// from releases.ts (the admin's changes), so that friends do not download the
// admin's code.

export type Release = Database['public']['Tables']['releases']['Row']
export type ReleaseType = Database['public']['Enums']['release_type']
export type ReleaseStatus = Database['public']['Enums']['release_status']

export const RELEASE_TYPES: { value: ReleaseType; label: string; hint: string }[] = [
  { value: 'single', label: 'Single', hint: '1 track' },
  { value: 'ep', label: 'EP', hint: '2 to 6 tracks' },
  { value: 'album', label: 'Album', hint: '7 or more' },
]

export const STATUS_LABELS: Record<ReleaseStatus, string> = { draft: 'Draft', scheduled: 'Scheduled', live: 'Live' }

export function typeLabel(type: ReleaseType): string {
  return RELEASE_TYPES.find((entry) => entry.value === type)?.label ?? type
}

// The five cover colors of a release, or null when it has none (or they were
// saved in a shape this app does not know).
export function paletteOf(release: Pick<Release, 'palette'>): string[] | null {
  const value = release.palette
  return Array.isArray(value) && value.length === PALETTE_SIZE && value.every(isHex) ? (value as string[]) : null
}

// The colors of a release's page: from its cover, with the admin's own picks on top.
export function themeOf(release: Pick<Release, 'palette' | 'theme'>): Theme {
  return buildTheme(paletteOf(release), picksOf(release.theme))
}
