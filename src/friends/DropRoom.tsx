import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { useAuth } from '../auth/AuthContext.ts'
import Avatar from '../components/Avatar.tsx'
import { loadReactionRules } from '../lib/reactions.ts'
import { loadPeople, type Person } from '../lib/shelf.ts'
import { supabase } from '../lib/supabase.ts'

// The drop moment: everybody who has a release's page open around its drop
// sees each other's faces, and the emoji they tap float up on every screen.
// It lives on one private Realtime channel per release (see the drop_room
// migration); nothing is saved.

interface Floating {
  key: number
  emoji: string
  // Where across the screen, from 0 to 1.
  place: number
}

const GAP_MS = 250

export default function DropRoom({ releaseId }: { releaseId: string }) {
  const { state } = useAuth()
  const me = state.status === 'signed-in' ? state.profile.id : null
  const [here, setHere] = useState<string[]>([])
  const [people, setPeople] = useState<Map<string, Person>>(new Map())
  const [emoji, setEmoji] = useState<string[]>([])
  const [floating, setFloating] = useState<Floating[]>([])
  const send = useRef<(emoji: string) => void>(() => undefined)
  const count = useRef(0)
  const last = useRef(0)

  useEffect(() => {
    let cancelled = false
    void loadPeople().then((all) => !cancelled && setPeople(new Map(all.map((person) => [person.id, person]))), () => undefined)
    void loadReactionRules().then((rules) => !cancelled && setEmoji(rules.emoji), () => undefined)
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (!supabase || !me) return
    const client = supabase
    const float = (one: string) => {
      count.current += 1
      const key = count.current
      setFloating((now) => [...now.slice(-23), { key, emoji: one, place: 0.1 + Math.random() * 0.8 }])
    }
    const room = client.channel(`drop:${releaseId}`, { config: { private: true, presence: { key: me } } })
    room
      .on('presence', { event: 'sync' }, () => setHere(Object.keys(room.presenceState()).sort()))
      .on('broadcast', { event: 'react' }, ({ payload }) => {
        if (typeof payload?.emoji === 'string' && payload.emoji.length <= 16) float(payload.emoji)
      })
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') void room.track({ userId: me })
      })
    send.current = (one) => {
      const now = Date.now()
      if (now - last.current < GAP_MS) return
      last.current = now
      float(one)
      void room.send({ type: 'broadcast', event: 'react', payload: { emoji: one } })
    }
    return () => {
      send.current = () => undefined
      void client.removeChannel(room)
    }
  }, [releaseId, me])

  const faces = here.flatMap((id) => people.get(id) ?? [])
  // Alone, there is no party to show.
  if (faces.length < 2) return null

  return (
    <section aria-label="Here for the drop" data-drop-room={faces.length} className="glass fade-in mx-auto flex w-full max-w-md flex-col items-center gap-3 rounded-3xl px-4 py-4">
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-[5] overflow-hidden">
        {floating.map((one) => (
          <span key={one.key} className="drop-float" style={{ left: `${one.place * 100}%` } as CSSProperties} onAnimationEnd={() => setFloating((now) => now.filter((other) => other.key !== one.key))}>
            {one.emoji}
          </span>
        ))}
      </div>
      <p className="text-sm font-semibold">Here right now</p>
      <ul className="flex flex-wrap justify-center gap-3">
        {faces.map((person) => (
          <li key={person.id} data-here={person.username} className="flex w-14 flex-col items-center gap-1">
            <Avatar emoji={person.emoji} color={person.color} size="sm" />
            <span className="w-full truncate text-center text-xs text-muted" dir="auto">
              {person.id === me ? 'You' : person.name}
            </span>
          </li>
        ))}
      </ul>
      {emoji.length > 0 && (
        <div role="group" aria-label="Send a reaction to everyone here" className="flex max-w-full items-center gap-1">
          {emoji.map((one) => (
            <button key={one} type="button" aria-label={`Send ${one}`} onClick={() => send.current(one)} className="react reaction-button">
              {one}
            </button>
          ))}
        </div>
      )}
    </section>
  )
}
