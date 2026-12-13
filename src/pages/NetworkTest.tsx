import type { SupabaseClient } from '@supabase/supabase-js'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { supabase, supabaseKey, supabaseUrl } from '../lib/supabase.ts'

// Step 0.2 test page. It checks that this network can reach Supabase:
// one database request and one small file from Storage decide pass or fail.
// The login and live checks are extra information for later phases.

const TIMEOUT_MS = 15_000
const TEST_FILE = 'nettest/ping.txt'
const TEST_FILE_TEXT = 'MUSIC storage ok'

type Status = 'running' | 'pass' | 'fail'

interface Result {
  status: Status
  ms?: number
  error?: string
}

interface Check {
  id: string
  label: string
  required: boolean
  run: (client: SupabaseClient) => Promise<void>
}

function withTimeout<T>(work: PromiseLike<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`No answer after ${TIMEOUT_MS / 1000} seconds`)),
      TIMEOUT_MS,
    )
    Promise.resolve(work).then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (reason: unknown) => {
        clearTimeout(timer)
        reject(reason)
      },
    )
  })
}

const CHECKS: Check[] = [
  {
    id: 'database',
    label: 'Database',
    required: true,
    async run(client) {
      const { data, error } = await client.rpc('net_check')
      if (error) throw new Error(error.message)
      if (typeof data !== 'string' || Number.isNaN(Date.parse(data))) {
        throw new Error('The database gave an unexpected answer')
      }
    },
  },
  {
    id: 'file',
    label: 'File from Storage',
    required: true,
    async run(client) {
      // no-store makes the browser fetch the file again instead of using a saved copy.
      const { data, error } = await client.storage
        .from('media')
        .download(TEST_FILE, {}, { cache: 'no-store' })
      if (error) throw new Error(error.message)
      const text = (await data.text()).trim()
      if (text !== TEST_FILE_TEXT) throw new Error('The file arrived with the wrong content')
    },
  },
  {
    id: 'login',
    label: 'Login service',
    required: false,
    async run() {
      const response = await fetch(`${supabaseUrl}/auth/v1/settings`, {
        headers: { apikey: supabaseKey },
        cache: 'no-store',
      })
      if (!response.ok) throw new Error(`The login service answered with code ${response.status}`)
    },
  },
  {
    id: 'live',
    label: 'Live connection',
    required: false,
    async run(client) {
      // A fresh name each time, so two runs never share one channel.
      const channel = client.channel(`net-check-${Date.now()}-${Math.round(Math.random() * 1e6)}`)
      try {
        await new Promise<void>((resolve, reject) => {
          channel.subscribe((status, error) => {
            if (status === 'SUBSCRIBED') resolve()
            else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
              reject(new Error(error?.message ?? `The live connection reported ${status}`))
            }
          })
        })
      } finally {
        void client.removeChannel(channel)
      }
    },
  },
]

function errorText(reason: unknown): string {
  if (reason instanceof Error) return reason.message || reason.name
  return String(reason)
}

function allRunning(): Record<string, Result> {
  return Object.fromEntries(CHECKS.map((check) => [check.id, { status: 'running' as const }]))
}

export default function NetworkTest() {
  const [results, setResults] = useState<Record<string, Result>>(allRunning)
  const runNumber = useRef(0)

  // Starts every check. Results arrive later, one by one.
  const launch = useCallback(() => {
    const thisRun = ++runNumber.current
    const client = supabase
    if (!client) return

    for (const check of CHECKS) {
      const startedAt = performance.now()
      const finish = (result: Result) => {
        // Ignore answers from an older run (for example after "Test again").
        if (runNumber.current !== thisRun) return
        setResults((current) => ({ ...current, [check.id]: result }))
      }
      withTimeout(check.run(client)).then(
        () => finish({ status: 'pass', ms: Math.round(performance.now() - startedAt) }),
        (reason: unknown) =>
          finish({
            status: 'fail',
            ms: Math.round(performance.now() - startedAt),
            error: errorText(reason),
          }),
      )
    }
  }, [])

  // The first run starts by itself when the page opens.
  useEffect(() => {
    launch()
  }, [launch])

  const testAgain = () => {
    setResults(allRunning())
    launch()
  }

  if (!supabase) {
    return (
      <main className="flex min-h-full flex-col items-center justify-center gap-4 p-6 text-center">
        <h1 className="text-3xl font-bold">Network test</h1>
        <p className="max-w-sm rounded-xl bg-amber-500/15 px-4 py-3 text-amber-200">
          This copy of the app was built without its Supabase settings, so the test cannot run.
          This is a setup problem, not a problem with your network.
        </p>
      </main>
    )
  }

  const required = CHECKS.filter((check) => check.required)
  const extras = CHECKS.filter((check) => !check.required)
  const requiredDone = required.every((check) => results[check.id].status !== 'running')
  const allDone = CHECKS.every((check) => results[check.id].status !== 'running')
  const requiredPassed = required.every((check) => results[check.id].status === 'pass')
  const extraFailed = extras.some((check) => results[check.id].status === 'fail')

  let verdict: { text: string; className: string }
  if (!requiredDone) verdict = { text: 'Testing…', className: 'bg-neutral-800 text-neutral-200' }
  else if (requiredPassed) verdict = { text: 'PASS', className: 'bg-emerald-500 text-black' }
  else verdict = { text: 'FAIL', className: 'bg-red-500 text-black' }

  return (
    <main className="mx-auto flex min-h-full max-w-md flex-col justify-center gap-5 p-6">
      <h1 className="text-center text-2xl font-bold">Network test</h1>

      <p
        role="status"
        className={`rounded-2xl px-4 py-6 text-center text-4xl font-black tracking-widest ${verdict.className}`}
      >
        {verdict.text}
      </p>

      <ul className="flex flex-col gap-2">
        {CHECKS.map((check) => {
          const result = results[check.id]
          return (
            <li key={check.id} className="rounded-xl bg-neutral-900 px-4 py-3">
              <div className="flex items-center justify-between gap-3">
                <span>
                  {check.label}
                  {!check.required && <span className="text-neutral-500"> (extra)</span>}
                </span>
                <span
                  className={
                    result.status === 'pass'
                      ? 'text-emerald-400'
                      : result.status === 'fail'
                        ? 'text-red-400'
                        : 'text-neutral-400'
                  }
                >
                  {result.status === 'running' && 'Testing…'}
                  {result.status === 'pass' && `OK · ${result.ms} ms`}
                  {result.status === 'fail' && `Failed · ${result.ms} ms`}
                </span>
              </div>
              {result.error && <p className="mt-1 text-sm break-words text-red-300">{result.error}</p>}
            </li>
          )
        })}
      </ul>

      {allDone && (
        <p className="text-center text-sm text-neutral-300">
          {requiredPassed && !extraFailed
            ? 'Everything works on this network. Send a screenshot of this page to Omar.'
            : 'Something did not work on this network. Send a screenshot of this page to Omar.'}
        </p>
      )}

      <div className="flex items-center justify-center gap-6 text-sm">
        <button
          type="button"
          onClick={testAgain}
          className="rounded-full bg-neutral-100 px-4 py-2 font-medium text-black"
        >
          Test again
        </button>
        <Link to="/" className="text-neutral-400 underline underline-offset-4">
          Back
        </Link>
      </div>
    </main>
  )
}
