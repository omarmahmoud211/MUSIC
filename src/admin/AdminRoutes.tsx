import { Link, Route, Routes } from 'react-router'
import AdminLayout from './AdminLayout.tsx'
import Dashboard from './Dashboard.tsx'
import Friends from './Friends.tsx'

// Every admin screen. This file and everything it uses is downloaded only when
// the admin opens the admin panel, so friends never load it.
export default function AdminRoutes() {
  return (
    <Routes>
      <Route element={<AdminLayout />}>
        <Route index element={<Dashboard />} />
        <Route path="friends" element={<Friends />} />
        <Route path="*" element={<NoSuchScreen />} />
      </Route>
    </Routes>
  )
}

function NoSuchScreen() {
  return (
    <div className="flex flex-col items-start gap-4">
      <h1 className="text-2xl font-bold">Nothing here</h1>
      <Link to="/admin" className="text-sm text-neutral-400 underline underline-offset-4">
        Go to the dashboard
      </Link>
    </div>
  )
}
