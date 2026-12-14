import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router'
import { useAuth } from '../auth/AuthContext.ts'
import ProfileBadges from '../badges/ProfileBadges.tsx'
import Avatar from '../components/Avatar.tsx'
import Dialog from '../components/Dialog.tsx'
import ProfileForm from '../components/ProfileForm.tsx'
import Shell from '../components/Shell.tsx'
import { useMediaLinks } from '../components/useMediaLinks.ts'
import { medalsOf, type Medal } from '../lib/badgeInfo.ts'
import { loadAwards, loadBadges } from '../lib/badges.ts'
import { messageOf } from '../lib/errors.ts'
import { knownRelease } from '../lib/library.ts'
import { loadPeople, loadShelf, type Person } from '../lib/shelf.ts'
import { emptyShelf, shelfCount, type Stub } from '../lib/stubInfo.ts'
import StubCard from '../stubs/StubCard.tsx'

// A profile: who somebody is, the badges they have and the ticket stubs they
// have collected, one for each release they completed. /profile is your own;
// /friend/{username} is a friend's. Friends see each other's badges and
// shelves, but only what belongs to releases that are out for them too (the
// database sees to that).
export default function Profile() {
  const { username } = useParams()
  const { state, reloadProfile } = useAuth()
  const me = state.status === 'signed-in' ? state.profile : null
  const [people, setPeople] = useState<Person[] | null>(null)
  const [shelf, setShelf] = useState<{ of: string; stubs: Stub[]; medals: Medal[] } | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [editing, setEditing] = useState(false)
  // The stub that lies number side up, if any.
  const [turned, setTurned] = useState<string | null>(null)

  const myId = me?.id ?? null
  const asAdmin = me?.role === 'admin'
  const mine = !username || username === me?.username
  const who: Person | null | undefined = !me
    ? null
    : mine
      ? { id: me.id, username: me.username, name: me.display_name, emoji: me.avatar_emoji, color: me.avatar_color, admin: asAdmin }
      : people === null
        ? undefined
        : (people.find((person) => person.username === username) ?? null)
  const whoId = who?.id ?? null

  useEffect(() => {
    if (!myId) return
    let cancelled = false
    loadPeople().then(
      (found) => {
        if (!cancelled) setPeople(found)
      },
      (error: unknown) => {
        if (!cancelled) setProblem(messageOf(error))
      },
    )
    return () => {
      cancelled = true
    }
  }, [myId])

  useEffect(() => {
    if (!whoId) return
    let cancelled = false
    Promise.all([loadShelf(whoId, asAdmin), loadAwards(whoId), loadBadges()]).then(
      ([stubs, awards, badges]) => {
        if (!cancelled) setShelf({ of: whoId, stubs, medals: medalsOf(awards, badges) })
      },
      (error: unknown) => {
        if (!cancelled) setProblem(messageOf(error))
      },
    )
    return () => {
      cancelled = true
    }
  }, [whoId, asAdmin])

  const stubs = shelf && shelf.of === whoId ? shelf.stubs : null
  const medals = shelf && shelf.of === whoId ? shelf.medals : null
  const links = useMediaLinks(stubs?.map((stub) => stub.coverPath) ?? [])
  const others = people?.filter((person) => person.id !== whoId) ?? null

  return (
    <Shell>
      <main className="mx-auto flex max-w-3xl flex-col gap-10 px-5 pt-6 pb-16">
        {!mine && (
          <Link to="/profile" className="react glass self-start rounded-full px-4 py-2 text-sm font-semibold">
            Back to your profile
          </Link>
        )}

        {who === undefined && <p className="text-muted">Loading…</p>}
        {who === null && me && (
          <div className="flex flex-col items-start gap-3">
            <h1 className="text-2xl font-bold">Nobody here by that name</h1>
            <p className="text-muted">There is no @{username} in this group.</p>
          </div>
        )}

        {who && (
          <>
            <header data-profile={who.username} className="fade-in flex flex-col gap-5">
              <div className="flex items-center gap-4">
                <Avatar emoji={who.emoji} color={who.color} size="lg" />
                <div className="min-w-0">
                  <h1 className="text-3xl font-extrabold tracking-tight break-words" dir="auto">
                    {who.name}
                  </h1>
                  <p className="truncate text-muted">
                    @{who.username}
                    {who.admin && ' · the artist'}
                  </p>
                </div>
              </div>
              {mine && (
                <button type="button" onClick={() => setEditing(true)} className="react glass self-start rounded-full px-4 py-2 text-sm font-semibold">
                  Change name and face
                </button>
              )}
            </header>

            {/* The artist earns no badges, so his own empty row says nothing. */}
            {medals && <ProfileBadges medals={medals} mine={mine && !who.admin} titleOf={(releaseId) => knownRelease(releaseId)?.title ?? null} />}

            <section aria-labelledby="shelf-heading" data-shelf={stubs ? stubs.length : 'loading'} className="flex flex-col gap-5">
              <div className="flex items-baseline justify-between gap-4">
                <h2 id="shelf-heading" className="text-lg font-semibold">
                  Ticket stubs
                </h2>
                {stubs && stubs.length > 0 && <p className="text-sm text-muted">{shelfCount(stubs.length)}</p>}
              </div>
              {stubs === null && !problem && <p className="text-muted">Loading…</p>}
              {stubs?.length === 0 && (
                <p data-shelf-empty="" className="glass rounded-2xl px-4 py-4 text-sm text-muted">
                  {emptyShelf({ mine, admin: who.admin, name: who.name })}
                </p>
              )}
              {stubs && stubs.length > 0 && (
                <ul className="grid grid-cols-2 gap-x-4 gap-y-5 sm:grid-cols-3 md:grid-cols-4">
                  {stubs.map((stub) => (
                    <li key={stub.releaseId} className="flex flex-col items-center gap-2">
                      <StubCard
                        stub={stub}
                        name={who.name}
                        cover={stub.coverPath ? links.get(stub.coverPath) : undefined}
                        turned={turned === stub.releaseId}
                        onTurn={() => setTurned((now) => (now === stub.releaseId ? null : stub.releaseId))}
                        className="w-full"
                      />
                      <Link to={`/release/${stub.releaseId}`} className={`text-xs text-muted underline underline-offset-4 ${turned === stub.releaseId ? '' : 'invisible'}`}>
                        Open the release
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </>
        )}

        {problem && (
          <p role="alert" className="text-sm text-red-300">
            {problem}
          </p>
        )}

        {me && others && others.length > 0 && (
          <section aria-labelledby="friends-heading" data-people={others.length} className="flex flex-col gap-3">
            <h2 id="friends-heading" className="text-lg font-semibold">
              {mine ? 'Friends' : 'Everyone else'}
            </h2>
            <ul className="flex flex-col">
              {others.map((person) => (
                <li key={person.id} className="border-b border-ink/10 last:border-b-0">
                  <Link to={person.id === me.id ? '/profile' : `/friend/${person.username}`} data-person={person.username} className="react react-soft flex items-center gap-3 rounded-2xl px-2 py-3 hover:bg-ink/5">
                    <Avatar emoji={person.emoji} color={person.color} size="sm" />
                    <span className="min-w-0">
                      <span className="block truncate font-semibold" dir="auto">
                        {person.name}
                        {person.id === me.id && <span className="font-normal text-muted"> (you)</span>}
                      </span>
                      <span className="block truncate text-sm text-muted">
                        @{person.username}
                        {person.admin && ' · the artist'}
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}

        {editing && me && (
          <Dialog title="Your name and face" onClose={() => setEditing(false)}>
            <ProfileForm
              profile={me}
              action="Save"
              onSaved={() => {
                reloadProfile()
                setEditing(false)
              }}
            />
          </Dialog>
        )}
      </main>
    </Shell>
  )
}
