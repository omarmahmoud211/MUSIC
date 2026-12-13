import { useEffect, useId, useState, type FormEvent } from 'react'
import { ErrorNote } from '../../components/form.tsx'
import {
  addCredit,
  CREDIT_NAME_MAX,
  CREDIT_ROLE_MAX,
  loadCredits,
  removeCredit,
  ROLE_IDEAS,
  saveCredit,
  type Credit,
  type CreditChanges,
  type CreditOwner,
} from '../../lib/credits.ts'
import { messageOf } from '../../lib/errors.ts'
import { createSaver, type SaveState } from '../../lib/saver.ts'
import { card, quietButton, SaveNote } from '../parts.tsx'
import { useFlushOnLeave } from '../useFlushOnLeave.ts'

// The credits of one song, or of a whole release: who did what. Each credit
// is a role and a name. A credit that is there can be corrected in place and
// saves by itself; a new one is added with the two boxes at the bottom.

const box =
  'min-w-0 rounded-xl border border-neutral-700 bg-neutral-900 px-3 py-2.5 text-base text-neutral-50 placeholder:text-neutral-500 focus:border-emerald-400 focus:outline-none'

export function CreditsEditor({ owner, title, hint }: { owner: CreditOwner; title: string; hint: string }) {
  const headingId = useId()
  const ideasId = useId()
  // null while loading.
  const [credits, setCredits] = useState<Credit[] | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [tries, setTries] = useState(0)
  // What is in "releaseId" or "songId", so the list reloads only when the owner really changes.
  const ownerKey = 'releaseId' in owner ? `release ${owner.releaseId}` : `song ${owner.songId}`

  useEffect(() => {
    let cancelled = false
    const [kind, id] = ownerKey.split(' ')
    loadCredits(kind === 'release' ? { releaseId: id } : { songId: id }).then(
      (loaded) => {
        if (cancelled) return
        setCredits(loaded)
        setLoadError(null)
      },
      (error: unknown) => {
        if (!cancelled) setLoadError(messageOf(error))
      },
    )
    return () => {
      cancelled = true
    }
  }, [ownerKey, tries])

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 id={headingId} className="text-lg font-semibold">
          {title}
        </h2>
        <p className="text-sm text-neutral-400">{hint}</p>
      </div>

      {loadError && (
        <>
          <ErrorNote>{loadError}</ErrorNote>
          <button type="button" onClick={() => setTries((count) => count + 1)} className={`${quietButton} self-start`}>
            Try again
          </button>
        </>
      )}
      {!credits && !loadError && <p className="text-neutral-400">Loading…</p>}

      {credits && (
        <div className={`flex flex-col gap-3 ${card}`}>
          {credits.length > 0 && (
            <ul aria-label={title} className="flex flex-col gap-3">
              {credits.map((credit) => (
                <CreditRow
                  key={credit.id}
                  credit={credit}
                  ideasId={ideasId}
                  onRemoved={() => setCredits((current) => current && current.filter((other) => other.id !== credit.id))}
                />
              ))}
            </ul>
          )}
          <NewCredit
            ideasId={ideasId}
            add={async (role, name) => {
              const added = await addCredit(owner, role, name, credits.reduce((last, credit) => Math.max(last, credit.position), 0))
              setCredits((current) => (current ? [...current, added] : [added]))
            }}
          />
          <datalist id={ideasId}>
            {ROLE_IDEAS.map((role) => (
              <option key={role} value={role} />
            ))}
          </datalist>
        </div>
      )}
    </section>
  )
}

function CreditRow({ credit, ideasId, onRemoved }: { credit: Credit; ideasId: string; onRemoved: () => void }) {
  const [role, setRole] = useState(credit.role)
  const [name, setName] = useState(credit.name)
  const [saving, setSaving] = useState<SaveState>({ status: 'idle' })
  const [removing, setRemoving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saver] = useState(() => createSaver<CreditChanges>((changes) => saveCredit(credit.id, changes), setSaving))
  useFlushOnLeave(saver)

  // A credit with an empty box is not saved: the last full one stays.
  const incomplete = !role.trim() || !name.trim()

  const remove = async () => {
    setRemoving(true)
    setError(null)
    try {
      await saver.flush()
      await removeCredit(credit.id)
      onRemoved()
    } catch (problem) {
      setError(messageOf(problem))
      setRemoving(false)
    }
  }

  return (
    <li className="flex flex-col gap-1.5">
      <div className="flex items-center gap-2">
        <input
          name="role"
          aria-label="Role"
          list={ideasId}
          value={role}
          onChange={(event) => {
            setRole(event.target.value)
            if (event.target.value.trim()) saver.change({ role: event.target.value })
          }}
          onBlur={() => void saver.flush()}
          maxLength={CREDIT_ROLE_MAX}
          autoComplete="off"
          dir="auto"
          className={`${box} w-2/5`}
        />
        <input
          name="name"
          aria-label="Name"
          value={name}
          onChange={(event) => {
            setName(event.target.value)
            if (event.target.value.trim()) saver.change({ name: event.target.value })
          }}
          onBlur={() => void saver.flush()}
          maxLength={CREDIT_NAME_MAX}
          autoComplete="off"
          dir="auto"
          className={`${box} flex-1`}
        />
        <button
          type="button"
          onClick={() => void remove()}
          disabled={removing}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-neutral-800 text-neutral-300 disabled:opacity-50"
        >
          <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
            <path d="M6 6l12 12M18 6 6 18" />
          </svg>
          <span className="sr-only">Remove credit</span>
        </button>
      </div>
      {incomplete ? (
        <p className="text-sm text-amber-200">A credit needs both a role and a name. The last full one is kept.</p>
      ) : (
        <SaveNote state={saving} onRetry={() => void saver.flush()} />
      )}
      {error && <ErrorNote>{error}</ErrorNote>}
    </li>
  )
}

function NewCredit({ ideasId, add }: { ideasId: string; add: (role: string, name: string) => Promise<void> }) {
  const [role, setRole] = useState('')
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (busy || !role.trim() || !name.trim()) return
    setBusy(true)
    setError(null)
    try {
      await add(role, name)
      setRole('')
      setName('')
    } catch (problem) {
      setError(messageOf(problem))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={(event) => void submit(event)} className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <input
          name="new-role"
          aria-label="Role of the new credit"
          list={ideasId}
          value={role}
          onChange={(event) => setRole(event.target.value)}
          placeholder="Role"
          maxLength={CREDIT_ROLE_MAX}
          autoComplete="off"
          dir="auto"
          className={`${box} w-2/5`}
        />
        <input
          name="new-name"
          aria-label="Name for the new credit"
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="Name"
          maxLength={CREDIT_NAME_MAX}
          autoComplete="off"
          dir="auto"
          className={`${box} flex-1`}
        />
      </div>
      <button type="submit" disabled={busy || !role.trim() || !name.trim()} className={`${quietButton} self-start`}>
        {busy ? 'Adding…' : 'Add credit'}
      </button>
      {error && <ErrorNote>{error}</ErrorNote>}
    </form>
  )
}
