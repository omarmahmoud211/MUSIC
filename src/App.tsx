import { Route, Routes } from 'react-router'
import RequireAdmin from './admin/RequireAdmin.tsx'
import AuthProvider from './auth/AuthProvider.tsx'
import RequireMember from './auth/RequireMember.tsx'
import LazyScreen from './components/LazyScreen.tsx'
import UnlockHost from './extras/UnlockHost.tsx'
import UpdateNote from './components/UpdateNote.tsx'
import { lazyScreen } from './lib/lazyScreen.ts'
import DeepLinkTest from './pages/DeepLinkTest.tsx'
import Home from './pages/Home.tsx'
import Join from './pages/Join.tsx'
import Login from './pages/Login.tsx'
import NetworkTest from './pages/NetworkTest.tsx'
import NotFound from './pages/NotFound.tsx'
import ReleasePage from './pages/ReleasePage.tsx'
import PlayerDock from './player/ui/PlayerDock.tsx'
import EndCreditsHost from './tour/EndCreditsHost.tsx'

// The admin panel is downloaded only when the admin opens it.
const AdminRoutes = lazyScreen(() => import('./admin/AdminRoutes.tsx'))
// Behind the song is a page of its own, fetched when somebody opens one.
const BehindSong = lazyScreen(() => import('./pages/BehindSong.tsx'))

export default function App() {
  return (
    <AuthProvider>
      <Routes>
        {/* Members only */}
        <Route
          path="/"
          element={
            <RequireMember>
              <Home />
            </RequireMember>
          }
        />

        <Route
          path="/release/:id"
          element={
            <RequireMember>
              <ReleasePage />
            </RequireMember>
          }
        />

        <Route
          path="/release/:id/song/:songId"
          element={
            <RequireMember>
              <LazyScreen>
                <BehindSong />
              </LazyScreen>
            </RequireMember>
          }
        />

        {/* The admin only. A draft or a scheduled release, as friends will see it. */}
        <Route
          path="/preview/:id"
          element={
            <RequireAdmin>
              <ReleasePage preview />
            </RequireAdmin>
          }
        />
        <Route
          path="/preview/:id/song/:songId"
          element={
            <RequireAdmin>
              <LazyScreen>
                <BehindSong preview />
              </LazyScreen>
            </RequireAdmin>
          }
        />

        {/* The admin only */}
        <Route
          path="/admin/*"
          element={
            <RequireAdmin>
              <LazyScreen>
                <AdminRoutes />
              </LazyScreen>
            </RequireAdmin>
          }
        />

        {/* Open to everyone */}
        <Route path="/login" element={<Login />} />
        <Route path="/join/:code" element={<Join />} />
        <Route path="/network-test" element={<NetworkTest />} />
        <Route path="/deep-link-test" element={<DeepLinkTest />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
      {/* The music goes on from screen to screen. */}
      <PlayerDock />
      {/* The credits of a release roll when its last song has been heard. */}
      <EndCreditsHost />
      {/* What a listen has just opened shows on whichever screen is on. */}
      <UnlockHost />
      <UpdateNote />
    </AuthProvider>
  )
}
