import { useEffect, useId, useState } from 'react'
import { ErrorNote } from '../components/form.tsx'
import { messageOf } from '../lib/errors.ts'
import { loadRules, saveRules, type RuleChanges, type Settings } from '../lib/rules.ts'
import { ruleExample, ruleProblem, RULES, SHUFFLE_LOCK, stepped, typedNumber, type NumberRule, type RuleInfo } from '../lib/rulesInfo.ts'
import { createSaver, type SaveState } from '../lib/saver.ts'
import { card, Chip, quietButton, SaveNote } from './parts.tsx'
import { useFlushOnLeave } from './useFlushOnLeave.ts'

// The listen rules: what counts as a play and as a full listen, and the other
// numbers the app goes by. Each one saves by itself a moment after it is
// changed. A value that cannot be saved is not sent; the last good one stays.

type Load = { status: 'loading' } | { status: 'failed'; message: string } | { status: 'ready'; settings: Settings }

export default function Rules() {
  const [load, setLoad] = useState<Load>({ status: 'loading' })
  const [tries, setTries] = useState(0)

  useEffect(() => {
    let cancelled = false
    loadRules().then(
      (settings) => {
        if (!cancelled) setLoad({ status: 'ready', settings })
      },
      (error: unknown) => {
        if (!cancelled) setLoad({ status: 'failed', message: messageOf(error) })
      },
    )
    return () => {
      cancelled = true
    }
  }, [tries])

  if (load.status === 'loading') {
    return (
      <div className="flex flex-col gap-6">
        <h1 className="text-2xl font-bold">Rules</h1>
        <p className="text-neutral-400">Loading…</p>
      </div>
    )
  }
  if (load.status === 'failed') {
    return (
      <div className="flex flex-col items-start gap-4">
        <h1 className="text-2xl font-bold">Rules</h1>
        <ErrorNote>{load.message}</ErrorNote>
        <button
          type="button"
          onClick={() => {
            setLoad({ status: 'loading' })
            setTries((count) => count + 1)
          }}
          className={quietButton}
        >
          Try again
        </button>
      </div>
    )
  }
  return <RulesForm settings={load.settings} />
}

const typedFrom = (settings: Settings): Record<NumberRule, string> => ({
  play_seconds: String(settings.play_seconds),
  full_listen_percent: String(settings.full_listen_percent),
  daily_full_listen_cap: String(settings.daily_full_listen_cap),
  day_one_hours: String(settings.day_one_hours),
  reactions_per_song: String(settings.reactions_per_song),
})

