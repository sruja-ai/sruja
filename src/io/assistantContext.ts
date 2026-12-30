import { safeLabel } from './assistantLabel.ts'
import { interactionOf } from '../model/connections.ts'
import { readExternalUrl } from '../model/externalLinks.ts'
import type { Model } from '../model/types.ts'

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

/** Return exactly what the user can inspect before sending. Never expand a selection to its neighbours. */
export function assistantContext(model: Model, selectedIds: string[], scope: 'none' | 'selection' | 'diagram', references: boolean) {
  const selected = new Set(selectedIds)
  if (scope !== 'diagram' && (scope !== 'selection' || !selected.size)) return { text: '', partial: false }
  const numbers = new Map<string, number>()
  const lines: string[] = []
  const links: string[] = []
  let partial = false
  let length = 0
  function append(line: string) {
    if (length + line.length > MAX_TEXT) {
      partial = true
      return false
    }
    lines.push(line)
    length += line.length + 1
    return true
  }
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
    if (!append(number + '. ' + name + ' (' + type + ')')) break
    numbers.set(node.id, number)
    if (node.name.length > 120 || node.type.length > 80) partial = true
    if (!references) continue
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
