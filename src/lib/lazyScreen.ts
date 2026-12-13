import { lazy, type ComponentType } from 'react'

// Some screens are downloaded only when they are first opened. Two things can
// go wrong then: the connection drops, or a new version of the app was
// published while this tab was open, so the old file is gone from the server.

const RELOADED_KEY = 'music:reloaded-for-new-version'

// Like React's lazy(), but when the file cannot be loaded it reloads the page
// once, which picks up the new version. If that does not help, it gives up and
// <LazyScreen> shows a message. Use the result inside <LazyScreen>.
export function lazyScreen<Props extends object>(load: () => Promise<{ default: ComponentType<Props> }>) {
  return lazy(async () => {
    try {
      const loaded = await load()
      sessionStorage.removeItem(RELOADED_KEY)
      return loaded
    } catch (error) {
      if (!sessionStorage.getItem(RELOADED_KEY)) {
        sessionStorage.setItem(RELOADED_KEY, '1')
        window.location.reload()
        // The page is reloading: keep showing "Loading…" until it does.
        return new Promise<{ default: ComponentType<Props> }>(() => {})
      }
      throw error
    }
  })
}
