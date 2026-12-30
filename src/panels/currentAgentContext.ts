import type { Model } from '../model/types.ts'
import { diagramsWithLive, keptSave, useDiagrams } from '../state/diagrams.ts'
import { useDiagram } from '../state/store.ts'

export async function currentAgentContext(model: Model) {
  const { id } = useDiagrams.getState()
  const context = await import('../io/agentContext.ts')
  if (useDiagram.getState().model !== model || useDiagrams.getState().id !== id) return null
  const kept = diagramsWithLive(id, model, keptSave().diagrams)
  const home = kept.find(diagram => diagram.id === id)
  return { context, above: home ? context.diagramsAbove(home, kept) : [] }
}
