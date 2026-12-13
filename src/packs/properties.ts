import { nothingTravels } from '../model/connections.ts'
import type { ModelEdge, Props } from '../model/types.ts'
import { isKindOf, lineage } from './resolve.ts'
import type { PackManifest, PropField, PropertyExtension } from './types.ts'

/*
 * Which properties a block or a connection has, and what each one is when nothing is stored.
 * Switching a pack on never edits existing blocks: the rules and the forms read every field as
 * "what is stored, or else its default".
 */

/** Every property of a block type: its own, those of the block it extends, and what packs add to it. */
export function fieldsOfNode(packs: readonly PackManifest[], type: string): PropField[] {
  const own = lineage(packs, type).flatMap((entry) => entry.props)
  const added = packs.flatMap((pack) => extensionsForNode(packs, pack, type).flatMap((extension) => extension.props))
  return uniqueFields([...own, ...added])
}

/** Every property of a connection: the ones the packs define for connections, and what they add to every connection. */
export function fieldsOfEdge(packs: readonly PackManifest[]): PropField[] {
  const own = packs.flatMap((pack) => pack.edges?.props ?? [])
  const added = packs.flatMap((pack) => extensionsForEdge(pack).flatMap((extension) => extension.props))
  return uniqueFields([...own, ...added])
}

/** What the properties of a block are when nothing is stored. */
export function defaultsOfNode(packs: readonly PackManifest[], type: string): Props {
  // The defaults written on fields go in first, so a block type's own defaults can differ from them.
  const fromFields = Object.fromEntries(fieldsOfNode(packs, type).flatMap((field) => (field.default !== undefined ? [[field.key, field.default]] : [])))
  // A block's own defaults win over those of the block it extends.
  const fromPalette = Object.assign({}, ...lineage(packs, type).toReversed().map((entry) => entry.defaults))
  return { ...fromFields, ...fromPalette }
}

/** What the properties of a connection are when nothing is stored. */
export function defaultsOfEdge(packs: readonly PackManifest[]): Props {
  const fromFields = Object.fromEntries(fieldsOfEdge(packs).flatMap((field) => (field.default !== undefined ? [[field.key, field.default]] : [])))
  return { ...fromFields, ...Object.assign({}, ...packs.map((pack) => pack.edges?.defaults ?? {})) }
}

/** One titled group of properties in the inspector. */
export type PropertySection = { packId: string; title: string; fields: readonly PropField[]; notice?: string }

/** The form of a block type: its own properties, then one section for each pack that adds to it. */
export function sectionsOfNode(packs: readonly PackManifest[], type: string): PropertySection[] {
  const own = lineage(packs, type).flatMap((entry) => entry.props)
  const added = packs.map((pack) => ({ pack, fields: extensionsForNode(packs, pack, type).flatMap((extension) => extension.props) }))
  return sections(own, 'Properties', added)
}

/**
 * What a line that nothing travels along is not offered. There is no call on it to time out, to try again or to break
 * on, nothing to say is safe to repeat, and no way for it to be carried. What a pack adds to every connection stays.
 */
const NOT_WHEN_NOTHING_TRAVELS = new Set(['protocol', 'timeoutMs', 'retries', 'circuitBreaker', 'idempotent'])

/**
 * The form of a connection: what it does and how it is made, then one section for each pack that adds to it. For one
 * line in particular, a line that nothing travels along is offered only what it does.
 */
export function sectionsOfEdge(packs: readonly PackManifest[], edge?: Pick<ModelEdge, 'props'>): PropertySection[] {
  const own = packs.flatMap((pack) => pack.edges?.props ?? [])
  const added = packs.map((pack) => ({ pack, fields: extensionsForEdge(pack).flatMap((extension) => extension.props) }))
  const whole = sections(own, 'What the connection does', added)
  if (edge === undefined || !nothingTravels(edge)) return whole
  return whole
    .map((section) => ({ ...section, fields: section.fields.filter((field) => !NOT_WHEN_NOTHING_TRAVELS.has(field.key)) }))
    .filter((section) => section.fields.length > 0 || section.notice !== undefined)
}

/**
 * The sections of a form. A property is shown once, where it is first defined, so a pack cannot
 * quietly put a second control for a core property on the form.
 */
function sections(
  own: readonly PropField[],
  title: string,
  added: readonly { pack: PackManifest; fields: readonly PropField[] }[],
): PropertySection[] {
  const shown = new Set<string>()
  const notShownYet = (fields: readonly PropField[]) =>
    fields.filter((field) => {
      if (shown.has(field.key)) return false
      shown.add(field.key)
      return true
    })

  const result: PropertySection[] = []
  const ownFields = notShownYet(own)
  if (ownFields.length > 0) result.push({ packId: 'core', title, fields: ownFields })
  for (const { pack, fields } of added) {
    const fresh = notShownYet(fields)
    if (fresh.length === 0) continue
    const section: PropertySection = { packId: pack.id, title: pack.name, fields: fresh }
    if (pack.notice) section.notice = pack.notice
    result.push(section)
  }
  return result
}

function extensionsForNode(packs: readonly PackManifest[], pack: PackManifest, type: string): PropertyExtension[] {
  return (pack.propertyExtensions ?? []).filter((extension) => extension.targets.includes('node') || extension.targets.some((target) => isKindOf(packs, type, target)))
}

function extensionsForEdge(pack: PackManifest): PropertyExtension[] {
  return (pack.propertyExtensions ?? []).filter((extension) => extension.targets.includes('edge'))
}

/** A property keeps the first definition it is given, so a pack cannot quietly change what a core property means. */
function uniqueFields(fields: readonly PropField[]): PropField[] {
  const seen = new Set<string>()
  return fields.filter((field) => {
    if (seen.has(field.key)) return false
    seen.add(field.key)
    return true
  })
}
