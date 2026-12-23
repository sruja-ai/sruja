import { confirmResourceMatches, forgetResourceMatch } from '../model/resourceMatches.ts'
import type { ResourceMatch } from '../model/types.ts'
import type { DiagramCore } from './store.ts'

export type ResourceMatchesSlice = {
  confirmResourceMatches: (matches: readonly ResourceMatch[]) => void
  forgetResourceMatch: (identity: Pick<ResourceMatch, 'source' | 'environment' | 'resourceId'>) => void
}

export function createResourceMatchesSlice({ change }: DiagramCore): ResourceMatchesSlice {
  return {
    confirmResourceMatches: (matches) => change((model) => confirmResourceMatches(model, matches)),
    forgetResourceMatch: (identity) => change((model) => forgetResourceMatch(model, identity)),
  }
}
