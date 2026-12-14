// The small rules for badges, kept apart from the server so that they can be
// checked by themselves. A badge is a medal on a friend's profile. Three are
// handed out by the database (Day One, First Listener, Front to Back), each
// for one release; the admin makes others and gives them by hand.

export type BadgeKey = 'day_one' | 'first_listener' | 'front_to_back'

export interface Badge {
  id: string
  // Which automatic badge it is, or null for one the admin made.
  key: BadgeKey | null
  name: string
  description: string
  // One emoji.
  icon: string
  custom: boolean
}

// One badge on one person. An automatic badge is earned for a release.
export interface Award {
  badgeId: string
  userId: string
  releaseId: string | null
  awardedAt: string
}

export const BADGE_NAME_MAX = 40
export const BADGE_TEXT_MAX = 200
export const BADGE_ICON_DEFAULT = '🏅'
// The database's limit for an icon, in characters.
const ICON_MAX = 16

// What a name typed by the admin becomes.
export function tidyBadgeName(text: string): string {
  return text.replace(/\s+/g, ' ').trim().slice(0, BADGE_NAME_MAX).trim()
}

export function tidyBadgeText(text: string): string {
  return text.replace(/\s+/g, ' ').trim().slice(0, BADGE_TEXT_MAX).trim()
}

// The icon of a badge is one emoji: the first thing typed, as the eye counts
// it (a flag or a family is one). Nothing typed gives the medal.
export function tidyBadgeIcon(text: string): string {
  const typed = text.trim()
  if (!typed) return BADGE_ICON_DEFAULT
  let first = [...typed][0]
  if (typeof Intl !== 'undefined' && 'Segmenter' in Intl) {
    first = new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(typed)[Symbol.iterator]().next().value?.segment ?? first
  }
  return first.length <= ICON_MAX ? first : BADGE_ICON_DEFAULT
}

// What is wrong with a badge before it is saved, in words, or null.
export function badgeProblem(badge: { name: string }): string | null {
  if (!tidyBadgeName(badge.name)) return 'Give the badge a name.'
  return null
}

// --- On a profile ---------------------------------------------------------------

// One badge as a profile shows it: how often the person has it and for what.
export interface Medal {
  badge: Badge
  count: number
  // When it was last earned or given.
  latest: string
  // The releases it was earned for, the newest first.
  releaseIds: string[]
}

// The medals of a person: one for each badge they have, the latest first.
// An award whose badge is not known (it was just deleted) is left out.
export function medalsOf(awards: readonly Award[], badges: readonly Badge[]): Medal[] {
  const byId = new Map(badges.map((badge) => [badge.id, badge]))
  const medals = new Map<string, Medal>()
  const newestFirst = [...awards].sort((one, other) => Date.parse(other.awardedAt) - Date.parse(one.awardedAt))
  for (const award of newestFirst) {
    const badge = byId.get(award.badgeId)
    if (!badge) continue
    const medal = medals.get(badge.id) ?? { badge, count: 0, latest: award.awardedAt, releaseIds: [] }
    medal.count += 1
    if (award.releaseId && !medal.releaseIds.includes(award.releaseId)) medal.releaseIds.push(award.releaseId)
    medals.set(badge.id, medal)
  }
  return [...medals.values()].sort((one, other) => Date.parse(other.latest) - Date.parse(one.latest) || one.badge.name.localeCompare(other.badge.name))
}

// Up to three names in a few words: "A", "A and B", "A, B and 2 more".
function names(all: readonly string[]): string {
  if (all.length <= 2) return all.join(' and ')
  if (all.length === 3) return `${all[0]}, ${all[1]} and ${all[2]}`
  return `${all[0]}, ${all[1]} and ${all.length - 2} more`
}

// What a medal was earned for, in a few words. `titleOf` gives the title of
// a release the viewer has, or null.
export function medalFor(medal: Pick<Medal, 'releaseIds'>, titleOf: (releaseId: string) => string | null): string {
  const titles = medal.releaseIds.map(titleOf).filter((title): title is string => title !== null)
  return titles.length === 0 ? '' : `For ${names(titles.map((title) => `“${title}”`))}`
}

// --- The badge pop --------------------------------------------------------------

// What tells one award from another on this device.
export const awardKey = (award: Pick<Award, 'badgeId' | 'releaseId'>): string => `${award.badgeId}:${award.releaseId ?? ''}`

// A badge is announced for this long. An older one a device has never shown
// (a new phone, a long holiday) is simply on the profile.
export const FRESH_DAYS = 3

// The awards to announce: recent, and not shown on this device yet.
export function newAwards(awards: readonly Award[], seen: ReadonlySet<string>, now: number): Award[] {
  const since = now - FRESH_DAYS * 24 * 60 * 60 * 1000
  return awards.filter((award) => !seen.has(awardKey(award)) && Date.parse(award.awardedAt) >= since).sort((one, other) => Date.parse(one.awardedAt) - Date.parse(other.awardedAt))
}

// The heading of the pop: "New badge", "3 new badges".
export function popTitle(count: number): string {
  return count === 1 ? 'New badge' : `${count} new badges`
}
