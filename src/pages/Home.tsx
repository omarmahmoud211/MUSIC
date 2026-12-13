import { Link } from 'react-router'

// Step 0.1 placeholder. Its only job is to prove the host opens on everyone's network.
export default function Home() {
  return (
    <main className="flex min-h-full flex-col items-center justify-center gap-6 p-6 text-center">
      <h1 className="text-5xl font-bold tracking-[0.3em]">MUSIC</h1>
      <p className="rounded-full bg-emerald-500/15 px-4 py-2 text-emerald-300">
        This page loaded. The host works on this network.
      </p>
      <Link to="/audio-test" className="rounded-full bg-emerald-500 px-5 py-2 font-bold text-black">
        Open the audio test
      </Link>
      <Link to="/network-test" className="rounded-full bg-neutral-100 px-5 py-2 font-medium text-black">
        Run the network test
      </Link>
      <Link to="/deep-link-test" className="text-sm text-neutral-400 underline underline-offset-4">
        Open the second test page
      </Link>
    </main>
  )
}
