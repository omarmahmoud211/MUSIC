import type { CSSProperties } from 'react'
import { reactionLine, reactionPlace } from '../../lib/reactionInfo.ts'
import { useCurrentTrack } from '../app.ts'
import type { ReactionModel as Model } from './useReactions.ts'

// Reactions on the Now Playing screen. Everybody's reactions stand as small
// marks along the top of the waveform; when playback passes one a friend
// left, the emoji floats up from that spot with their name. The row of emoji
// under the time bar leaves one at the current moment of the song.

// The marks and the floating emoji, laid over the waveform.
export function ReactionMarks({ model, tall }: { model: Model; tall: boolean }) {
  const duration = (useCurrentTrack()?.durationMs ?? 0) / 1000
  return (
    <div aria-hidden="true" data-reaction-marks={model.all?.length ?? 0} className={`pointer-events-none absolute inset-x-0 top-0 ${tall ? 'h-12' : 'h-7'}`}>
      {(model.all ?? []).map((one) => (
        <span key={one.id} className="reaction-mark" style={{ left: `${reactionPlace(one.tMs, duration) * 100}%` }}>
          {one.emoji}
        </span>
      ))}
      {model.floating.map((one) => (
        <span key={one.key} data-floating="" className="reaction-float" style={{ left: `${one.place * 100}%` } as CSSProperties} onAnimationEnd={() => model.landed(one.key)}>
          <span className="text-2xl leading-none">{one.emoji}</span>
          {one.name && (
            <span className="max-w-24 truncate rounded-full bg-black/55 px-1.5 py-0.5 text-[0.65rem] leading-3 font-semibold text-white" dir="auto">
              {one.name}
            </span>
          )}
        </span>
      ))}
    </div>
  )
}

// The row of emoji to tap.
export function ReactionRow({ model }: { model: Model }) {
  const { rules } = model
  if (!rules || rules.limit <= 0) return null
  const full = model.left >= rules.limit
  return (
    <div data-reactions={model.left} className="flex flex-col items-center gap-1.5">
      <div role="group" aria-label="React to this moment" className="glass flex max-w-full items-center gap-1 rounded-full px-2 py-1">
        {rules.emoji.map((emoji) => (
          <button key={emoji} type="button" data-react={emoji} aria-label={`React with ${emoji}`} disabled={!model.ready || full} onClick={() => void model.leave(emoji)} className="react reaction-button">
            {emoji}
          </button>
        ))}
      </div>
      <p role={model.problem ? 'alert' : undefined} data-reaction-line="" className="text-center text-xs text-muted">
        {model.problem ?? reactionLine(model.left, rules.limit)}
      </p>
    </div>
  )
}
