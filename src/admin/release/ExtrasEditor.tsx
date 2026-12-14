import { useCallback, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { ErrorNote, TextField } from '../../components/form.tsx'
import { useMediaLinks } from '../../components/useMediaLinks.ts'
import { messageOf } from '../../lib/errors.ts'
import { preparePhoto } from '../../lib/extraImage.ts'
import {
  EXTRA_IMAGES_MAX,
  EXTRA_KINDS,
  EXTRA_NOTE_MAX,
  EXTRA_RULES,
  EXTRA_TITLE_MAX,
  extraAudioProblem,
  extraFolder,
  isRule,
  kindLabel,
  kindsFor,
  LISTEN_IDEAS,
  nextPhotoNumber,
  parseThreshold,
  ruleOf,
  ruleProblem,
  ruleSentence,
  type ExtraKind,
  type RuleFields,
} from '../../lib/extraInfo.ts'
import {
  addExtra,
  addPhoto,
  loadExtras,
  loadListeners,
  loadManualUnlocks,
  loadPhotos,
  removeExtra,
  removeExtraFile,
  removePhoto,
  ruleFieldsOf,
  saveExtra,
  saveExtraAudio,
  saveExtraVideo,
  setManualUnlock,
  swapExtras,
  type Extra,
  type ExtraChanges,
  type Listener,
  type ManualUnlocks,
} from '../../lib/extras.ts'
import { loopFacts } from '../../lib/loopVideo.ts'
import { readLoopVideo, soundSeconds } from '../../lib/loopVideoFile.ts'
import { createSaver, type SaveState } from '../../lib/saver.ts'
import { cairoFields, cairoInstant } from '../../lib/schedule.ts'
import { noteAudioKind, soundFacts } from '../../lib/tourInfo.ts'
import { UploadStopped } from '../../lib/upload.ts'
import { VISUALIZER_STYLES } from '../../lib/visualizer.ts'
import { plural } from '../../lib/words.ts'
import { card, Chip, Choice, Confirm, dangerButton, quietButton, SaveNote } from '../parts.tsx'
import { useFlushOnLeave } from '../useFlushOnLeave.ts'
import DropTimeBoxes, { type DropFields } from './DropTimeBoxes.tsx'
import { FileCard } from './TourSettings.tsx'
import { useWizard } from './wizard.ts'

// The extras of a release (on the Extras step) or of a song (on the song's
// page). Each extra is one card: what it is, its content, the rule that opens
// it for a friend, what friends see while it is locked, and the friends it
// was opened for by hand. Everything saves by itself.
//
// A new extra starts locked and secret, so that friends see nothing of it
// until it has been filled in and given its rule.

const boxClass =
  'w-full rounded-xl border border-neutral-700 bg-neutral-900 px-4 py-3 text-base text-neutral-50 placeholder:text-neutral-500 focus:border-emerald-400 focus:outline-none'

const ADD_WORDS: Record<ExtraKind, string> = {
  note: 'Add a note',
  audio: 'Add audio',
  images: 'Add photos',
  video: 'Add a loop video',
  visualizer: 'Add a visualizer style',
  hidden_track: 'Add a hidden track',
}

const TITLE_IDEAS: Record<ExtraKind, string> = {
  note: 'Like “How this song happened”',
  audio: 'Like “First demo” or “Voice memo”',
  images: 'Like “In the studio”',
  video: 'Like “The other loop”',
  visualizer: 'Like “A new look”',
  hidden_track: 'Like “???” or “One more thing”',
}

type Load = { status: 'loading' } | { status: 'ready' } | { status: 'error'; message: string }

interface SongChoice {
  id: string
  title: string
}

export default function ExtrasEditor({ songId, title, hint }: { songId?: string; title: string; hint: string }) {
  const { release, work } = useWizard()
  const heading = useId()
  const tracks = useSyncExternalStore(work.tracks.subscribe, work.tracks.state).tracks
  const songs = useMemo<SongChoice[]>(() => tracks.map((track) => ({ id: track.songId, title: track.title.trim() || 'Untitled song' })), [tracks])
  const home = useMemo(() => ({ releaseId: release.id, songId: songId ?? null }), [release.id, songId])

  const [load, setLoad] = useState<Load>({ status: 'loading' })
  const [extras, setExtras] = useState<Extra[]>([])
  const [listeners, setListeners] = useState<Listener[]>([])
  const [tries, setTries] = useState(0)
  const [adding, setAdding] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    const owner = home.songId ? { songId: home.songId } : { releaseId: home.releaseId }
    Promise.all([loadExtras(owner), loadListeners()]).then(
      ([found, friends]) => {
        if (cancelled) return
        setExtras(found)
        setListeners(friends)
        setLoad({ status: 'ready' })
      },
      (error: unknown) => {
        if (!cancelled) setLoad({ status: 'error', message: messageOf(error) })
      },
    )
    return () => {
      cancelled = true
    }
  }, [home, tries])

  const add = async (kind: ExtraKind) => {
    setAdding(true)
    setProblem(null)
    try {
      const after = extras.reduce((highest, extra) => Math.max(highest, extra.position), 0)
      const made = await addExtra(home.songId ? { songId: home.songId } : { releaseId: home.releaseId }, kind, after)
      setExtras((before) => [...before, made])
    } catch (error) {
      setProblem(messageOf(error))
    } finally {
      setAdding(false)
    }
  }

  const move = async (index: number, by: -1 | 1) => {
    const first = extras[index]
    const second = extras[index + by]
    if (!first || !second) return
    setProblem(null)
    // The one that moves up takes the lower position.
    const [upper, lower] = by === -1 ? [first, second] : [second, first]
    const low = Math.min(first.position, second.position)
    const high = Math.max(first.position, second.position, low + 1)
    setExtras((before) => {
      const next = before.map((extra) => (extra.id === upper.id ? { ...extra, position: low } : extra.id === lower.id ? { ...extra, position: high } : extra))
      return next.sort((a, b) => a.position - b.position)
    })
    try {
      await swapExtras(lower, upper)
    } catch (error) {
      setProblem(messageOf(error))
      setTries((count) => count + 1)
    }
  }

  // Always the same function, so a card's saver lives as long as the card.
  const patch = useCallback((saved: Extra) => setExtras((before) => before.map((extra) => (extra.id === saved.id ? saved : extra))), [])

  return (
    <section aria-labelledby={heading} data-extras={songId ? 'song' : 'release'} className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 id={heading} className="text-lg font-semibold">
          {title}
        </h2>
        <p className="text-sm text-neutral-400">{hint}</p>
      </div>

      {load.status === 'loading' && <p className="text-neutral-400">Loading…</p>}
      {load.status === 'error' && (
        <>
          <ErrorNote>{load.message}</ErrorNote>
          <button type="button" onClick={() => setTries((count) => count + 1)} className={`${quietButton} self-start`}>
            Try again
          </button>
        </>
      )}

      {load.status === 'ready' && (
        <>
          {extras.length > 0 && (
            <ol aria-label={title} className="flex flex-col gap-4">
              {extras.map((extra, index) => (
                <ExtraCard
                  key={extra.id}
                  extra={extra}
                  number={index + 1}
                  count={extras.length}
                  songs={songs}
                  home={home}
                  listeners={listeners}
                  onSaved={patch}
                  onRemoved={() => setExtras((before) => before.filter((one) => one.id !== extra.id))}
                  onMove={(by) => void move(index, by)}
                />
              ))}
            </ol>
          )}

          <div className="flex flex-col gap-3 rounded-2xl border border-dashed border-neutral-700 p-4">
            <div className="flex flex-wrap gap-2">
              {kindsFor(Boolean(songId)).map((kind) => (
                <button key={kind} type="button" onClick={() => void add(kind)} disabled={adding} className={quietButton}>
                  {ADD_WORDS[kind]}
                </button>
              ))}
            </div>
            <p className="text-sm text-neutral-400">
              {extras.length === 0 ? 'No extras yet. ' : ''}A new extra starts locked and secret: friends see nothing of it until you give it a rule.
            </p>
          </div>
          {problem && <ErrorNote>{problem}</ErrorNote>}
        </>
      )}
    </section>
  )
}

