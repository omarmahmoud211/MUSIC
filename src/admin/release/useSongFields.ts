import { useState, useSyncExternalStore, type ComponentProps } from 'react'
import type { SaveState } from '../../lib/saver.ts'
import { formatFeatures, parseFeatures, SONG_TITLE_MAX } from '../../lib/songs.ts'
import type { Track } from '../../lib/tracks.ts'
import { useWizard } from './wizard.ts'

// The two boxes every song has, its title and its featured artists, with the
// saving that goes with them: a moment after typing stops, and at once when
// the box is left. Used by the rows of the tracklist and by the song page.
//
// What is typed goes straight to the wizard's tracklist, so the other screen
// shows it too, and the wizard does the saving, so it goes on when this
// screen closes.

type BoxProps = Pick<ComponentProps<'input'>, 'name' | 'value' | 'onChange' | 'onBlur' | 'onKeyDown' | 'maxLength' | 'autoComplete' | 'enterKeyHint' | 'dir'>

export interface SongFields {
  // What is in the title box right now.
  title: string
  saving: SaveState
  titleBox: BoxProps
  featuresBox: BoxProps
  // Sends what is still waiting. Done when the server has it.
  flush(): Promise<void>
}

export function useSongFields(song: Pick<Track, 'songId' | 'title' | 'features'>): SongFields {
  const { work } = useWizard()
  const { songId } = song
  // The boxes keep their own text: a comma typed a moment ago must not vanish
  // because the list of names it will separate has not changed yet.
  const [title, setTitle] = useState(song.title)
  const [features, setFeatures] = useState(formatFeatures(song.features))
  const saving = useSyncExternalStore(work.subscribeSaving, () => work.songSaving(songId))

  // Enter (Done on a phone keyboard) finishes the box and closes the keyboard.
  const onKeyDown: BoxProps['onKeyDown'] = (event) => {
    if (event.key === 'Enter') event.currentTarget.blur()
  }

  return {
    title,
    saving,
    flush: () => work.flushSong(songId),
    titleBox: {
      name: 'title',
      value: title,
      onChange: (event) => {
        setTitle(event.target.value)
        work.changeSong(songId, { title: event.target.value.trim() })
      },
      onBlur: () => {
        setTitle((current) => current.trim())
        void work.flushSong(songId)
      },
      onKeyDown,
      maxLength: SONG_TITLE_MAX,
      autoComplete: 'off',
      enterKeyHint: 'done',
      dir: 'auto',
    },
    featuresBox: {
      name: 'features',
      value: features,
      onChange: (event) => {
        setFeatures(event.target.value)
        work.changeSong(songId, { features: parseFeatures(event.target.value) })
      },
      onBlur: () => {
        // Shows the names the way they were understood.
        setFeatures((current) => formatFeatures(parseFeatures(current)))
        void work.flushSong(songId)
      },
      onKeyDown,
      autoComplete: 'off',
      enterKeyHint: 'done',
      dir: 'auto',
    },
  }
}
