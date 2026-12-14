// The listen rules the admin can change: what each one means, in words, and
// which numbers it accepts. The numbers themselves live in the database's
// `settings` row, and the database has the same limits.
//
// This file needs no server, so the checks can run it.

export type NumberRule = 'play_seconds' | 'full_listen_percent' | 'daily_full_listen_cap' | 'day_one_hours' | 'reactions_per_song'

export interface RuleInfo {
  key: NumberRule
  title: string
  // What the rule does, for the admin.
  says: string
  // The word after the number.
  unit: (value: number) => string
  min: number
  max: number
  // What the rule is before anybody changes it.
  start: number
  // How far one tap on plus or minus goes.
  step: number
  // The step of the app that starts using this rule, while it is not built yet.
  comesWith?: string
}

const many = (one: string, more: string) => (value: number) => (value === 1 ? one : more)

export const RULES: readonly RuleInfo[] = [
  {
    key: 'play_seconds',
    title: 'A play',
    says: 'A listen counts as a play once this much of the song was really heard. A song shorter than that counts when nearly all of it was heard. Plays are what the stats count.',
    unit: many('second', 'seconds'),
    min: 1,
    max: 600,
    start: 30,
    step: 5,
  },
  {
    key: 'full_listen_percent',
    title: 'A full listen',
    says: 'How much of a song a friend must hear for a full listen. Full listens are what opens extras and unlocks shuffle.',
    unit: () => '% of the song',
    min: 1,
    max: 100,
    start: 80,
    step: 5,
  },
  {
    key: 'daily_full_listen_cap',
    title: 'Full listens a day',
    says: 'How many full listens of one song by one friend are counted in a day. Past that the song still plays; it just adds nothing more that day. A day runs from midnight to midnight in Cairo.',
    unit: many('a day, per song', 'a day, per song'),
    min: 1,
    max: 1000,
    start: 10,
    step: 1,
  },
  {
    key: 'day_one_hours',
    title: 'Day One',
    says: 'How long after a drop a listen still counts as being there on Day One.',
    unit: many('hour after the drop', 'hours after the drop'),
    min: 1,
    max: 720,
    start: 24,
    step: 1,
    comesWith: 'badges',
  },
  {
    key: 'reactions_per_song',
    title: 'Reactions',
    says: 'How many reactions one friend can leave on one song.',
    unit: many('per friend, per song', 'per friend, per song'),
    min: 0,
    max: 1000,
    start: 20,
    step: 1,
    comesWith: 'reactions',
  },
]

// The shuffle lock is the one rule that is a switch.
export const SHUFFLE_LOCK = {
  title: 'Shuffle lock',
  says: 'On an EP or an album, shuffle stays locked until a friend has heard every track in full once, so the first listen is in your order. This is what a release follows unless it says otherwise: each one can go its own way on the Tracks step of its wizard.',
  start: true,
} as const

// The number someone typed, or null when it is not a whole number.
export function typedNumber(text: string): number | null {
  const tidy = text.trim()
  return /^[0-9]{1,6}$/.test(tidy) ? Number(tidy) : null
}

// Why a typed value cannot be saved, or null when it can.
export function ruleProblem(rule: RuleInfo, text: string): string | null {
  const value = typedNumber(text)
  if (value === null || value < rule.min || value > rule.max) return `Type a whole number from ${rule.min} to ${rule.max}.`
  return null
}

// One tap on plus (+1) or minus (-1): to the next round step, inside the limits.
export function stepped(rule: RuleInfo, text: string, direction: 1 | -1): number {
  const value = typedNumber(text) ?? rule.start
  const next = direction === 1 ? Math.floor(value / rule.step) * rule.step + rule.step : Math.ceil(value / rule.step) * rule.step - rule.step
  return Math.min(Math.max(next, rule.min), rule.max)
}

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`

// What a value means for a song of three minutes, in a sentence.
export function ruleExample(rule: RuleInfo, value: number): string | null {
  if (rule.key === 'play_seconds') {
    if (value >= 180) return 'A 3-minute song would count as a play only when nearly all of it was heard.'
    return `A 3-minute song counts as a play ${clock(value)} in.`
  }
  if (rule.key === 'full_listen_percent') {
    // The last instants of a song are never measured: 100% is counted from 98%.
    const needed = (180 * Math.min(value, 98)) / 100
    return `A 3-minute song is a full listen after ${clock(needed)} of it was heard.${value > 98 ? ' The very end of a song is never measured, so this is counted from 98%.' : ''}`
  }
  if (rule.key === 'day_one_hours' && value >= 48) {
    const days = value / 24
    return `That is ${Number.isInteger(days) ? days : days.toFixed(1)} days.`
  }
  if (rule.key === 'reactions_per_song' && value === 0) return 'At 0, nobody can react.'
  return null
}
