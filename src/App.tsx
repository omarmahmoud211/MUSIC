import { Route, Routes } from 'react-router'
import AudioTest from './pages/AudioTest.tsx'
import DeepLinkTest from './pages/DeepLinkTest.tsx'
import Home from './pages/Home.tsx'
import NetworkTest from './pages/NetworkTest.tsx'
import NotFound from './pages/NotFound.tsx'

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Home />} />
      <Route path="/deep-link-test" element={<DeepLinkTest />} />
      <Route path="/audio-test" element={<AudioTest />} />
      <Route path="/network-test" element={<NetworkTest />} />
      <Route path="*" element={<NotFound />} />
    </Routes>
  )
}
