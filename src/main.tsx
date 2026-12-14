import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router'
// The app's two typefaces, served by the app itself: Inter for Latin letters
// and IBM Plex Sans Arabic for Arabic. A browser downloads only the pieces a
// page needs.
import '@fontsource-variable/inter/wght.css'
import '@fontsource/ibm-plex-sans-arabic/arabic-400.css'
import '@fontsource/ibm-plex-sans-arabic/arabic-600.css'
import '@fontsource/ibm-plex-sans-arabic/arabic-700.css'
import './index.css'
import App from './App.tsx'
import CrashScreen from './components/CrashScreen.tsx'
import OfflineNote from './components/OfflineNote.tsx'
import { startAppUpdate } from './lib/appUpdate.ts'
import { startInstall } from './lib/install.ts'
import { startReactive } from './lib/reactive.ts'

// Buttons answer the pointer and the finger (see src/lib/reactive.ts).
startReactive()
// Before anything is drawn, so the browser's offer to install the app is not missed.
startInstall()
// The service worker that keeps the app's own files on the device.
startAppUpdate()

// BASE_URL is "/" locally and the repo sub-path (for example "/MUSIC/") on GitHub Pages.
const basename = import.meta.env.BASE_URL.replace(/\/$/, '') || '/'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter basename={basename}>
      <CrashScreen>
        <OfflineNote />
        <App />
      </CrashScreen>
    </BrowserRouter>
  </StrictMode>,
)
