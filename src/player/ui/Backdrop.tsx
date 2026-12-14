import { useMemo, useState } from 'react'
import LoopClip from '../../components/LoopClip.tsx'
import type { Analysis } from '../../lib/analysis.ts'
import { styleFor, visualizerColors } from '../../lib/visualizer.ts'
import { player, usePlayer } from '../app.ts'
import type { PlayerTrack } from '../player.ts'
import type { LoopVideo } from './useLoopVideo.ts'
import { useReducedMotion } from './useReducedMotion.ts'
import Visualizer from './Visualizer.tsx'

// What is behind everything on the Now Playing screen, one of three:
//   the song's loop video under a dark shade, if it has one,
//   else its visualizer, moving with the music,
//   else the release's colors drifting slowly.
// A device that asks for less motion always gets the last, standing still.

// The video itself. It fades in once it really plays.
function Loop({ src, onFail }: { src: string; onFail: () => void }) {
  const [playing, setPlaying] = useState(false)
  return (
    <LoopClip
      src={src}
      onRefused={onFail}
      onError={onFail}
      onPlaying={() => setPlaying(true)}
      aria-hidden="true"
      tabIndex={-1}
      data-loop-video={playing ? 'playing' : 'loading'}
      className={`pointer-events-none absolute inset-0 h-full w-full object-cover transition-opacity duration-700 motion-reduce:transition-none ${playing ? 'opacity-100' : 'opacity-0'}`}
    />
  )
}

export default function Backdrop({
  track,
  analysis,
  loop,
  dim = false,
  side = false,
}: {
  track: PlayerTrack
  analysis: Analysis | null
  loop: LoopVideo
  // Darker, for when words are read on top of it.
  dim?: boolean
  // On a wide screen the title and buttons stand at the side (Now Playing)
  // and not along the foot (immersive mode): the shade follows them.
  side?: boolean
}) {
  const status = usePlayer((state) => state.status)
  const jumps = usePlayer((state) => state.jumps)
  const calm = useReducedMotion()
  const { theme, palette } = track
  const colors = useMemo(() => visualizerColors(theme, palette), [theme, palette])
  const style = analysis && !calm && !loop.wanted ? styleFor(track.visualizer, analysis) : null

  return (
    <>
      {/* The release's colors, drifting slowly. Under a video or a visualizer they keep still. */}
      <div
        aria-hidden="true"
        className={`${style || loop.wanted ? '' : 'drift'} pointer-events-none absolute -inset-[25%]`}
        style={{
          background:
            'radial-gradient(58% 48% at 30% 22%, var(--page), transparent 72%), radial-gradient(46% 42% at 78% 78%, color-mix(in oklab, var(--accent) 22%, transparent), transparent 70%), radial-gradient(40% 36% at 74% 12%, var(--surface), transparent 70%)',
        }}
      />
      {loop.wanted && loop.src && <Loop key={loop.src} src={loop.src} onFail={loop.fail} />}
      {/* The shade over the video: light where the picture is, dark where the words and buttons are. */}
      {loop.wanted && <div aria-hidden="true" data-loop-shade={dim ? 'dim' : 'light'} className={`loop-shade pointer-events-none absolute inset-0 ${dim ? 'loop-shade-dim' : ''} ${side ? 'loop-shade-side' : ''}`} />}
      {style && analysis && (
        <Visualizer
          key={track.versionId}
          analysis={analysis}
          style={style}
          colors={colors}
          time={() => player.position().time}
          running={status === 'playing'}
          again={jumps}
          className="fade-in absolute inset-0 h-full w-full"
        />
      )}
    </>
  )
}
