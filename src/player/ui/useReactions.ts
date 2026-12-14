import { useCallback, useEffect, useRef, useState } from 'react'
import { useAuth } from '../../auth/AuthContext.ts'
import { messageOf } from '../../lib/errors.ts'
import { leftBy, passed, reactionPlace, type Reaction } from '../../lib/reactionInfo.ts'
import { loadReactionRules, loadReactions, react, type ReactionRules } from '../../lib/reactions.ts'
import { player, usePlayer } from '../app.ts'
import { useFrames } from './useFrames.ts'

// Everything the reactions of the playing song need: the emoji set, the
// reactions themselves, the ones floating right now, and leaving a new one.

interface Floating {
  key: number
  emoji: string
  name: string
  place: number
}

export function useReactions(songId: string | undefined) {
  const { state } = useAuth()
  const me = state.status === 'signed-in' ? state.profile : null
  const [rules, setRules] = useState<ReactionRules | null>(null)
  const [loaded, setLoaded] = useState<{ of: string; all: Reaction[] } | null>(null)
  const [floating, setFloating] = useState<Floating[]>([])
  const [problem, setProblem] = useState<string | null>(null)
  const count = useRef(0)

  useEffect(() => {
    let cancelled = false
    loadReactionRules().then(
      (next) => {
        if (!cancelled) setRules(next)
      },
      () => undefined,
    )
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (!songId) return
    let cancelled = false
    loadReactions(songId).then(
      (all) => {
        if (!cancelled) setLoaded({ of: songId, all })
      },
      // Without them the song still plays.
      () => undefined,
    )
    return () => {
      cancelled = true
    }
  }, [songId])

  const all = loaded && loaded.of === songId ? loaded.all : null
  const float = useCallback((emoji: string, name: string, place: number) => {
    count.current += 1
    const key = count.current
    setFloating((now) => [...now.slice(-11), { key, emoji, name, place }])
  }, [])
  const landed = useCallback((key: number) => setFloating((now) => now.filter((one) => one.key !== key)), [])

  // Other people's reactions float as playback passes them.
  const moving = usePlayer((player) => player.status === 'playing')
  const last = useRef<number | null>(null)
  useFrames(
    () => {
      const { time, duration } = player.position()
      const from = last.current
      last.current = time
      if (from === null || !all || !me) return
      for (const one of passed(all, from, time)) {
        if (one.userId !== me.id) float(one.emoji, one.name, reactionPlace(one.tMs, duration))
      }
    },
    moving,
    [songId],
  )
  useEffect(() => {
    last.current = null
  }, [songId, moving])

  const leave = async (emoji: string) => {
    if (!songId || !me) return
    const { time, duration } = player.position()
    float(emoji, '', reactionPlace(time * 1000, duration))
    setProblem(null)
    try {
      const made = await react(songId, time * 1000, emoji)
      setLoaded((now) => (now && now.of === songId ? { of: songId, all: [...now.all, { id: made.id, userId: me.id, name: me.display_name, tMs: made.tMs, emoji }].sort((one, other) => one.tMs - other.tMs) } : now))
    } catch (error) {
      setProblem(messageOf(error))
    }
  }

  const left = all && me ? leftBy(all, me.id) : 0
  return { rules, all, floating, landed, leave, left, problem, ready: Boolean(all && rules) }
}

export type ReactionModel = ReturnType<typeof useReactions>
