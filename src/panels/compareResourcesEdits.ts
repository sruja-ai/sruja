import { fieldAccepts } from '../model/changeBlockType.ts'
import type { Model, ResourceMatch } from '../model/types.ts'
import { fieldsOfNode } from '../packs/properties.ts'
import type { PackManifest } from '../packs/types.ts'
import { useDiagram } from '../state/store.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { useResourceMatchConflicts } from '../state/resourceMatchConflicts.ts'
import { useUi } from '../state/ui.ts'
import { editingLocked } from '../state/editingLock.ts'
import type { ResourceComparisonReport } from '../io/resources/resourceComparison.ts'

export type ResourcePair = ResourceComparisonReport['matched'][number]
type MatchChoice = Pick<ResourcePair, 'block' | 'resource'>
type PropertyDifference = Extract<ResourcePair['properties'][number], { status: 'different' }>

export type ResourceEdits = {
  confirm: (choices: readonly MatchChoice[]) => boolean
  forget: (resourceId: string) => boolean
  /** Drops the conflicting confirmations the file held for a resource, so it is compared by name again. */
  forgetConflict: (resourceId: string) => boolean
  takeProperty: (pair: ResourcePair, difference: PropertyDifference) => boolean
}

/** Changes only the diagram and files that produced this render, without a wait between checking and editing. */
export function resourceEdits(
  diagramId: string | null, model: Model, packs: readonly PackManifest[], report: ResourceComparisonReport,
  filesAreCurrent: () => boolean, say: (message: string) => void,
): ResourceEdits {
  const { source, environment, observedAt, revision } = report.inventory
  const scoped = { source, environment }
  const observation = { ...scoped, observedAt, ...(revision === undefined ? {} : { revision }) }
  const isCurrent = (): boolean => {
    const state = useDiagram.getState()
    const ui = useUi.getState()
    if (!ui.comparing || ui.compareMode !== 'resources' || editingLocked(ui) || ui.presenting !== null) return false
    if (useDiagrams.getState().id !== diagramId || state.model !== model || state.packs !== packs || !filesAreCurrent()) {
      say('The comparison changed. Review the current result before editing.')
      return false
    }
    return true
  }
  const edit = (write: (state: ReturnType<typeof useDiagram.getState>) => void, message: string): boolean => {
    if (!isCurrent()) return false
    write(useDiagram.getState())
    if (useDiagram.getState().model === model) {
      say('Nothing changed. Check the current result and the diagram’s confirmation limit.')
      return false
    }
    say(message)
    return true
  }

  return {
    confirm: (choices) => edit((state) => {
      const matches: ResourceMatch[] = choices.map(({ resource, block }) => ({
        ...observation, resourceId: resource.id, name: resource.name, block: block.id,
      }))
      state.confirmResourceMatches(matches)
    }, choices.length === 1 ? 'Match confirmed.' : `${choices.length} matches confirmed.`),
    forget: (resourceId) => edit((state) => state.forgetResourceMatch({ ...scoped, resourceId }), 'Match forgotten.'),
    forgetConflict: (resourceId) => {
      if (diagramId === null || !isCurrent()) return false
      useResourceMatchConflicts.getState().forgetConflict(diagramId, { ...scoped, resourceId })
      say('Conflicting matches forgotten.')
      return true
    },
    takeProperty: (pair, difference) => edit((state) => {
      const block = state.model.nodes.find(({ id }) => id === pair.block.id)
      const { property, inventory } = difference
      const field = block && fieldsOfNode(state.packs, block.type).find(({ key }) => key === property)
      if (block && field && fieldAccepts(field, inventory)) state.updateBlock(block.id, { props: { [property]: inventory } })
    }, 'Property updated.'),
  }
}
