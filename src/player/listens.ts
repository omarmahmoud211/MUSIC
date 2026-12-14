// Counting listens: how much of each song was really heard.
//
// A listen session is one pass through a song. It ends when the song ends,
// when the listener moves on to another song, or when the app goes away. A
// replay is a new session. The player tells this file what happens (a pass
// begins, the song's clock moves, a jump, a pause, the end), and this file
// keeps the count and sends it to the server: the moment the song starts,
// every 15 seconds while it plays, and at every pause, end and trip to the
// background.
//
// Heard time is real playback time: the steps of the song's clock, counted
// only while the song is playing, the volume is above zero and the step is
// shorter than a second and a half. A jump in the song adds nothing.
//
// Every report carries the whole state of its session, so one that gets lost
// is made up for by the next. The server checks each report against its own
// clock and decides what counts (see the report_listen function).
//
// This file needs no browser: the clock and the sending are handed in, so the
// checks can run it with stand-ins.

// How a session ended. null while the song is still going.
export type ListenEnd = 'finished' | 'skipped' | 'closed'

// What the tracker needs to know of a song.
export interface ListenTrack {
  songId: string
  versionId: string
  releaseId: string
  durationMs: number
}

export interface ListenReport {
  sessionId: string
  songId: string
  versionId: string
  releaseId: string
  heardMs: number
  // One number per 1% of the song: how many times that part was heard.
  buckets: number[]
  // Where in the song the session stands.
  exitMs: number
  end: ListenEnd | null
}

// What the server made of a report, or why there is no answer:
//   retry    the server could not be reached; the report is worth sending again
//   refused  the server said no; sending it again would change nothing
export type ListenAnswer = { play: boolean; full: boolean } | 'retry' | 'refused'

export interface ListenParts {
  // The time of day in milliseconds.
  now(): number
  // A new id for a session.
  newId(): string
  // The app's own volume, from 0 to 1.
  volume(): number
  // Sends a report. `leaving` says the page may be closed right after, so
  // the request has to outlive it.
  send(report: ListenReport, leaving: boolean): Promise<ListenAnswer>
  // Called when the server first counts a session as a full listen.
  onFull?(track: ListenTrack): void
}

// What the player calls.
export interface Listens {
  // A new pass through a song begins.
  begin(track: ListenTrack): void
  // The song's clock moved: where it is now, and whether sound is coming out.
  time(seconds: number, playing: boolean): void
  // The place in the song jumped (a seek, a restart).
  jumped(): void
  paused(): void
  // The song played to its end.
  finished(): void
  // The app went to the background, and may be closed there.
  hidden(): void
  // The app is in front again.
  shown(): void
  // Tries again to send what could not be sent.
  flush(): void
  // The listener logged out.
  stop(): void
}

export const REPORT_EVERY_MS = 15_000
// A step of the song's clock longer than this is not playback: it is a jump,
// or the app was asleep.
export const MAX_STEP_MS = 1_500
// The server refuses heard time above 105% of the song. Counting stops a
// little before that.
export const HEARD_LIMIT = 1.04
// How often a report that could not be sent is tried again.
export const SEND_TRIES = 5
// How long to wait before trying again.
export const RETRY_AFTER_MS = 5_000
const PARTS = 100

interface Session {
  id: string
  track: ListenTrack
  heardMs: number
  // Milliseconds heard inside each 1% of the song.
  partMs: number[]
  // Where the song's clock stood at its last step, in seconds. null right
  // after a jump: the next step counts nothing.
  lastTime: number | null
  lastAt: number
  exitMs: number
  // True once the song has sounded: from then on the server knows the session.
  open: boolean
  // When the last report was made, and what it said, to send nothing twice.
  reportedAt: number
  reported: string
  full: boolean
}

