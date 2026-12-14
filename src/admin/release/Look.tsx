import { useState, type CSSProperties } from 'react'
import { useMediaLinks } from '../../components/useMediaLinks.ts'
import { paletteOf, saveLook, typeLabel } from '../../lib/releases.ts'
import { createSaver, type SaveState } from '../../lib/saver.ts'
import { buildTheme, picksOf, THEME_PICKS, themeVariables, type ThemePick, type ThemePicks } from '../../lib/theme.ts'
import { card, quietButton, SaveNote, StepLinks } from '../parts.tsx'
import { useFlushOnLeave } from '../useFlushOnLeave.ts'
import TourSettings from './TourSettings.tsx'
import { useWizard } from './wizard.ts'

// Wizard step 3: the colors of the release page. They come from the cover by
// themselves. The admin can replace the background, the accent and the text
// color; a picked color that could not be read is shown a little lighter or
// darker. Everything saves by itself. Under the colors: what the release's
// tour carries (a note, a voice note, an intro video).

const WORDS: Record<ThemePick, { label: string; hint: string }> = {
  background: { label: 'Background', hint: 'The color at the top of the page.' },
  accent: { label: 'Accent', hint: 'Buttons and small highlights.' },
  text: { label: 'Text', hint: 'Titles and track names.' },
}

export default function Look() {
  const { release, update } = useWizard()
  const palette = paletteOf(release)
  const [picks, setPicks] = useState<ThemePicks>(() => picksOf(release.theme))
  const [saving, setSaving] = useState<SaveState>({ status: 'idle' })
  // One saver for as long as this release is on screen. Dragging through a
  // color picker changes the color many times a second; only the last one of
  // a short while is sent.
  const [saver] = useState(() =>
    createSaver<{ picks: ThemePicks }>(
      async (changes) => {
        const saved = await saveLook(release.id, changes.picks ?? {})
        update({ theme: saved.theme })
      },
      setSaving,
      500,
    ),
  )
  useFlushOnLeave(saver)

  const covers = useMediaLinks([release.cover_path])
  const cover = release.cover_path ? covers.get(release.cover_path) : undefined
  const theme = buildTheme(palette, picks)
  const picked = THEME_PICKS.filter((key) => picks[key]).length > 1

  const change = (next: ThemePicks, now: boolean = false) => {
    setPicks(next)
    saver.change({ picks: next }, now)
  }
  const without = (key: ThemePick): ThemePicks => {
    const next = { ...picks }
    delete next[key]
    return next
  }

  return (
    <div className="flex flex-col gap-8">
      <section aria-labelledby="look-heading" className="flex flex-col gap-4">
        <div className="flex items-center justify-between gap-4">
          <h2 id="look-heading" className="text-lg font-semibold">
            Look
          </h2>
          <SaveNote state={saving} onRetry={() => void saver.flush()} />
        </div>

        {!palette && (
          <p className="rounded-xl bg-amber-500/10 px-4 py-3 text-sm text-amber-200">
            This release has no cover yet, so its page uses the app's own colors. Add a cover in Basics and the colors follow it. You can also pick colors
            here.
          </p>
        )}

        <div className={`grid grid-cols-1 gap-6 md:grid-cols-2 ${card}`}>
          {/* How the release page will look, in small. */}
          <div className="flex min-w-0 flex-col gap-2">
            <p className="text-sm font-medium text-neutral-200">Preview</p>
            <div
              data-preview
              style={themeVariables(theme) as CSSProperties}
              className="flex flex-col gap-4 rounded-2xl bg-linear-to-b from-page to-page-deep p-5 text-ink"
            >
              <div className="flex items-end gap-4">
                <div className="h-24 w-24 shrink-0 overflow-hidden rounded-lg bg-surface shadow-lg shadow-black/40">
                  {cover && <img src={cover} alt="" className="h-full w-full object-cover" />}
                </div>
                <div className="min-w-0">
                  <p className="text-[0.65rem] font-semibold tracking-[0.2em] text-accent uppercase">{typeLabel(release.type)}</p>
                  <p className="truncate text-xl font-bold" dir="auto">
                    {release.title.trim() || 'Untitled release'}
                  </p>
                  <p className="text-sm text-muted">3 tracks · 9 min</p>
                </div>
              </div>
              <div className="flex items-baseline gap-3 border-b border-ink/10 pb-2 text-sm">
                <span className="text-muted">1</span>
                <span className="flex-1 font-medium">A track name</span>
                <span className="text-muted">3:07</span>
              </div>
              <div className="flex items-center justify-between gap-3 rounded-xl bg-surface p-3 text-sm">
                <span>
                  <span className="text-muted">Producer</span> A name
                </span>
                <span className="rounded-full bg-accent px-4 py-1.5 font-bold text-on-accent">Play</span>
              </div>
            </div>
          </div>

          <div className="flex min-w-0 flex-col gap-5">
            {palette && (
              <div className="flex flex-col gap-2">
                <p className="text-sm font-medium text-neutral-200">Colors from the cover</p>
                <ul aria-label="Colors from the cover" className="flex gap-2">
                  {palette.map((color, index) => (
                    <li key={`${index}-${color}`} title={color} style={{ backgroundColor: color }} className="h-8 w-8 rounded-full border border-white/15">
                      <span className="sr-only">{color}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {THEME_PICKS.map((key) => {
              const pick = picks[key]
              const shown = theme[key]
              return (
                <div key={key} data-pick={key} className="flex flex-col gap-1.5">
                  <div className="flex flex-wrap items-center gap-3">
                    <label className="flex cursor-pointer items-center gap-3">
                      <input
                        type="color"
                        name={`pick-${key}`}
                        value={pick ?? shown}
                        onChange={(event) => change({ ...picks, [key]: event.target.value.toLowerCase() })}
                        className="h-10 w-12 cursor-pointer rounded-lg border border-neutral-700 bg-neutral-900 p-1"
                      />
                      <span className="flex flex-col">
                        <span className="text-sm font-medium text-neutral-200">{WORDS[key].label}</span>
                        <span className="text-sm text-neutral-400">
                          {pick ? `Your pick: ${pick}` : palette ? 'From the cover' : "The app's own"}
                        </span>
                      </span>
                    </label>
                    {pick && (
                      <button type="button" onClick={() => change(without(key), true)} className={`${quietButton} ml-auto`}>
                        {palette ? 'Follow the cover' : 'Undo'}
                      </button>
                    )}
                  </div>
                  <p className="text-sm text-neutral-400">{WORDS[key].hint}</p>
                  {pick && shown !== pick && (
                    <p role="status" className="rounded-xl bg-amber-500/10 px-3 py-2 text-sm text-amber-200">
                      {pick} could not be read on this background, so the page uses {shown} instead.
                    </p>
                  )}
                </div>
              )
            })}

            {picked && (
              <button type="button" onClick={() => change({}, true)} className={`${quietButton} self-start`}>
                {palette ? 'Follow the cover for all three' : 'Undo all three'}
              </button>
            )}
          </div>
        </div>
        <p className="text-sm text-neutral-400">
          Words are always kept readable: whatever you pick, text and accent are made lighter or darker until they stand out from the background.
        </p>
      </section>

      <TourSettings />

      <StepLinks back={{ to: '../tracks', label: 'Back' }} next={{ to: '../audience', label: 'Next: Audience' }} />
    </div>
  )
}