// One extra as a card. fixed: the card stands by itself (the rule of a hidden
// track), so it cannot be moved or deleted from here.
export function ExtraCard({
  extra,
  number,
  count,
  songs,
  home,
  listeners,
  onSaved,
  onRemoved,
  onMove,
  fixed = false,
}: {
  extra: Extra
  number: number
  count: number
  songs: SongChoice[]
  home: { releaseId: string; songId: string | null }
  listeners: Listener[]
  onSaved: (saved: Extra) => void
  onRemoved: () => void
  onMove: (by: -1 | 1) => void
  fixed?: boolean
}) {
  const group = useId()
  const [title, setTitle] = useState(extra.title)
  const [body, setBody] = useState(extra.body)
  const [rule, setRule] = useState<RuleFields>(() => ruleFieldsOf(extra))
  const [shown, setShown] = useState(extra.show_when_locked)
  const [countText, setCountText] = useState(extra.rule_threshold === null ? '' : String(extra.rule_threshold))
  const [when, setWhen] = useState<DropFields>(() => (extra.rule_unlock_at ? cairoFields(Date.parse(extra.rule_unlock_at)) : tomorrowEvening()))
  const [saving, setSaving] = useState<SaveState>({ status: 'idle' })
  const [asking, setAsking] = useState(false)
  const [removing, setRemoving] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  // The moment the card was opened, for telling whether a date has passed.
  const [openedAt] = useState(() => Date.now())
  const { id } = extra

  const saver = useMemo(
    () =>
      createSaver<ExtraChanges>(async (changes) => {
        onSaved(await saveExtra(id, changes))
      }, setSaving),
    [id, onSaved],
  )
  useFlushOnLeave(saver)

  const changeRule = (next: RuleFields) => {
    setRule(next)
    saver.change({ rule: next }, true)
  }

  const pickRule = (type: string) => {
    if (!isRule(type)) return
    let next = ruleOf(type, rule, home)
    if (next.type === 'date' && !next.unlockAt) {
      const instant = cairoInstant(when.date, when.time)
      if (instant !== null) next = { ...next, unlockAt: new Date(instant).toISOString() }
    }
    setCountText(next.threshold === null ? '' : String(next.threshold))
    changeRule(next)
  }

  const typeCount = (text: string) => {
    setCountText(text)
    const value = parseThreshold(text)
    // What is not a number yet is not sent: the rule keeps the last good one.
    if (value !== null) changeRule({ ...rule, threshold: value })
  }

  const remove = async () => {
    setRemoving(true)
    setProblem(null)
    try {
      await saver.flush()
      await removeExtra(id)
      onRemoved()
    } catch (error) {
      setProblem(messageOf(error))
      setRemoving(false)
      setAsking(false)
    }
  }

  const missing = ruleProblem(rule)
  const countProblem = (rule.type === 'song_listens' || rule.type === 'group_goal') && parseThreshold(countText) === null
  const knownSong = rule.songId === null || songs.some((song) => song.id === rule.songId)
  const says = EXTRA_RULES.find((entry) => entry.value === rule.type)?.says ?? ''
  const name = title.trim() || `${kindLabel(extra.kind)} ${number}`

  return (
    <li data-extra={id} data-kind={extra.kind} data-rule={rule.type} className="flex flex-col gap-5 rounded-2xl border border-neutral-700 bg-neutral-950/40 p-4">
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Chip tone="green">{kindLabel(extra.kind)}</Chip>
          <SaveNote state={saving} onRetry={() => void saver.flush()} />
        </div>
        <p className="text-sm text-neutral-400">
          {EXTRA_KINDS.find((entry) => entry.value === extra.kind)?.says ?? 'The rule that opens this track. Until it passes for a friend, the track is not on their tracklist.'}
        </p>
      </div>

      <TextField
        label={extra.kind === 'hidden_track' ? 'What the locked row is called' : 'Title'}
        name="extra-title"
        placeholder={TITLE_IDEAS[extra.kind]}
        value={title}
        maxLength={EXTRA_TITLE_MAX}
        autoComplete="off"
        enterKeyHint="done"
        dir="auto"
        onChange={(event) => {
          setTitle(event.target.value)
          saver.change({ title: event.target.value })
        }}
        onBlur={() => {
          setTitle((current) => current.replace(/\s+/g, ' ').trim())
          void saver.flush()
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter') event.currentTarget.blur()
        }}
      />

      {/* --- What it holds --- */}
      {extra.kind === 'note' && (
        <label className="flex flex-col gap-1.5 text-sm font-medium text-neutral-200">
          The note
          <textarea
            name="extra-body"
            dir="auto"
            rows={5}
            maxLength={EXTRA_NOTE_MAX}
            value={body}
            onChange={(event) => {
              setBody(event.target.value)
              saver.change({ body: event.target.value })
            }}
            onBlur={() => void saver.flush()}
            placeholder="What you want to tell them"
            className={`${boxClass} font-normal`}
          />
          <span className="font-normal text-neutral-400">
            {body.length} of {EXTRA_NOTE_MAX} letters.
          </span>
        </label>
      )}

      {extra.kind === 'audio' && (
        <FileCard
          name="extra-audio"
          title="The audio"
          says="An MP3 or M4A file (what a phone voice recorder saves), 20 MB at most."
          accept="audio/mpeg,audio/mp4,audio/x-m4a,.mp3,.m4a"
          path={extra.media_path}
          words={{ choose: 'Choose a file', replace: 'Replace the file', remove: 'Remove the audio', what: 'the audio' }}
          question="Remove the audio from this extra? The file is deleted."
          look={async (file) => {
            const wrong = extraAudioProblem(file, noteAudioKind(file))
            if (wrong) throw new Error(wrong)
            const seconds = await soundSeconds(file)
            if (!Number.isFinite(seconds) || seconds <= 0) throw new Error('This file could not be read as sound. Save it as MP3 or M4A once more and pick it again.')
            return soundFacts(seconds, file.size)
          }}
          save={async (file, _previous, options) => {
            onSaved(await saveExtraAudio(extra, file, noteAudioKind(file) ?? 'mp3', options))
          }}
          remove={async () => {
            onSaved(await removeExtraFile(extra))
          }}
          show={(src) => <audio src={src} controls preload="metadata" className="w-full" />}
        />
      )}

      {extra.kind === 'video' && (
        <FileCard
          name="extra-video"
          title="The loop video"
          says="A short silent clip that plays over and over behind the song. An MP4 file, 10 seconds at most and 8 MB at most."
          accept="video/mp4,.mp4,.m4v"
          path={extra.media_path}
          words={{ choose: 'Choose a video', replace: 'Replace the video', remove: 'Remove the video', what: 'the video' }}
          question="Remove the video from this extra? The file is deleted."
          look={async (file) => {
            const facts = await readLoopVideo(file)
            return loopFacts(facts.seconds, file.size)
          }}
          save={async (file, _previous, options) => {
            onSaved(await saveExtraVideo(extra, file, options))
          }}
          remove={async () => {
            onSaved(await removeExtraFile(extra))
          }}
          show={(src) => <video src={src} controls muted loop playsInline preload="metadata" className="max-h-64 w-full rounded-xl bg-black" />}
        />
      )}

      {extra.kind === 'images' && <Photos extra={extra} onSaved={onSaved} />}

      {extra.kind === 'visualizer' && (
        <fieldset className="flex flex-col gap-3">
          <legend className="mb-3 text-sm font-medium text-neutral-200">The style it gives</legend>
          {VISUALIZER_STYLES.filter((style) => style.value !== 'auto').map((style) => (
            <Choice
              key={style.value}
              name={`${group}-style`}
              value={style.value}
              checked={body === style.value}
              onPick={() => {
                setBody(style.value)
                saver.change({ body: style.value }, true)
              }}
              title={style.label}
              hint={style.says}
            />
          ))}
        </fieldset>
      )}

      {/* --- When it opens --- */}
      <div className="flex flex-col gap-3">
        <label className="flex flex-col gap-1.5 text-sm font-medium text-neutral-200">
          When it opens
          <select name="extra-rule" value={rule.type} onChange={(event) => pickRule(event.target.value)} className={`${boxClass} font-normal`}>
            {EXTRA_RULES.map((entry) => (
              <option key={entry.value} value={entry.value}>
                {entry.label}
              </option>
            ))}
          </select>
        </label>
        <p className="text-sm text-neutral-400">{says}</p>

        {rule.type === 'song_listens' && (
          <label className="flex flex-col gap-1.5 text-sm font-medium text-neutral-200">
            Listens of which song
            <select name="rule-song" value={rule.songId ?? ''} onChange={(event) => changeRule({ ...rule, songId: event.target.value || null })} className={`${boxClass} font-normal`}>
              {rule.songId === null && <option value="">Pick a song</option>}
              {!knownSong && <option value={rule.songId ?? ''}>A song that is not on this release</option>}
              {songs.map((song) => (
                <option key={song.id} value={song.id}>
                  {song.title}
                </option>
              ))}
            </select>
          </label>
        )}

        {rule.type === 'group_goal' && (
          <label className="flex flex-col gap-1.5 text-sm font-medium text-neutral-200">
            Listens of what
            <select
              name="rule-target"
              value={rule.songId ?? (rule.releaseId ? 'release' : '')}
              onChange={(event) => {
                const picked = event.target.value
                changeRule(picked === 'release' ? { ...rule, songId: null, releaseId: home.releaseId } : { ...rule, songId: picked || null, releaseId: null })
              }}
              className={`${boxClass} font-normal`}
            >
              {rule.songId === null && rule.releaseId === null && <option value="">Pick one</option>}
              <option value="release">Every song of this release together</option>
              {!knownSong && <option value={rule.songId ?? ''}>A song that is not on this release</option>}
              {songs.map((song) => (
                <option key={song.id} value={song.id}>
                  {song.title}
                </option>
              ))}
            </select>
          </label>
        )}

        {(rule.type === 'song_listens' || rule.type === 'group_goal') && (
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-end gap-2">
              <label className="flex flex-col gap-1.5 text-sm font-medium text-neutral-200">
                {rule.type === 'song_listens' ? 'How many full listens' : 'How many full listens by all friends together'}
                <input
                  name="rule-threshold"
                  inputMode="numeric"
                  autoComplete="off"
                  value={countText}
                  onChange={(event) => typeCount(event.target.value)}
                  className={`${boxClass} max-w-40 font-normal`}
                />
              </label>
              {rule.type === 'song_listens' &&
                LISTEN_IDEAS.map((idea) => (
                  <button key={idea} type="button" onClick={() => typeCount(String(idea))} aria-pressed={rule.threshold === idea} className={`${quietButton} mb-1.5 aria-pressed:bg-emerald-500/20 aria-pressed:text-emerald-200`}>
                    {idea}
                  </button>
                ))}
            </div>
            {countProblem && <p className="text-sm text-amber-200">A whole number from 1 up.</p>}
          </div>
        )}

        {rule.type === 'date' && (
          <DropTimeBoxes
            name="extra"
            fields={when}
            onChange={(next) => {
              setWhen(next)
              const instant = cairoInstant(next.date, next.time)
              if (instant !== null) changeRule({ ...rule, unlockAt: new Date(instant).toISOString() })
            }}
          />
        )}

        <p data-rule-sentence="" className={`rounded-xl px-4 py-3 text-sm ${missing ? 'bg-amber-500/10 text-amber-200' : 'bg-neutral-800/60 text-neutral-200'}`}>
          {missing ?? ruleSentence(rule, (songId) => songs.find((song) => song.id === songId)?.title ?? null, openedAt)}
        </p>
      </div>

      {/* --- While it is locked --- */}
      {rule.type !== 'always' && (
        <fieldset className="flex flex-col gap-3">
          <legend className="mb-3 text-sm font-medium text-neutral-200">While it is locked</legend>
          <Choice
            name={`${group}-locked`}
            value="shown"
            checked={shown}
            onPick={() => {
              setShown(true)
              saver.change({ showWhenLocked: true }, true)
            }}
            title="Show it locked"
            hint="Friends see its title with a padlock and how far along they are. Never what is inside."
          />
          <Choice
            name={`${group}-locked`}
            value="secret"
            checked={!shown}
            onPick={() => {
              setShown(false)
              saver.change({ showWhenLocked: false }, true)
            }}
            title="Keep it secret"
            hint="Friends see nothing of it until it opens."
          />
        </fieldset>
      )}

      {rule.type !== 'always' && <ByHand extraId={id} listeners={listeners} />}

      {problem && <ErrorNote>{problem}</ErrorNote>}

      {fixed ? null : asking ? (
        <Confirm
          question={
            <>
              Delete <strong dir="auto">{name}</strong> for good? Its files are deleted too.
            </>
          }
          yes="Yes, delete"
          busy={removing}
          onYes={() => void remove()}
          onNo={() => setAsking(false)}
        />
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => onMove(-1)} disabled={number === 1} aria-label={`Move ${name} up`} className={quietButton}>
            ↑
          </button>
          <button type="button" onClick={() => onMove(1)} disabled={number === count} aria-label={`Move ${name} down`} className={quietButton}>
            ↓
          </button>
          <span className="flex-1" />
          <button type="button" onClick={() => setAsking(true)} className={dangerButton}>
            Delete this extra
          </button>
        </div>
      )}
    </li>
  )
}

