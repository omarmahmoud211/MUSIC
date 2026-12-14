import { useEffect } from 'react'
import { themeVariables, type Theme } from '../lib/theme.ts'

// Gives the whole page the colors of a theme for as long as the screen that
// asks is on show. The style sheet (src/index.css) fades from the old colors
// to the new ones, so going from one release to another is a soft change.
export function usePageTheme(theme: Theme): void {
  // The colors as one piece of text: a theme that was built again with the
  // same colors then counts as the same theme.
  const colors = JSON.stringify(themeVariables(theme))

  useEffect(() => {
    const variables = JSON.parse(colors) as Record<string, string>
    const root = document.documentElement
    for (const [name, value] of Object.entries(variables)) root.style.setProperty(name, value)
    // The bar a phone draws above the page takes the color of the page's top.
    const bar = document.querySelector('meta[name="theme-color"]')
    const before = bar?.getAttribute('content') ?? null
    bar?.setAttribute('content', variables['--page'])

    return () => {
      for (const name of Object.keys(variables)) root.style.removeProperty(name)
      if (before !== null) bar?.setAttribute('content', before)
    }
  }, [colors])
}
