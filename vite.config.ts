import { copyFileSync } from 'node:fs'
import { resolve } from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

// GitHub Pages serves the app from a repo sub-path (for example /MUSIC/).
// The deploy workflow passes that path in BASE_PATH. Locally it is just "/".
function normalizeBase(value: string | undefined): string {
  if (!value || value === '/') return '/'
  return `/${value.replace(/^\/+|\/+$/g, '')}/`
}

// GitHub Pages has no server-side routing. It serves 404.html for any path it
// does not know, so a copy of index.html there lets deep links open the app.
function spaFallback(): Plugin {
  let outDir = 'dist'
  return {
    name: 'spa-404-fallback',
    apply: 'build',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir)
    },
    closeBundle() {
      copyFileSync(resolve(outDir, 'index.html'), resolve(outDir, '404.html'))
    },
  }
}

// What makes the site an app that can be installed: the manifest (its name,
// icon and colors) and a service worker that keeps the app's own files on the
// device, so it opens at once. Only the app's shell is kept: pages, styles,
// fonts and icons. Songs and covers come from Supabase and are never stored
// by the service worker.
//
// A newer copy of the app waits until the person takes it (see
// src/lib/appUpdate.ts): reloading by itself would stop the music.
const installable = VitePWA({
  registerType: 'prompt',
  includeAssets: ['favicon.svg', 'icons/apple-touch-icon.png'],
  manifest: {
    name: 'MUSIC',
    short_name: 'MUSIC',
    description: 'Music from a friend, for friends.',
    display: 'standalone',
    background_color: '#0a0a0a',
    theme_color: '#0a0a0a',
    // start_url and scope follow the base path by themselves.
    icons: [
      { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
      { src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  },
  workbox: {
    globPatterns: ['**/*.{js,css,html,woff2}'],
    // 404.html is only GitHub's way in for deep links. The alphabets nobody
    // here reads stay on the server until a page asks for them.
    globIgnores: ['**/404.html', '**/inter-{cyrillic,cyrillic-ext,greek,greek-ext,vietnamese}-*.woff2'],
  },
})

// https://vite.dev/config/
export default defineConfig({
  base: normalizeBase(process.env.BASE_PATH),
  plugins: [react(), tailwindcss(), installable, spaFallback()],
  build: {
    rolldownOptions: {
      output: {
        // The libraries change far less often than the app's own code. In
        // files of their own, a phone that has them keeps them across updates.
        codeSplitting: {
          groups: [
            { name: 'react', test: /node_modules[\\/](react|react-dom|react-router|scheduler)[\\/]/ },
            { name: 'supabase', test: /node_modules[\\/]@supabase[\\/]/ },
          ],
        },
      },
    },
  },
})
