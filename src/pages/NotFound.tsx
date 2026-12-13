import { Link } from 'react-router'

export default function NotFound() {
  return (
    <main className="flex min-h-full flex-col items-center justify-center gap-6 p-6 text-center">
      <h1 className="text-3xl font-bold">Nothing here</h1>
      <Link to="/" className="text-sm text-neutral-400 underline underline-offset-4">
        Go to the first page
      </Link>
    </main>
  )
}
