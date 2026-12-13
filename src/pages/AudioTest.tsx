import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { supabase } from '../lib/supabase.ts'

// Step 0.3 test page. It follows the audio rules from the spec:
// - one <audio> element plays everything
// - playback never goes through the Web Audio API
// - src is set right before play() for each new track
// - Media Session drives the lock-screen controls
// The on-page log is saved on the device, so it survives a reload or the app
// being closed and reopened.

const TRACKS = [
  { title: 'Test track 1', path: 'nettest/audio/track1.mp3' },
  { title: 'Test track 2', path: 'nettest/audio/track2.mp3' },
]
const SIGNED_URL_SECONDS = 6 * 60 * 60
const LOG_KEY = 'music-audio-test-log'
const MAX_LOG_LINES = 300

function readSavedLog(): string[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(LOG_KEY) ?? '[]')
    return Array.isArray(saved) ? saved.filter((line) => typeof line === 'string') : []
  } catch {
    return []
  }
}

function openedAs(): string {
  const nav = navigator as Navigator & { standalone?: boolean }
  const installed = window.matchMedia('(display-mode: standalone)').matches || nav.standalone === true
  return installed ? 'installed app' : 'browser tab'
}

function clock(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00'
  const whole = Math.floor(seconds)
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`
}

export default function AudioTest() {
  const audioRef = useRef<HTMLAudioElement>(null)
  const urlsRef = useRef<string[]>([])
  const indexRef = useRef(0)
  const lastHiddenNoteRef = useRef(0)

  const [log, setLog] = useState<string[]>(readSavedLog)
  const [ready, setReady] = useState<'loading' | 'ready' | 'error'>('loading')
  const [index, setIndex] = useState(0)
  const [started, setStarted] = useState(false)
  const [playing, setPlaying] = useState(false)
  const [time, setTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const [copied, setCopied] = useState(false)

  const addLog = useCallback((message: string) => {
    const stamp = new Date().toLocaleTimeString('en-GB')
    const where = document.hidden ? 'hidden' : 'visible'
    setLog((lines) => {
      const next = [...lines, `${stamp} [${where}] ${message}`].slice(-MAX_LOG_LINES)
      try {
        localStorage.setItem(LOG_KEY, JSON.stringify(next))
      } catch {
        // A full or blocked storage must not stop the test.
      }
      return next
    })
  }, [])

  const updatePosition = useCallback(() => {
    const audio = audioRef.current
    if (!audio || !('mediaSession' in navigator)) return
    if (!Number.isFinite(audio.duration) || audio.duration <= 0) return
    try {
      navigator.mediaSession.setPositionState({
        duration: audio.duration,
        playbackRate: audio.playbackRate || 1,
        position: Math.min(Math.max(audio.currentTime, 0), audio.duration),
      })
    } catch {
      // Some browsers reject position updates; the test goes on without them.
    }
  }, [])

  // Starts a track from its beginning. src is set right before play().
  const playTrack = useCallback(
    (trackIndex: number, reason: string) => {
      const audio = audioRef.current
      const url = urlsRef.current[trackIndex]
      if (!audio || !url) return
      indexRef.current = trackIndex
      setIndex(trackIndex)
      setStarted(true)
      setTime(0)
      audio.src = url
      if ('mediaSession' in navigator) {
        const base = new URL(import.meta.env.BASE_URL, window.location.origin)
        navigator.mediaSession.metadata = new MediaMetadata({
          title: TRACKS[trackIndex].title,
          artist: 'MUSIC audio test',
          album: 'Step 0.3',
          artwork: [
            { src: new URL('icons/icon-192.png', base).href, sizes: '192x192', type: 'image/png' },
            { src: new URL('icons/icon-512.png', base).href, sizes: '512x512', type: 'image/png' },
          ],
        })
      }
      addLog(`${reason}: starting ${TRACKS[trackIndex].title}`)
      audio.play().then(
        () => addLog(`play() accepted for ${TRACKS[trackIndex].title}`),
        (error: unknown) =>
          addLog(`play() REFUSED for ${TRACKS[trackIndex].title}: ${error instanceof Error ? `${error.name} ${error.message}` : String(error)}`),
      )
    },
    [addLog],
  )

  const resume = useCallback(
    (reason: string) => {
      const audio = audioRef.current
      if (!audio) return
      addLog(`${reason}: resume`)
      audio.play().catch((error: unknown) =>
        addLog(`resume REFUSED: ${error instanceof Error ? `${error.name} ${error.message}` : String(error)}`),
      )
    },
    [addLog],
  )

  const pause = useCallback(
    (reason: string) => {
      addLog(`${reason}: pause`)
      audioRef.current?.pause()
    },
    [addLog],
  )

  const next = useCallback(
    (reason: string) => {
      if (indexRef.current < TRACKS.length - 1) playTrack(indexRef.current + 1, reason)
      else addLog(`${reason}: already on the last track`)
    },
    [addLog, playTrack],
  )

  const previous = useCallback(
    (reason: string) => {
      const audio = audioRef.current
      // Like most players: go back a track only near the start, else restart this one.
      if (audio && audio.currentTime > 3) playTrack(indexRef.current, reason)
      else playTrack(Math.max(indexRef.current - 1, 0), reason)
    },
    [playTrack],
  )

  // Get both signed URLs up front, so moving to track 2 needs no new request
  // while the phone is locked.
  useEffect(() => {
    let cancelled = false
    const client = supabase
    const mode = openedAs()
    const timer = setTimeout(() => {
      if (cancelled) return
      addLog(`--- page opened as ${mode} (test page v2) ---`)
      if (!client) {
        addLog('Supabase settings are missing in this build')
        setReady('error')
      }
    }, 0)
    if (client) {
      Promise.all(TRACKS.map((track) => client.storage.from('media').createSignedUrl(track.path, SIGNED_URL_SECONDS)))
        .then((answers) => {
          if (cancelled) return
          const failed = answers.find((answer) => answer.error)
          if (failed?.error) {
            addLog(`Could not get the track links: ${failed.error.message}`)
            setReady('error')
            return
          }
          urlsRef.current = answers.map((answer) => answer.data?.signedUrl ?? '')
          addLog('Track links ready')
          setReady('ready')
        })
        .catch((error: unknown) => {
          if (cancelled) return
          addLog(`Could not get the track links: ${error instanceof Error ? error.message : String(error)}`)
          setReady('error')
        })
    }
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [addLog])

  // Audio element events. Every one is written to the log with the screen state.
  useEffect(() => {
    const audio = audioRef.current
    if (!audio) return
    const name = () => TRACKS[indexRef.current].title

    const onPlaying = () => {
      setPlaying(true)
      if ('mediaSession' in navigator) navigator.mediaSession.playbackState = 'playing'
      updatePosition()
      addLog(`sound is playing: ${name()} at ${clock(audio.currentTime)}`)
    }
    const onPause = () => {
      setPlaying(false)
      if ('mediaSession' in navigator) navigator.mediaSession.playbackState = 'paused'
      updatePosition()
      if (!audio.ended) addLog(`paused: ${name()} at ${clock(audio.currentTime)}`)
    }
    const onEnded = () => {
      addLog(`ended: ${name()}`)
      if (indexRef.current < TRACKS.length - 1) playTrack(indexRef.current + 1, 'auto-advance')
      else addLog('end of the list')
    }
    const onTime = () => {
      setTime(audio.currentTime)
      // Proof of background playback: one note every 10 seconds while hidden.
      if (document.hidden && Date.now() - lastHiddenNoteRef.current > 10_000) {
        lastHiddenNoteRef.current = Date.now()
        addLog(`still playing while hidden: ${name()} at ${clock(audio.currentTime)}`)
      }
    }
    // What the phone believes about the track length, and how far it may seek.
    const facts = () => {
      const seekableEnd = audio.seekable.length ? audio.seekable.end(audio.seekable.length - 1) : 0
      const bufferedEnd = audio.buffered.length ? audio.buffered.end(audio.buffered.length - 1) : 0
      return `length ${clock(audio.duration)} (${audio.duration}), can seek to ${clock(seekableEnd)}, loaded to ${clock(bufferedEnd)}`
    }
    const onMeta = () => {
      setDuration(audio.duration)
      updatePosition()
      addLog(`track info: ${facts()}`)
    }
    const onDuration = () => {
      setDuration(audio.duration)
      addLog(`length changed: ${facts()}`)
    }
    const onSeeking = () => addLog(`seeking to ${clock(audio.currentTime)} (${audio.currentTime.toFixed(1)})`)
    const onSeeked = () => {
      updatePosition()
      addLog(`seek landed at ${clock(audio.currentTime)} (${audio.currentTime.toFixed(1)}); ${facts()}`)
    }
    const onError = () => addLog(`AUDIO ERROR code ${audio.error?.code ?? '?'} ${audio.error?.message ?? ''}`)
    const onStalled = () => addLog('network stalled while loading audio')
    const onWaiting = () => addLog('waiting for more audio data')

    audio.addEventListener('playing', onPlaying)
    audio.addEventListener('pause', onPause)
    audio.addEventListener('ended', onEnded)
    audio.addEventListener('timeupdate', onTime)
    audio.addEventListener('loadedmetadata', onMeta)
    audio.addEventListener('durationchange', onDuration)
    audio.addEventListener('seeking', onSeeking)
    audio.addEventListener('seeked', onSeeked)
    audio.addEventListener('error', onError)
    audio.addEventListener('stalled', onStalled)
    audio.addEventListener('waiting', onWaiting)
    return () => {
      audio.removeEventListener('playing', onPlaying)
      audio.removeEventListener('pause', onPause)
      audio.removeEventListener('ended', onEnded)
      audio.removeEventListener('timeupdate', onTime)
      audio.removeEventListener('loadedmetadata', onMeta)
      audio.removeEventListener('durationchange', onDuration)
      audio.removeEventListener('seeking', onSeeking)
      audio.removeEventListener('seeked', onSeeked)
      audio.removeEventListener('error', onError)
      audio.removeEventListener('stalled', onStalled)
      audio.removeEventListener('waiting', onWaiting)
      audio.pause()
    }
  }, [addLog, playTrack, updatePosition])

  // Lock-screen controls. Only track buttons and the seek bar are registered:
  // adding the 10-second skip handlers would replace next/previous on iPhone.
  useEffect(() => {
    if (!('mediaSession' in navigator)) {
      const timer = setTimeout(() => addLog('This browser has no Media Session (no lock-screen controls)'), 0)
      return () => clearTimeout(timer)
    }
    const session = navigator.mediaSession
    const handlers: [MediaSessionAction, MediaSessionActionHandler][] = [
      ['play', () => resume('lock screen')],
      ['pause', () => pause('lock screen')],
      ['nexttrack', () => next('lock screen next')],
      ['previoustrack', () => previous('lock screen previous')],
      [
        'seekto',
        (details) => {
          const audio = audioRef.current
          if (!audio || details.seekTime == null) return
          audio.currentTime = details.seekTime
          addLog(`lock screen: seek to ${clock(details.seekTime)}`)
        },
      ],
    ]
    for (const [action, handler] of handlers) {
      try {
        session.setActionHandler(action, handler)
      } catch {
        addLog(`lock-screen button "${action}" is not supported here`)
      }
    }
    return () => {
      for (const [action] of handlers) {
        try {
          session.setActionHandler(action, null)
        } catch {
          // Nothing to clean up for an unsupported button.
        }
      }
    }
  }, [addLog, next, pause, previous, resume])

  // Screen lock, app switch, and reopen all show up here.
  useEffect(() => {
    const onVisibility = () => addLog(document.hidden ? 'screen hidden or locked' : 'screen visible again')
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) addLog('page restored from memory')
    }
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('pageshow', onPageShow)
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('pageshow', onPageShow)
    }
  }, [addLog])

  const report = [`Device: ${navigator.userAgent}`, `Opened as: ${openedAs()}`, '', ...log].join('\n')

  const copyReport = async () => {
    try {
      await navigator.clipboard.writeText(report)
      setCopied(true)
      setTimeout(() => setCopied(false), 2500)
    } catch {
      addLog('Copy failed. Take screenshots of the log instead.')
    }
  }

  const clearLog = () => {
    try {
      localStorage.removeItem(LOG_KEY)
    } catch {
      // Nothing to do.
    }
    setLog([])
  }

  const jumpNearEnd = () => {
    const audio = audioRef.current
    if (!audio || !Number.isFinite(audio.duration)) return
    const target = Math.max(audio.duration - 15, 0)
    addLog(`jump button: asking for ${clock(target)} (${target.toFixed(1)}) of ${clock(audio.duration)}`)
    audio.currentTime = target
  }

  const mainButton = () => {
    if (!started) playTrack(0, 'play button')
    else if (playing) pause('pause button')
    else resume('play button')
  }

  const buttonClass = 'rounded-full bg-neutral-800 px-4 py-3 font-medium disabled:opacity-40'

  return (
    <main className="mx-auto flex min-h-full max-w-md flex-col gap-4 p-5">
      <audio ref={audioRef} preload="auto" />

      <div className="flex items-baseline justify-between">
        <h1 className="text-2xl font-bold">Audio test</h1>
        <span className="text-sm text-neutral-400">v2 · Opened as: {openedAs()}</span>
      </div>

      {ready === 'loading' && <p className="text-neutral-300">Getting the test tracks…</p>}
      {ready === 'error' && (
        <p className="rounded-xl bg-red-500/15 px-4 py-3 text-red-200">
          The test tracks could not be loaded. Send a screenshot of this page to Omar.
        </p>
      )}

      <section className="rounded-2xl bg-neutral-900 p-4">
        <p className="text-sm text-neutral-400">{started ? (playing ? 'Now playing' : 'Paused') : 'Ready'}</p>
        <p className="text-xl font-semibold">{TRACKS[index].title}</p>
        <input
          type="range"
          min={0}
          max={duration || 0}
          step={1}
          value={Math.min(time, duration || 0)}
          disabled={!started || !duration}
          aria-label="Position in the track"
          onChange={(event) => {
            const audio = audioRef.current
            if (audio) audio.currentTime = Number(event.target.value)
          }}
          className="mt-3 w-full"
        />
        <p className="flex justify-between text-sm text-neutral-400">
          <span>{clock(time)}</span>
          <span>{clock(duration)}</span>
        </p>
        <div className="mt-3 grid grid-cols-3 gap-2">
          <button type="button" className={buttonClass} disabled={!started} onClick={() => previous('previous button')}>
            Previous
          </button>
          <button
            type="button"
            className="rounded-full bg-emerald-500 px-4 py-3 font-bold text-black disabled:opacity-40"
            disabled={ready !== 'ready'}
            onClick={mainButton}
          >
            {playing ? 'Pause' : 'Play'}
          </button>
          <button type="button" className={buttonClass} disabled={!started} onClick={() => next('next button')}>
            Next
          </button>
        </div>
        <button type="button" className={`${buttonClass} mt-2 w-full`} disabled={!started || !duration} onClick={jumpNearEnd}>
          Jump to the last 15 seconds
        </button>
      </section>

      <section className="rounded-2xl bg-neutral-900 p-4 text-sm text-neutral-300">
        <p className="font-semibold text-neutral-100">How to test</p>
        <ol className="mt-1 list-decimal space-y-1 pl-5">
          <li>Press Play and check you hear music.</li>
          <li>Lock the phone. Try pause, play and next on the lock screen.</li>
          <li>Unlock, go back to Test track 1, and press "Jump to the last 15 seconds".</li>
          <li>Lock the phone again and wait. Test track 2 should start by itself.</li>
          <li>Unlock and press "Copy report", then paste it to Omar.</li>
        </ol>
      </section>

      <section className="flex flex-col gap-2">
        <div className="flex gap-2">
          <button type="button" className="flex-1 rounded-full bg-neutral-100 px-4 py-3 font-medium text-black" onClick={copyReport}>
            {copied ? 'Copied' : 'Copy report'}
          </button>
          <button type="button" className={buttonClass} onClick={clearLog}>
            Clear log
          </button>
        </div>
        <pre className="max-h-72 overflow-auto rounded-xl bg-black p-3 text-xs break-words whitespace-pre-wrap text-neutral-300">
          {log.length ? log.slice(-60).join('\n') : 'Nothing has happened yet.'}
        </pre>
      </section>

      <Link to="/" className="text-center text-sm text-neutral-400 underline underline-offset-4">
        Back
      </Link>
    </main>
  )
}
