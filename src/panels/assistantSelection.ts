import { architectureBrief } from '../io/architectureBrief.ts'
import { safeLabel } from '../io/assistantLabel.ts'
import { assistantContext } from '../io/assistantContext.ts'
import type { StoredDiagram } from '../io/storage.ts'
import type { Model } from '../model/types.ts'
import { diagramsKept, useDiagrams } from '../state/diagrams.ts'
import { useDiagram } from '../state/store.ts'
import { pathOf } from '../io/systems.ts'
import { originOf } from '../state/teamLinks.ts'
import { useUi } from '../state/ui.ts'

export type Scope = 'none' | 'selection' | 'diagram'
export type Options = { scope: Scope; decisions: boolean; references: boolean; related: string }
export const empty: Options = { scope: 'none', decisions: false, references: false, related: '' }

export function personal(id: string, model: Model, saved: StoredDiagram[]) {
  return model.teamContext !== true && !originOf(id)
    && pathOf(id, saved).every(parent => parent.model.teamContext !== true && !originOf(parent.id))
}

// Rebuild from live state before sending, including the second diagram on disk.
// No reference URL is ever fetched. Never follow a team link or expand the scope.
export function capture(options: Options, saved?: StoredDiagram[]) {
  const { id } = useDiagrams.getState()
  const { model } = useDiagram.getState()
  const selected = useUi.getState().selected.nodes
  const parts: string[] = []
  let partial = false
  if (options.scope !== 'none' || options.related) {
    const library = saved ?? diagramsKept()
    if (!personal(id, model, library)) return null
    if (options.scope !== 'none') {
      const preview = assistantContext(model, selected, options.scope, options.references)
      if (!preview.text) return null
      parts.push('Current diagram\n' + preview.text)
      partial = preview.partial
    }
    const other = options.related ? library.find(item => item.id === options.related && item.id !== id) : null
    if (options.related) {
      if (!other || !personal(other.id, other.model, library)) return null
      const preview = assistantContext(other.model, [], 'diagram', options.references)
      if (!preview.text) return null
      const title = safeLabel(other.name) ? other.name.slice(0, 120) : ''
      partial ||= title !== other.name
      parts.push('Related diagram ' + JSON.stringify(title) + '\n' + preview.text)
      partial ||= preview.partial
    }
    if (other || options.decisions) {
      const brief = architectureBrief({ id, model, selected, scope: options.scope }, other ?? null, options.decisions)
      if (brief.text) parts.push(brief.text)
      partial ||= brief.partial
    }
  }
  return { id, text: parts.join('\n\n'), partial }
}
