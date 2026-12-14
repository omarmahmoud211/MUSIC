import type { RealtimeChannel } from '@supabase/supabase-js'
import { createStore } from 'zustand/vanilla'
import { listeners, type Listening } from '../lib/feedInfo.ts'
import { supabase } from '../lib/supabase.ts'
import { player } from '../player/app.ts'

// Listening now: while a song is playing, this device says so on one private
// Realtime channel, and hears who else is. Only the ids of the release and
// the song travel; every reader looks the titles up with their own rights,
// so nobody learns of a release that is not out for them.

export const listening = createStore<{ now: Listening[] }>(() => ({ now: [] }))

let channel: RealtimeChannel | null = null
let stopWatching: (() => void) | null = null
let said = ''

// Joins as this person, or leaves with null (logged out).
export function setListener(userId: string | null): void {
  if (channel) {
    stopWatching?.()
    stopWatching = null
    void supabase?.removeChannel(channel)
    channel = null
    said = ''
    listening.setState({ now: [] })
  }
  if (!userId || !supabase) return

  const room = supabase.channel('listening', { config: { private: true, presence: { key: userId } } })
  channel = room
  const say = () => {
    if (channel !== room) return
    const state = player.store.getState()
    const track = state.status === 'playing' ? (state.queue[state.order[state.index] ?? -1] ?? null) : null
    const next = track ? `${track.releaseId}:${track.songId}` : ''
    if (next === said) return
    said = next
    void (track ? room.track({ userId, releaseId: track.releaseId, songId: track.songId }) : room.untrack())
  }
  room
    .on('presence', { event: 'sync' }, () => {
      if (channel === room) listening.setState({ now: listeners(room.presenceState(), userId) })
    })
    .subscribe((status) => {
      if (status !== 'SUBSCRIBED') return
      said = ''
      say()
    })
  stopWatching = player.store.subscribe(say)
}
