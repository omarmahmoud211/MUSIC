import { useOutletContext } from 'react-router'
import type { Release } from '../../lib/releases.ts'

// What the release wizard hands to each of its steps.
export interface WizardContext {
  // The release as the server last saved it.
  release: Release
  // A step calls this after it saved something, with the fields it saved as
  // the server answered them. Only those fields change, so two saves that
  // finish close together cannot undo each other.
  update: (saved: Partial<Release>) => void
}

export function useWizard(): WizardContext {
  return useOutletContext<WizardContext>()
}
