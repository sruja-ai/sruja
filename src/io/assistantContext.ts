import { safeLabel } from './assistantLabel.ts'
import { interactionOf } from '../model/connections.ts'
import { readExternalUrl } from '../model/externalLinks.ts'
import type { Model, ModelNode } from '../model/types.ts'

const MAX_TEXT = 12_000

// Only copy explicit references, never fetch or resolve them. Public-looking
// names can still be sensitive, so these URLs are part of the visible preview.
function safeReference(value: string) {
  if (value.length > 512 || !/^https:\/\/[a-z0-9.-]+(?:\/|$)/i.test(value)
    || /[\\?#]|%(?:23|3f|40|5c)/i.test(value) || !readExternalUrl(value).ok) return false
  const host = new URL(value).hostname
  return /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/i.test(host)
    && !/\.(?:localhost|local|internal|intranet|corp|home|lan|private|arpa|onion)$/.test(host)
}

export type AssistantScope = 'none' | 'selection' | 'diagram'

// The brief and the preview must number exactly the same visible blocks,
// including when escaped labels exhaust the text budget before block 30.
export function assistantBlocks(model: Model, selectedIds: string[], scope: AssistantScope) {
  const selected = new Set(selectedIds)
  const numbers = new Map<string, number>()
  const nodes: ModelNode[] = []
  const lines: string[] = []
  let partial = false
  let length = 0
  if (scope !== 'diagram' && (scope !== 'selection' || !selected.size)) return { numbers, nodes, lines, partial, length }
  for (const node of model.nodes) {
    if (node.type === 'note' || node.type === 'group' || (scope === 'selection' && !selected.has(node.id))) continue
    if (!safeLabel(node.name) || !safeLabel(node.type)) {
      partial = true
      continue
    }
    if (numbers.size >= 30) {
      partial = true
      break
    }
    const number = numbers.size + 1
    const name = JSON.stringify(node.name.slice(0, 120))
    const type = JSON.stringify(node.type.slice(0, 80))
    const line = number + '. ' + name + ' (' + type + ')'
    if (length + line.length > MAX_TEXT) {
      partial = true
      break
    }
    lines.push(line)
    length += line.length + 1
    numbers.set(node.id, number)
    nodes.push(node)
    if (node.name.length > 120 || node.type.length > 80) partial = true
  }
  return { numbers, nodes, lines, partial, length }
}

/** Return exactly what the user can inspect before sending. Never expand a selection to its neighbours. */
export function assistantContext(model: Model, selectedIds: string[], scope: AssistantScope, references: boolean) {
  const blocks = assistantBlocks(model, selectedIds, scope)
  const { numbers, lines } = blocks
  let { partial, length } = blocks
  if (!numbers.size) return { text: '', partial }
  function append(line: string) {
    if (length + line.length > MAX_TEXT) {
      partial = true
      return false
    }
    lines.push(line)
    length += line.length + 1
    return true
  }
  const links: string[] = []
  if (references) for (const node of blocks.nodes) {
    const number = numbers.get(node.id)
    if (!number) continue
    const add = (label: string, url: string) => {
      if (links.length < 60 && safeReference(url)) links.push(number + '. ' + label + ': ' + url)
      else partial = true
    }
    if (node.about?.docs) add('Documentation', node.about.docs)
    for (const { label, url } of node.externalLinks ?? []) {
      if (label === 'Documentation' || label === 'Database schema') add(label, url)
    }
  }
  let count = 0
  for (const edge of model.edges) {
    const from = numbers.get(edge.from)
    const to = numbers.get(edge.to)
    if (!from || !to) continue
    if (count >= 50) {
      partial = true
      break
    }
    if (!append(from + ' → ' + to + ' (' + interactionOf(edge) + ')')) break
    count++
  }
  for (const link of links) if (!append(link)) break
  return { text: lines.join('\n'), partial }
}