// Tomorrow at nine in the evening on Cairo's clock: where a new date starts.
function tomorrowEvening(): DropFields {
  return { date: cairoFields(Date.now() + 86_400_000).date, time: '21:00' }
}

// Who an extra was opened for by hand: everyone, or friends one by one.
function ByHand({ extraId, listeners }: { extraId: string; listeners: Listener[] }) {
  const [open, setOpen] = useState(false)
  const [unlocks, setUnlocks] = useState<ManualUnlocks | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const panel = useId()

  useEffect(() => {
    let cancelled = false
    loadManualUnlocks(extraId).then(
      (found) => {
        if (!cancelled) setUnlocks(found)
      },
      (error: unknown) => {
        if (!cancelled) setProblem(messageOf(error))
      },
    )
    return () => {
      cancelled = true
    }
  }, [extraId])

  const set = async (userId: string | null, on: boolean) => {
    if (!unlocks) return
    const before = unlocks
    setProblem(null)
    setUnlocks(userId === null ? { ...before, everyone: on } : { ...before, users: on ? [...before.users, userId] : before.users.filter((one) => one !== userId) })
    try {
      await setManualUnlock(extraId, userId, on)
    } catch (error) {
      setUnlocks(before)
      setProblem(messageOf(error))
    }
  }

  const known = unlocks ? unlocks.users.filter((id) => listeners.some((friend) => friend.id === id)).length : 0
  const summary = !unlocks ? '' : unlocks.everyone ? 'Opened by hand for everyone' : known > 0 ? `Opened by hand for ${plural(known, 'friend', 'friends')}` : 'Not opened by hand for anyone'

  return (
    <div data-by-hand="" className={`flex flex-col gap-3 ${card}`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p data-by-hand-summary="" className="min-w-0 flex-1 text-sm text-neutral-300">
          {summary || 'Loading…'}
        </p>
        <button type="button" aria-expanded={open} aria-controls={panel} onClick={() => setOpen((now) => !now)} disabled={!unlocks} className={quietButton}>
          Open it by hand
        </button>
      </div>
      {open && unlocks && (
        <div id={panel} className="flex flex-col gap-2">
          <p className="text-sm text-neutral-400">Opens it right now for whoever you tick, whatever its rule says. Untick to lock it for them again (unless its rule has passed).</p>
          <label className="flex items-center gap-3 rounded-xl border border-neutral-700 px-4 py-3">
            <input type="checkbox" name="by-hand-everyone" checked={unlocks.everyone} onChange={(event) => void set(null, event.target.checked)} className="h-4 w-4 accent-emerald-400" />
            <span className="font-medium">Everyone</span>
          </label>
          {listeners.map((friend) => (
            <label key={friend.id} className="flex items-center gap-3 rounded-xl border border-neutral-700 px-4 py-3">
              <input
                type="checkbox"
                name="by-hand-friend"
                value={friend.id}
                checked={unlocks.everyone || unlocks.users.includes(friend.id)}
                disabled={unlocks.everyone}
                onChange={(event) => void set(friend.id, event.target.checked)}
                className="h-4 w-4 accent-emerald-400"
              />
              <span className="min-w-0 flex-1 truncate" dir="auto">
                {friend.name}
              </span>
            </label>
          ))}
          {listeners.length === 0 && <p className="text-sm text-neutral-400">No friends have joined yet.</p>}
        </div>
      )}
      {problem && <ErrorNote>{problem}</ErrorNote>}
    </div>
  )
}

// The pictures of a set of photos: what is there, a button to add more, and
// one to take each away. Pictures are made smaller here before they go up.
function Photos({ extra, onSaved }: { extra: Extra; onSaved: (saved: Extra) => void }) {
  const [paths, setPaths] = useState<string[] | null>(null)
  const [job, setJob] = useState<{ done: number; total: number } | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const links = useMediaLinks(paths ?? [])
  const stopper = useRef<AbortController | null>(null)
  const { id } = extra

  useEffect(() => {
    let cancelled = false
    loadPhotos(id).then(
      (found) => {
        if (!cancelled) setPaths(found)
      },
      (error: unknown) => {
        if (!cancelled) {
          setPaths([])
          setProblem(messageOf(error))
        }
      },
    )
    return () => {
      cancelled = true
    }
  }, [id])
  // An upload does not go on behind a page that was left.
  useEffect(() => () => stopper.current?.abort(), [])

  const add = async (picked: File[]) => {
    if (!paths || picked.length === 0) return
    const room = EXTRA_IMAGES_MAX - paths.length
    const files = picked.slice(0, Math.max(room, 0))
    setProblem(picked.length > files.length ? `A set holds ${EXTRA_IMAGES_MAX} photos, so ${files.length === 0 ? 'none' : `only the first ${files.length}`} of these ${files.length === 1 ? 'was' : 'were'} added.` : null)
    if (files.length === 0) return
    const stop = new AbortController()
    stopper.current = stop
    let have = paths
    try {
      for (let index = 0; index < files.length; index++) {
        setJob({ done: index, total: files.length })
        const photo = await preparePhoto(files[index])
        if (stop.signal.aborted) throw new UploadStopped()
        const path = await addPhoto(have.length === 0 ? extra : { ...extra, media_path: extraFolder(id) }, photo, nextPhotoNumber(have), { signal: stop.signal })
        if (have.length === 0) onSaved({ ...extra, media_path: extraFolder(id) })
        have = [...have, path]
        setPaths(have)
      }
    } catch (error) {
      if (!(error instanceof UploadStopped)) setProblem(messageOf(error))
    } finally {
      stopper.current = null
      setJob(null)
    }
  }

  const remove = async (path: string) => {
    setBusy(path)
    setProblem(null)
    try {
      await removePhoto(path)
      setPaths((before) => (before ?? []).filter((one) => one !== path))
    } catch (error) {
      setProblem(messageOf(error))
    } finally {
      setBusy(null)
    }
  }

  const full = (paths?.length ?? 0) >= EXTRA_IMAGES_MAX

  return (
    <div data-photos={paths ? paths.length : ''} className={`flex flex-col gap-4 ${card}`}>
      <div className="flex flex-col gap-1">
        <h3 className="text-sm font-medium text-neutral-200">The photos</h3>
        <p className="text-sm text-neutral-400">
          Up to {EXTRA_IMAGES_MAX} pictures (JPG, PNG or WebP). Each is made smaller here before it is uploaded, so photos straight from a phone are fine.
        </p>
      </div>

      {paths === null && <p className="text-sm text-neutral-400">Loading…</p>}
      {paths && paths.length > 0 && (
        <ul aria-label="Photos of this extra" className="grid grid-cols-3 gap-2 sm:grid-cols-4">
          {paths.map((path, index) => (
            <li key={path} className="flex flex-col gap-1.5">
              <div className="aspect-square overflow-hidden rounded-xl bg-neutral-800">
                {links.get(path) && <img src={links.get(path)} alt={`Photo ${index + 1}`} loading="lazy" className="h-full w-full object-cover" />}
              </div>
              <button type="button" onClick={() => void remove(path)} disabled={busy !== null || job !== null} aria-label={`Remove photo ${index + 1}`} className="rounded-full bg-red-500/15 px-2 py-1 text-xs font-medium text-red-200 disabled:opacity-50">
                {busy === path ? 'Removing…' : 'Remove'}
              </button>
            </li>
          ))}
        </ul>
      )}

      {job && (
        <p role="status" className="text-sm text-neutral-300">
          Adding photo {job.done + 1} of {job.total}…
        </p>
      )}
      {problem && <ErrorNote>{problem}</ErrorNote>}

      <div className="flex flex-wrap gap-2">
        {job ? (
          <button type="button" onClick={() => stopper.current?.abort()} className={quietButton}>
            Stop
          </button>
        ) : (
          <label className={`${quietButton} cursor-pointer has-focus-visible:outline-2 has-focus-visible:outline-emerald-400 ${full || paths === null ? 'pointer-events-none opacity-50' : ''}`}>
            <input
              type="file"
              name="extra-photos"
              accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
              multiple
              disabled={full || paths === null}
              onChange={(event) => {
                const picked = [...(event.target.files ?? [])]
                // Emptied, so that picking the same files again still counts as a change.
                event.target.value = ''
                void add(picked)
              }}
              className="sr-only"
            />
            {paths && paths.length > 0 ? 'Add more photos' : 'Choose photos'}
          </label>
        )}
      </div>
    </div>
  )
}
