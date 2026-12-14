import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router'
import './index.css'
import App from './App.tsx'
import { startReactive } from './lib/reactive.ts'

// Buttons answer the pointer and the finger (see src/lib/reactive.ts).
startReactive()

// BASE_URL is "/" locally and the repo sub-path (for example "/MUSIC/") on GitHub Pages.
const basename = import.meta.env.BASE_URL.replace(/\/$/, '') || '/'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter basename={basename}>
      <App />
    </BrowserRouter>
  </StrictMode>,
)
