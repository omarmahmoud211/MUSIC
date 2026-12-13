import { Route, Routes } from 'react-router'
import AuthProvider from './auth/AuthProvider.tsx'
import RequireMember from './auth/RequireMember.tsx'
import DeepLinkTest from './pages/DeepLinkTest.tsx'
import Home from './pages/Home.tsx'
import Join from './pages/Join.tsx'
import Login from './pages/Login.tsx'
import NetworkTest from './pages/NetworkTest.tsx'
import NotFound from './pages/NotFound.tsx'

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

        {/* Open to everyone */}
        <Route path="/login" element={<Login />} />
        <Route path="/join/:code" element={<Join />} />
        <Route path="/network-test" element={<NetworkTest />} />
        <Route path="/deep-link-test" element={<DeepLinkTest />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
    </AuthProvider>
  )
}
