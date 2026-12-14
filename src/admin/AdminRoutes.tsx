import { Link, Route, Routes } from 'react-router'
import AdminLayout from './AdminLayout.tsx'
import Badges from './Badges.tsx'
import Inbox from './Inbox.tsx'
import Dashboard from './Dashboard.tsx'
import Friends from './Friends.tsx'
import Audience from './release/Audience.tsx'
import Basics from './release/Basics.tsx'
import Extras from './release/Extras.tsx'
import Look from './release/Look.tsx'
import Lyrics from './release/Lyrics.tsx'
import Preview from './release/Preview.tsx'
import Publish from './release/Publish.tsx'
import ReleaseWizard from './release/ReleaseWizard.tsx'
import SongEditor from './release/SongEditor.tsx'
import Tracks from './release/Tracks.tsx'
import Releases from './Releases.tsx'
import Rules from './Rules.tsx'
import ReleaseStats from './stats/ReleaseStats.tsx'
import SongStats from './stats/SongStats.tsx'
import Stats from './stats/Stats.tsx'

// Every admin screen. This file and everything it uses is downloaded only when
// the admin opens the admin panel, so friends never load it.
export default function AdminRoutes() {
  return (
    <Routes>
      <Route element={<AdminLayout />}>
        <Route index element={<Dashboard />} />
        <Route path="releases" element={<Releases />} />
        {/* The wizard for one release. Each later step adds its own page under it. */}
        <Route path="releases/:id" element={<ReleaseWizard />}>
          <Route index element={<Basics />} />
          <Route path="tracks" element={<Tracks />} />
          <Route path="tracks/:songId" element={<SongEditor />} />
          <Route path="tracks/:songId/lyrics" element={<Lyrics />} />
          <Route path="look" element={<Look />} />
          <Route path="extras" element={<Extras />} />
          <Route path="audience" element={<Audience />} />
          <Route path="preview" element={<Preview />} />
          <Route path="publish" element={<Publish />} />
        </Route>
        <Route path="stats" element={<Stats />} />
        <Route path="stats/:releaseId" element={<ReleaseStats />} />
        <Route path="stats/:releaseId/:songId" element={<SongStats />} />
        <Route path="friends" element={<Friends />} />
        <Route path="badges" element={<Badges />} />
        <Route path="inbox" element={<Inbox />} />
        <Route path="rules" element={<Rules />} />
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
