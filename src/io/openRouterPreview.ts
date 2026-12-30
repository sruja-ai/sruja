import { safeLabel } from './assistantLabel.ts'
import type { Model } from '../model/types.ts'

/** Only the shown block fields and directed endpoints. Omit internal IDs, properties, notes and metadata. */
export function openRouterPreview(model: Model) {
  const eligible = model.nodes.filter(node => node.type !== 'note' && node.type !== 'group')
  const blocks = eligible.filter(n => safeLabel(n.name) && safeLabel(n.type)).slice(0, 30)
  const numbers = new Map(blocks.map((block, index) => [block.id, index + 1]))
  const lines = blocks.map((node, index) =>
    (index + 1) + '. ' + JSON.stringify(node.name.slice(0, 120)) + ' (' + JSON.stringify(node.type.slice(0, 80)) + ')')
  const links = model.edges.filter(edge => numbers.has(edge.from) && numbers.has(edge.to))
  return {
    text: [...lines, ...links.slice(0, 50).map(edge => numbers.get(edge.from) + ' → ' + numbers.get(edge.to))].join('\n'),
    partial: eligible.length > blocks.length || links.length > 50 || blocks.some(node => node.name.length > 120 || node.type.length > 80),
  }
}