export function createListens(parts: ListenParts): Listens {
  let session: Session | null = null
  // True while the app is in the background.
  let away = false
  // Reports waiting to be sent, oldest first. At most one per session.
  const waiting: { report: ListenReport; tries: number }[] = []
  let sending = false
  let triedAt = 0
  // Sessions the server has counted as a full listen, to say so only once.
  const sessions = new Map<string, Session>()

  const reportOf = (s: Session, end: ListenEnd | null): ListenReport => {
    const length = s.track.durationMs / PARTS
    return {
      sessionId: s.id,
      songId: s.track.songId,
      versionId: s.track.versionId,
      releaseId: s.track.releaseId,
      heardMs: Math.floor(s.heardMs),
      buckets: s.partMs.map((ms) => Math.min(Math.round(ms / length), 105)),
      exitMs: Math.round(Math.min(Math.max(s.exitMs, 0), s.track.durationMs)),
      end,
    }
  }

  const answered = (report: ListenReport, answer: ListenAnswer) => {
    if (typeof answer === 'string' || !answer.full) return
    const s = sessions.get(report.sessionId)
    if (!s || s.full) return
    s.full = true
    parts.onFull?.(s.track)
  }

  // Sends what is waiting, one report at a time.
  const pump = () => {
    if (sending) return
    const next = waiting.shift()
    if (!next) return
    sending = true
    triedAt = parts.now()
    parts
      .send(next.report, false)
      .catch((): ListenAnswer => 'retry')
      .then((answer) => {
        sending = false
        if (answer === 'retry') {
          // Back in line, unless a newer report of the same session came in meanwhile.
          const newer = waiting.some((entry) => entry.report.sessionId === next.report.sessionId)
          if (!newer && next.tries + 1 < SEND_TRIES) waiting.unshift({ report: next.report, tries: next.tries + 1 })
          // The next step of the song, or flush(), tries again.
          return
        }
        answered(next.report, answer)
        pump()
      })
  }

  const queue = (report: ListenReport) => {
    const at = waiting.findIndex((entry) => entry.report.sessionId === report.sessionId)
    if (at >= 0) waiting[at] = { report, tries: 0 }
    else waiting.push({ report, tries: 0 })
    pump()
  }

  // Reports the session as it stands, unless that was reported already.
  const report = (s: Session, end: ListenEnd | null, leaving: boolean = false) => {
    if (!s.open) return
    const made = reportOf(s, end)
    const said = `${made.heardMs}/${made.exitMs}/${made.end ?? ''}`
    if (said === s.reported) return
    s.reported = said
    s.reportedAt = parts.now()
    if (!leaving) {
      queue(made)
      return
    }
    // The page may be gone in a moment: straight out, past the line.
    const at = waiting.findIndex((entry) => entry.report.sessionId === made.sessionId)
    if (at >= 0) waiting.splice(at, 1)
    parts
      .send(made, true)
      .catch((): ListenAnswer => 'retry')
      .then((answer) => answered(made, answer))
  }

  // What a report says about the end while the song is still going: nothing,
  // or, in the background, "closed": should the app be shut there, that is
  // how the session ended.
  const openEnd = (): ListenEnd | null => (away ? 'closed' : null)

  // Ends the session for good.
  const close = (end: ListenEnd, leaving: boolean = false) => {
    const s = session
    if (!s) return
    session = null
    report(s, end, leaving)
    // Kept only as long as an answer about it may still arrive.
    if (sessions.size > 20) sessions.delete(sessions.keys().next().value as string)
  }

  // Adds a stretch of playback that began at `fromMs` in the song.
  const add = (s: Session, fromMs: number, stepMs: number) => {
    const room = s.track.durationMs * HEARD_LIMIT - s.heardMs
    let left = Math.min(stepMs, room)
    if (left <= 0) return
    s.heardMs += left
    const length = s.track.durationMs / PARTS
    let place = Math.max(fromMs, 0)
    // From the part the stretch begins in, one part after the other. Each
    // round either uses up what is left or moves on to the next part, so
    // this ends whatever the rounding of the numbers does.
    for (let part = Math.min(Math.floor(place / length), PARTS - 1); left > 0; part++) {
      const share = part >= PARTS - 1 ? left : Math.min(left, Math.max((part + 1) * length - place, 0))
      s.partMs[Math.min(part, PARTS - 1)] += share
      place += share
      left -= share
    }
  }

  return {
    begin(track) {
      // Still on another pass: the listener moved on.
      close('skipped')
      if (!(track.durationMs > 0)) return
      const s: Session = {
        id: parts.newId(),
        track: { songId: track.songId, versionId: track.versionId, releaseId: track.releaseId, durationMs: track.durationMs },
        heardMs: 0,
        partMs: new Array<number>(PARTS).fill(0),
        lastTime: null,
        lastAt: 0,
        exitMs: 0,
        open: false,
        reportedAt: 0,
        reported: '',
        full: false,
      }
      session = s
      sessions.set(s.id, s)
    },

    time(seconds, playing) {
      const s = session
      if (!s || !Number.isFinite(seconds)) return
      const at = parts.now()
      if (playing && s.lastTime !== null && parts.volume() > 0) {
        const step = (seconds - s.lastTime) * 1000
        if (step > 0 && step < MAX_STEP_MS && at - s.lastAt < MAX_STEP_MS) add(s, s.lastTime * 1000, step)
      }
      s.lastTime = seconds
      s.lastAt = at
      s.exitMs = seconds * 1000

      if (playing && !s.open) {
        // The song sounds: the server learns of the session now, so that its
        // clock and this one start together.
        s.open = true
        report(s, openEnd())
      } else if (s.open && at - s.reportedAt >= REPORT_EVERY_MS) {
        report(s, openEnd())
      } else if (waiting.length > 0 && at - triedAt >= RETRY_AFTER_MS) {
        pump()
      }
    },

    jumped() {
      if (session) session.lastTime = null
    },

    paused() {
      if (session) report(session, openEnd())
    },

    finished() {
      if (session) session.exitMs = session.track.durationMs
      close('finished')
    },

    hidden() {
      away = true
      if (session) report(session, 'closed', true)
    },

    shown() {
      away = false
      pump()
    },

    flush() {
      pump()
    },

    stop() {
      close('closed', true)
      waiting.length = 0
    },
  }
}
