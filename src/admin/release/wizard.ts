import { useOutletContext } from 'react-router'
import type { Release } from '../../lib/releases.ts'
import type { ReleaseWork } from './work.ts'

// What the release wizard hands to each of its steps.
export interface WizardContext {
  // The release as the server last saved it.
  release: Release
  // A step calls this after it saved something, with the fields it saved as
  // the server answered them. Only those fields change, so two saves that
  // finish close together cannot undo each other.
  update: (saved: Partial<Release>) => void
  // The tracklist, the songs being added and the song titles being typed.
  work: ReleaseWork
}

export function useWizard(): WizardContext {
  return useOutletContext<WizardContext>()
}
