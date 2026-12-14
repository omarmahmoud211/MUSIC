import { prepareSong } from '../../lib/audio.ts'
import { saveRelease, type ReleaseType } from '../../lib/releases.ts'
import { createSaver, type Saver, type SaveState } from '../../lib/saver.ts'
import { titleFromFileName, typeAfterCountChange } from '../../lib/songs.ts'
import { createTracklist, type Tracklist } from '../../lib/tracklist.ts'
import { createTrackQueue, type JobReport, type TrackQueue } from '../../lib/trackQueue.ts'
import {
  discardSong,
  loadSong,
  loadTracks,
  registerTrack,
  removeTrack,
  reorderTracks,
  saveSong,
  uploadSong,
  type SongChanges,
  type SongPlace,
  type Track,
} from '../../lib/tracks.ts'
import { UploadStopped } from '../../lib/upload.ts'

// Everything that goes on around the tracks of one release while its wizard
// is open: the tracklist, the songs being added, and the titles being typed.
// It belongs to the wizard, not to one step, so an upload carries on while
// the admin looks at another step.

const IDLE: SaveState = { status: 'idle' }

export interface ReleaseWork {
  tracks: Tracklist
  uploads: TrackQueue<File>
  // Adds songs to a release that is already out, as deluxe tracks that come
  // out at that moment (null: right away).
  addDeluxe(files: File[], at: string | null): void
  // Notes a new title or new featured artists for a song: shown at once,
  // saved a moment later.
  changeSong(songId: string, changes: SongChanges): void
  // Sends what is still waiting for one song.
  flushSong(songId: string): Promise<void>
  // Sends what is still waiting for every song.
  flush(): Promise<void>
  // Whether what was typed for a song has reached the server.
  songSaving(songId: string): SaveState
  subscribeSaving(listener: () => void): () => void
  // Takes a track off the release. Fails with the server's reason.
  removeTrack(songId: string): Promise<void>
  // Saves a new type for the release. It shows at once, and goes back to the
  // old one if the save fails.
  setType(type: ReleaseType): Promise<void>
  // Tells this work the type of the release, when another step changed it.
  noteType(type: ReleaseType): void
}

// `type` is the type of the release right now, and `showType` puts a type on
// the screen.
export function createReleaseWork(releaseId: string, type: ReleaseType, showType: (type: ReleaseType) => void): ReleaseWork {
  const tracks = createTracklist({
    load: () => loadTracks(releaseId),
    reorder: (songIds) => reorderTracks(releaseId, songIds),
    remove: (songId) => removeTrack(releaseId, songId),
  })

  const setType = async (next: ReleaseType) => {
    const before = type
    type = next
    showType(next)
    try {
      const saved = await saveRelease(releaseId, { type: next })
      type = saved.type
      showType(saved.type)
    } catch (error) {
      type = before
      showType(before)
      throw error
    }
  }

  // The type follows the number of tracks (1 = single, 2 to 6 = EP, 7 or
  // more = album) for as long as the admin has not picked another one.
  const countChanged = (before: number, after: number) => {
    const next = typeAfterCountChange(type, before, after)
    // If this fails the Tracks step offers the same change as a button.
    if (next) void setType(next).catch(() => undefined)
  }

  // Songs whose last try ended without an answer from the server: they may or
  // may not be tracks already.
  const unsure = new WeakMap<File, SongPlace>()
  // The files that were picked as deluxe tracks, with their drop time.
  const deluxe = new WeakMap<File, { at: string | null }>()

  const register = async (file: File, place: SongPlace, durationMs: number): Promise<Track> => {
    try {
      return await registerTrack(releaseId, place, titleFromFileName(file.name), durationMs, deluxe.get(file))
    } catch (error) {
      // The answer may have been lost on its way back, so look before
      // deleting the files of what may be a track.
      let track: Track | null
      try {
        track = await loadSong(place.songId)
      } catch {
        unsure.set(file, place)
        throw error
      }
      // A song looked up by itself does not say where it stands on the release.
      const drop = deluxe.get(file)
      if (track) return drop ? { ...track, edition: 'deluxe', availableAt: drop.at ?? new Date().toISOString() } : track
      await discardSong(place)
      throw error
    }
  }

  const addSong = async (file: File, report: JobReport, signal: AbortSignal) => {
    const earlier = unsure.get(file)
    if (earlier) {
      report('saving')
      // Still no answer: this fails again and the song stays unsure.
      const track = await loadSong(earlier.songId)
      unsure.delete(file)
      if (track) {
        const drop = deluxe.get(file)
        await tracks.add(() => Promise.resolve(drop ? { ...track, edition: 'deluxe', availableAt: drop.at ?? new Date().toISOString() } : track))
        return
      }
      await discardSong(earlier)
    }

    report('reading')
    const prepared = await prepareSong(file)
    if (signal.aborted) throw new UploadStopped()
    report('uploading', 0)
    const place = await uploadSong(file, prepared, { onProgress: (done) => report('uploading', done), signal })
    if (signal.aborted) {
      await discardSong(place)
      throw new UploadStopped()
    }
    report('saving')
    const before = tracks.state().tracks.length
    await tracks.add(() => register(file, place, prepared.durationMs))
    const after = tracks.state().tracks.length
    // A release that is out keeps its type, whatever is added to it.
    if (after !== before && !deluxe.has(file)) countChanged(after - 1, after)
  }

  // One saver per song, kept for as long as the wizard is open, so that a
  // title typed just before changing step is still saved, and a save that
  // failed still shows as failed afterwards.
  const savers = new Map<string, Saver<SongChanges>>()
  const saving = new Map<string, SaveState>()
  const listeners = new Set<() => void>()
  const saverOf = (songId: string): Saver<SongChanges> => {
    let saver = savers.get(songId)
    if (!saver) {
      saver = createSaver<SongChanges>(
        (changes) => saveSong(songId, changes),
        (state) => {
          saving.set(songId, state)
          for (const listener of [...listeners]) listener()
        },
      )
      savers.set(songId, saver)
    }
    return saver
  }

  const uploads = createTrackQueue<File>(addSong)

  return {
    tracks,
    uploads,
    addDeluxe(files, at) {
      for (const file of files) deluxe.set(file, { at })
      uploads.add(files)
    },
    changeSong(songId, changes) {
      tracks.patch(songId, changes)
      saverOf(songId).change(changes)
    },
    flushSong: (songId) => savers.get(songId)?.flush() ?? Promise.resolve(),
    flush: () => Promise.all([...savers.values()].map((saver) => saver.flush())).then(() => undefined),
    songSaving: (songId) => saving.get(songId) ?? IDLE,
    subscribeSaving(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    async removeTrack(songId) {
      // Nothing typed for this song may still be on its way when it goes.
      await savers.get(songId)?.flush()
      const before = tracks.state().tracks.length
      await tracks.remove(songId)
      savers.delete(songId)
      saving.delete(songId)
      const after = tracks.state().tracks.length
      if (after !== before) countChanged(after + 1, after)
    },
    setType,
    noteType(next) {
      type = next
    },
  }
}
