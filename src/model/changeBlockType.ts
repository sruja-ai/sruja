import { defaultsOfNode, fieldsOfNode } from '../packs/properties.ts'
import { paletteEntry } from '../packs/resolve.ts'
import type { PackManifest, PropField } from '../packs/types.ts'
import { freshConnectionProps } from './connectionDefaults.ts'
import { describeConnection, interactionOf, without } from './connections.ts'
import { evidenceAfterChange, OUTLINE_SOURCE } from './evidence.ts'
import { isGroup } from './groups.ts'
import { isNote } from './notes.ts'
import { isStandIn } from './standIn.ts'
import type { JsonValue, Model, ModelNode } from './types.ts'

export function supportsTypeChange(node: ModelNode, packs: readonly PackManifest[]): boolean {
  return !isGroup(node) && !isNote(node) && !isStandIn(node) && !!paletteEntry(packs, node.type)
}

/** Whether a field takes a stored value. A shared key can have a narrower range or different choices on another type. */
export function fieldAccepts(field: PropField, value: JsonValue): boolean {
  switch (field.type) {
    case 'number':
      if (value === null) return field.nullable === true
      return typeof value === 'number' && (field.step !== 1 || Number.isInteger(value))
        && value >= (field.min ?? -Infinity) && value <= (field.max ?? Infinity)
    case 'boolean': return typeof value === 'boolean'
    case 'text': return typeof value === 'string'
    case 'enum': return field.options.some(option => option.value === value)
    case 'multienum': return Array.isArray(value) && value.every(item => field.options.some(option => option.value === item))
  }
}

/** Preview and commit use the same conversion. Unknown extension data survives a disabled pack. */
export function planBlockTypeChange(model: Model, packs: readonly PackManifest[], id: string, type: string) {
  const node = model.nodes.find(candidate => candidate.id === id)
  if (!node || node.type === type || !supportsTypeChange(node, packs) || !supportsTypeChange({ ...node, type }, packs)) return null

  const previous = new Map(fieldsOfNode(packs, node.type).map(field => [field.key, field]))
  const next = new Map(fieldsOfNode(packs, type).map(field => [field.key, field]))
  const removed = Object.entries(node.props).flatMap(([key, value]) => {
    const field = next.get(key)
    return (field ? !fieldAccepts(field, value) : previous.has(key)) ? [key] : []
  })
  const oldDefaults = defaultsOfNode(packs, node.type)
  const newDefaults = defaultsOfNode(packs, type)
  // Evidence for an implicit value belongs to the old default.
  const obsolete = Object.keys(node.evidence ?? {}).filter(key => previous.has(key) && node.props[key] === undefined
    && JSON.stringify(oldDefaults[key]) !== JSON.stringify(newDefaults[key]))
  // Outline and Mermaid imports record the type guess under the empty key.
  // Other importers use that key for the block itself, so retain their provenance.
  const source = node.evidence?.['']
  const guessedType = source?.origin === 'inferred' && (source.tool === OUTLINE_SOURCE || source.tool === 'mermaid import')
  const typeKey = guessedType ? '' : 'type'
  const tool = source?.tool === OUTLINE_SOURCE || node.evidence?.type?.tool === OUTLINE_SOURCE ? OUTLINE_SOURCE : undefined
  const replacement: ModelNode = {
    ...node,
    type,
    props: without(node.props, removed),
    evidence: { ...evidenceAfterChange(node.evidence, [], [...removed, ...obsolete]), [typeKey]: { origin: 'human', ...(tool && { tool }) } },
  }
  const nodes = model.nodes.map(candidate => candidate === node ? replacement : candidate)
  const byId = new Map(nodes.map(candidate => [candidate.id, candidate]))
  const relationships = model.edges.flatMap(edge => {
    if (edge.from !== id && edge.to !== id) return []
    const tail = byId.get(edge.from)
    const head = byId.get(edge.to)
    if (!tail || !head) return []
    // A pack suggestion is advisory. Never rewrite an explicit interaction on an existing edge.
    const suggested = freshConnectionProps(packs, tail.type, head.type)
    return [{
      id: edge.id,
      description: describeConnection(edge, tail.name, head.name),
      differs: edge.props.interaction !== undefined && edge.props.interaction !== 'unspecified'
        && interactionOf(edge) !== interactionOf({ props: suggested }),
    }]
  })
  return { model: { ...model, nodes }, removed: removed.map(key => previous.get(key)?.label ?? key), relationships }
}
