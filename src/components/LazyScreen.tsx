import { Component, Suspense, type ReactNode } from 'react'

// Shows "Loading…" while a screen made with lazyScreen() is being downloaded,
// and a message with a retry button if it cannot be loaded.

const centered = 'mx-auto flex min-h-full max-w-sm flex-col items-center justify-center gap-4 p-6 text-center'

class LoadFailed extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  render() {
    if (!this.state.failed) return this.props.children
    return (
      <main className={centered}>
        <h1 className="text-2xl font-bold">Could not load this screen</h1>
        <p className="text-neutral-300">Check your connection, then try again.</p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="rounded-full bg-neutral-100 px-5 py-2 font-medium text-black"
        >
          Try again
        </button>
      </main>
    )
  }
}

export default function LazyScreen({ children }: { children: ReactNode }) {
  return (
    <LoadFailed>
      <Suspense
        fallback={
          <main className={centered}>
            <p className="text-neutral-400">Loading…</p>
          </main>
        }
      >
        {children}
      </Suspense>
    </LoadFailed>
  )
}
