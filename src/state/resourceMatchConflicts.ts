import { create } from 'zustand'
import type { ResourceMatchConflict } from '../model/resourceMatches.ts'

type ResourceMatchConflictsState = {
  /**
   * The conflicting confirmations each opened diagram's file held, by local diagram id. They are not part of
   * the model or of what is saved, so they last until the page is reloaded.
   */
  byDiagram: Readonly<Record<string, readonly ResourceMatchConflict[]>>
  rememberConflicts: (diagramId: string, conflicts: readonly ResourceMatchConflict[] | undefined) => void
  forgetConflict: (diagramId: string, identity: Pick<ResourceMatchConflict, 'source' | 'environment' | 'resourceId'>) => void
}

export const useResourceMatchConflicts = create<ResourceMatchConflictsState>()((set) => ({
  byDiagram: {},
  rememberConflicts: (diagramId, conflicts) => {
    if (conflicts?.length) set(({ byDiagram }) => ({ byDiagram: { ...byDiagram, [diagramId]: conflicts } }))
  },
  forgetConflict: (diagramId, { source, environment, resourceId }) => set(({ byDiagram }) => ({
    byDiagram: {
      ...byDiagram,
      [diagramId]: (byDiagram[diagramId] ?? []).filter((conflict) =>
        conflict.source !== source || conflict.environment !== environment || conflict.resourceId !== resourceId),
    },
  })),
}))
