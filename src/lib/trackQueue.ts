import { messageOf } from './errors.ts'

// The songs the admin has picked and that are not tracks yet. They are worked
// on one at a time (read, upload, save), because reading a song takes a lot of
// memory and two uploads at once would only slow each other down. A song that
// fails stays in the list with its reason and does not hold up the others.
//
// What "work" means is handed in, so the checks can run this without a
// browser or a server.

export type JobStage = 'waiting' | 'reading' | 'uploading' | 'saving' | 'failed'

export interface Job {
  id: number
  // The name of the file.
  name: string
  stage: JobStage
  // From 0 to 1 while uploading.
  progress: number
  // Why it failed.
  message: string | null
}

// How the work tells the list where it is.
export type JobReport = (stage: 'reading' | 'uploading' | 'saving', progress?: number) => void

export interface TrackQueue<F> {
  jobs(): readonly Job[]
  subscribe(listener: () => void): () => void
  add(files: F[]): void
  // Puts a failed song back in line.
  retry(id: number): void
  // Takes a song off the list. If it is being worked on, that work is stopped.
  dismiss(id: number): void
  // Stops everything and empties the list, for when the screen closes.
  stop(): void
}

interface Entry<F> {
  job: Job
  file: F
  // Set while this song is being worked on.
  stopper: AbortController | null
}

// `work` does everything for one song and is done when the song is a track.
// It should give up when `signal` fires.
export function createTrackQueue<F extends { name: string }>(
  work: (file: F, report: JobReport, signal: AbortSignal) => Promise<void>,
): TrackQueue<F> {
  let entries: Entry<F>[] = []
  let snapshot: readonly Job[] = []
  let nextId = 1
  let running = false
  const listeners = new Set<() => void>()

  const publish = () => {
    snapshot = entries.map((entry) => entry.job)
    for (const listener of [...listeners]) listener()
  }
  const update = (entry: Entry<F>, changes: Partial<Job>) => {
    // Something that was taken off the list in the meantime stays off.
    if (!entries.includes(entry)) return
    entry.job = { ...entry.job, ...changes }
    publish()
  }

  const run = async () => {
    if (running) return
    running = true
    try {
      for (;;) {
        const entry = entries.find((candidate) => candidate.job.stage === 'waiting')
        if (!entry) return
        const stopper = new AbortController()
        entry.stopper = stopper
        try {
          await work(
            entry.file,
            (stage, progress = 0) => update(entry, { stage, progress: Math.min(1, Math.max(0, progress)) }),
            stopper.signal,
          )
          entries = entries.filter((other) => other !== entry)
          publish()
        } catch (error) {
          // A song that was stopped on purpose is already off the list.
          if (!stopper.signal.aborted) update(entry, { stage: 'failed', progress: 0, message: messageOf(error) })
        } finally {
          entry.stopper = null
        }
      }
    } finally {
      running = false
    }
  }

  return {
    jobs: () => snapshot,
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    add(files) {
      if (files.length === 0) return
      for (const file of files) {
        entries.push({ job: { id: nextId, name: file.name, stage: 'waiting', progress: 0, message: null }, file, stopper: null })
        nextId += 1
      }
      publish()
      void run()
    },
    retry(id) {
      const entry = entries.find((candidate) => candidate.job.id === id)
      if (!entry || entry.job.stage !== 'failed') return
      update(entry, { stage: 'waiting', progress: 0, message: null })
      void run()
    },
    dismiss(id) {
      const entry = entries.find((candidate) => candidate.job.id === id)
      if (!entry) return
      entries = entries.filter((other) => other !== entry)
      entry.stopper?.abort()
      publish()
    },
    stop() {
      const stopped = entries
      entries = []
      for (const entry of stopped) entry.stopper?.abort()
      publish()
    },
  }
}
