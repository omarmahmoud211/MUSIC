import { useCallback, useEffect } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { useCurrentTrack } from '../app.ts'
import MiniPlayer from './MiniPlayer.tsx'
import NowPlaying from './NowPlaying.tsx'

// The player's place on every screen: the mini player at the bottom, and the
// Now Playing screen that opens from it.
//
// Opening Now Playing adds a step to the browser's history, so the phone's
// Back button closes it instead of leaving the page.
export default function PlayerDock() {
  const track = useCurrentTrack()
  const location = useLocation()
  const navigate = useNavigate()
  const asked = (location.state as { player?: unknown } | null)?.player === true
  const here = `${location.pathname}${location.search}`

  const open = useCallback(() => navigate(here, { state: { player: true } }), [navigate, here])
  const close = useCallback(() => navigate(-1), [navigate])

  // A page opened again with the player "open" but no song: forget that.
  useEffect(() => {
    if (asked && !track) navigate(here, { replace: true, state: null })
  }, [asked, track, navigate, here])

  if (!track) return null
  return (
    <>
      <MiniPlayer onOpen={open} />
      {asked && <NowPlaying onClose={close} />}
    </>
  )
}
