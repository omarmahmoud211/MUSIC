import type { ListenAnswer, ListenReport } from '../player/listens.ts'
import { supabase, supabaseKey, supabaseUrl } from './supabase.ts'

// Sends listen reports to the server (see src/player/listens.ts for what a
// report is and when one is made).

// The server's "no" to a report: sending the same thing again changes nothing.
//   22023  the report does not add up (heard time ahead of the clock, ...)
//   42501  this song may not be played, or the session is someone else's
const REFUSALS = new Set(['22023', '42501'])

// The login token of the moment, for the one request that cannot wait for
// the login library: the report sent while the page is going away.
let token: string | null = null
supabase?.auth.onAuthStateChange((_event, session) => {
  token = session?.access_token ?? null
})

const answerOf = (rows: unknown): ListenAnswer => {
  const row = (Array.isArray(rows) ? rows[0] : rows) as { counts_as_play?: unknown; counts_as_full?: unknown } | null | undefined
  return { play: row?.counts_as_play === true, full: row?.counts_as_full === true }
}

export async function sendListen(report: ListenReport, leaving: boolean): Promise<ListenAnswer> {
  if (!supabase) return 'refused'
  const body = {
    p_session_id: report.sessionId,
    p_song_id: report.songId,
    p_version_id: report.versionId,
    p_release_id: report.releaseId,
    p_heard_ms: report.heardMs,
    p_buckets: report.buckets,
    p_exit_ms: report.exitMs,
    ...(report.end ? { p_end_reason: report.end } : {}),
  }

  if (leaving) {
    // A request the browser finishes even when the page is closed meanwhile.
    if (!token) return 'refused'
    try {
      const answer = await fetch(`${supabaseUrl}/rest/v1/rpc/report_listen`, {
        method: 'POST',
        keepalive: true,
        headers: { apikey: supabaseKey, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      if (answer.ok) return answerOf(await answer.json())
      return answer.status >= 500 || answer.status === 401 ? 'retry' : 'refused'
    } catch {
      return 'retry'
    }
  }

  const { data, error } = await supabase.rpc('report_listen', body)
  if (!error) return answerOf(data)
  return REFUSALS.has(error.code) ? 'refused' : 'retry'
}
