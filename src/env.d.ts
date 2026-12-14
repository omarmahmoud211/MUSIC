/// <reference types="vite-plugin-pwa/client" />

// Settings read from .env.local on this computer, or from the repository's
// Actions variables when GitHub builds the site. Both are safe for browsers.
interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL?: string
  readonly VITE_SUPABASE_PUBLISHABLE_KEY?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
