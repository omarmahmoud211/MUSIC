import { Link } from 'react-router'

// Refreshing this page checks the 404.html fallback on GitHub Pages.
export default function DeepLinkTest() {
  return (
    <main className="flex min-h-full flex-col items-center justify-center gap-6 p-6 text-center">
      <h1 className="text-3xl font-bold">Second test page</h1>
      <p className="max-w-sm text-neutral-300">
        Refresh this page now. If you still see this text after the refresh, direct links work.
      </p>
      <Link to="/" className="text-sm text-neutral-400 underline underline-offset-4">
        Back to the first page
      </Link>
    </main>
  )
}