function RulesForm({ settings }: { settings: Settings }) {
  // What is in each box, as typed.
  const [typed, setTyped] = useState(() => typedFrom(settings))
  const [lock, setLock] = useState(settings.default_shuffle_lock)
  const [saving, setSaving] = useState<SaveState>({ status: 'idle' })
  const [saver] = useState(() => createSaver<RuleChanges>((changes) => saveRules(changes), setSaving))

  useFlushOnLeave(saver)

  const change = (rule: RuleInfo, text: string, now: boolean = false) => {
    setTyped((current) => ({ ...current, [rule.key]: text }))
    const value = typedNumber(text)
    if (value !== null && !ruleProblem(rule, text)) saver.change({ [rule.key]: value }, now)
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-2xl font-bold">Rules</h1>
        <SaveNote state={saving} onRetry={() => void saver.flush()} />
      </div>
      <p className="text-neutral-400">
        A change counts for listens from now on. What a friend has already earned stays theirs.
      </p>

      <ul className="flex flex-col gap-4">
        {RULES.map((rule) => (
          <li key={rule.key}>
            <NumberRuleCard rule={rule} text={typed[rule.key]} onChange={change} onDone={() => void saver.flush()} />
          </li>
        ))}
        <li>
          <section aria-labelledby="shuffle-lock-heading" className={`flex flex-col gap-3 ${card}`}>
            <div className="flex items-center justify-between gap-3">
              <h2 id="shuffle-lock-heading" className="text-lg font-semibold">
                {SHUFFLE_LOCK.title}
              </h2>
              <Chip tone="grey">Comes with {SHUFFLE_LOCK.comesWith}</Chip>
            </div>
            <p className="text-sm text-neutral-400">{SHUFFLE_LOCK.says}</p>
            <button
              type="button"
              role="switch"
              aria-checked={lock}
              aria-labelledby="shuffle-lock-label"
              onClick={() => {
                setLock(!lock)
                saver.change({ default_shuffle_lock: !lock }, true)
              }}
              className="flex items-center justify-between gap-4 rounded-xl bg-neutral-900 px-4 py-3 text-left"
            >
              <span id="shuffle-lock-label" className="font-medium">
                New EPs and albums start with shuffle locked
              </span>
              <span aria-hidden="true" className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${lock ? 'bg-emerald-500' : 'bg-neutral-700'}`}>
                <span className={`absolute top-1 left-1 h-5 w-5 rounded-full bg-white transition-transform ${lock ? 'translate-x-5' : ''}`} />
              </span>
            </button>
            {lock !== SHUFFLE_LOCK.start && <p className="text-sm text-neutral-500">It starts out locked.</p>}
          </section>
        </li>
      </ul>
    </div>
  )
}

function NumberRuleCard({
  rule,
  text,
  onChange,
  onDone,
}: {
  rule: RuleInfo
  text: string
  onChange: (rule: RuleInfo, text: string, now?: boolean) => void
  onDone: () => void
}) {
  const id = useId()
  const value = typedNumber(text)
  const problem = ruleProblem(rule, text)
  const example = value !== null && !problem ? ruleExample(rule, value) : null
  const stepButton = 'flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-neutral-800 text-2xl leading-none font-medium text-neutral-100 disabled:opacity-40'

  return (
    <section aria-labelledby={`${id}-title`} data-rule={rule.key} className={`flex flex-col gap-3 ${card}`}>
      <div className="flex items-center justify-between gap-3">
        <h2 id={`${id}-title`} className="text-lg font-semibold">
          {rule.title}
        </h2>
        {rule.comesWith && <Chip tone="grey">Comes with {rule.comesWith}</Chip>}
      </div>
      <p id={`${id}-says`} className="text-sm text-neutral-400">
        {rule.says}
      </p>

      <div className="flex items-center gap-3">
        <button type="button" aria-label={`Less: ${rule.title}`} disabled={value !== null && value <= rule.min} onClick={() => onChange(rule, String(stepped(rule, text, -1)), true)} className={stepButton}>
          −
        </button>
        <input
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          name={rule.key}
          value={text}
          maxLength={6}
          autoComplete="off"
          enterKeyHint="done"
          aria-labelledby={`${id}-title`}
          aria-describedby={`${id}-says ${id}-note`}
          aria-invalid={problem !== null}
          onChange={(event) => onChange(rule, event.target.value)}
          onBlur={onDone}
          onKeyDown={(event) => {
            if (event.key === 'Enter') event.currentTarget.blur()
          }}
          className={`h-12 w-24 rounded-xl border bg-neutral-900 text-center text-xl font-semibold text-neutral-50 tabular-nums focus:outline-none ${
            problem ? 'border-red-400' : 'border-neutral-700 focus:border-emerald-400'
          }`}
        />
        <button type="button" aria-label={`More: ${rule.title}`} disabled={value !== null && value >= rule.max} onClick={() => onChange(rule, String(stepped(rule, text, 1)), true)} className={stepButton}>
          +
        </button>
        <span className="min-w-0 text-sm text-neutral-300">{rule.unit(value ?? rule.start)}</span>
      </div>

      <div id={`${id}-note`} className="flex min-h-5 flex-wrap items-center justify-between gap-x-4 gap-y-1 text-sm">
        {problem ? (
          <p role="alert" className="text-red-300">
            {problem} Not saved.
          </p>
        ) : (
          <p className="text-neutral-400">{example}</p>
        )}
        {value !== rule.start && (
          <button type="button" onClick={() => onChange(rule, String(rule.start), true)} className="text-neutral-300 underline underline-offset-4">
            Back to {rule.start}
          </button>
        )}
      </div>
    </section>
  )
}
