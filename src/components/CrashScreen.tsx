import { Component, type ReactNode } from 'react'

// When a screen breaks while drawing, this stands in for the blank page the
// browser would otherwise show, with a way back in.
export default class CrashScreen extends Component<{ children: ReactNode }, { broken: boolean }> {
  state = { broken: false }

  static getDerivedStateFromError(): { broken: boolean } {
    return { broken: true }
  }

  render() {
    if (!this.state.broken) return this.props.children
    return (
      <div role="alert" className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-neutral-950 p-6 text-center text-neutral-50">
        <h1 className="text-2xl font-bold">Something went wrong</h1>
        <p className="max-w-xs text-neutral-400">This screen could not be shown. Loading the app again usually fixes it.</p>
        <button type="button" onClick={() => window.location.reload()} className="rounded-full bg-emerald-500 px-6 py-3 font-bold text-black">
          Load the app again
        </button>
      </div>
    )
  }
}
