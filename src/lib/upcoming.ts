import { explain, NO_SERVER } from './errors.ts'
import { paletteOf } from './releaseInfo.ts'
import { supabase } from './supabase.ts'
import { buildTheme, picksOf, type Theme } from './theme.ts'

// Releases that are on their way. Before a drop, the database gives a friend
// only a teaser: the drop time, the number of tracks, the teaser text and the
// colors of the cover. No title, no track titles, no file path. (The blurred
// cover is a file they may read; its place follows from the release's id.)

export interface Upcoming {
  id: string
  // When it drops.
  releaseAt: string
  tracks: number
  teaser: string | null
  theme: Theme
  coverBlurPath: string
}

// How far the server's clock is ahead of this device's, in milliseconds.
// Countdowns go by the server's clock, so a phone with a wrong clock still
// counts down to the real moment.
let clockLead = 0

// The time by the server's clock.
export function serverNow(): number {
  return Date.now() + clockLead
}

interface Row {
  id: string
  release_at: string
  track_count: number
  teaser_text: string | null
  palette: unknown
  theme: unknown
  server_now: string
}

export const blurredCoverPath = (id: string) => `releases/${id}/cover_blur.jpg`

function toUpcoming(row: Row): Upcoming {
  return {
    id: row.id,
    releaseAt: row.release_at,
    tracks: row.track_count,
    teaser: row.teaser_text,
    theme: buildTheme(paletteOf({ palette: row.palette as never }), picksOf(row.theme)),
    coverBlurPath: blurredCoverPath(row.id),
  }
}

// Every release this person is waiting for, the nearest drop first.
export async function loadUpcoming(): Promise<Upcoming[]> {
  if (!supabase) throw new Error(NO_SERVER)
  const asked = Date.now()
  const { data, error } = await supabase.rpc('upcoming_releases')
  if (error) throw explain(error, 'load what is coming')
  const rows = data as Row[]
  if (rows.length > 0) {
    // The answer was made somewhere between asking and now: take the middle.
    const answered = Date.now()
    clockLead = new Date(rows[0].server_now).getTime() - (asked + answered) / 2
  }
  return rows.map(toUpcoming)
}

// The same shape for a release the admin is looking at before friends can:
// what its countdown page would show.
export function upcomingFrom(release: { id: string; release_at: string | null; teaser_text: string | null; palette: unknown; theme: unknown }, tracks: number): Upcoming {
  return toUpcoming({
    id: release.id,
    // Without a time yet, the preview counts down from a day ahead.
    release_at: release.release_at && new Date(release.release_at).getTime() > serverNow() ? release.release_at : new Date(serverNow() + 86_400_000).toISOString(),
    track_count: tracks,
    teaser_text: release.teaser_text?.trim() || null,
    palette: release.palette,
    theme: release.theme,
    server_now: new Date(serverNow()).toISOString(),
  })
}
