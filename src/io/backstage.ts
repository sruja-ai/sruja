import { parseYamlDocuments } from './deployed/yaml.ts'
import { normalizeResourceName } from './deployed/resourceName.ts'
import { safeHref } from '../model/about.ts'
import type { BlockAbout, Model, ModelNode } from '../model/types.ts'

/*
 * Owners and links from a Backstage catalog-info.yaml (roadmap #178): a local file, read here, that
 * fills the About fields of the blocks its components map to. Backstage stays authoritative for the
 * values it brings, the local ones stay until they are confirmed away, and nothing is fetched from
 * anywhere — the catalog is read, not consulted.
 */

/** One component of the catalog, with what this app recognises of it. */
export type BackstageComponent = {
  /** The metadata.name, with the namespace before it when one is given. */
  name: string
  /** The spec.owner, with the `group:`/`user:` kind prefix taken off. */
  owner?: string
  /** The links the catalog recognises: a repository from the project slug, and titled links. */
  links: Partial<BlockAbout>
  /** Everything else the component carries, so the reader knows what was left out and why. */
  unsupported: string[]
}

export type BackstageResult = { ok: true; components: BackstageComponent[] } | { ok: false; error: string }

const asRecord = (value: unknown): Record<string, unknown> | undefined => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined)
const asText = (value: unknown): string | undefined => (typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined)

/** Reads a catalog-info.yaml's text: every `kind: Component` document, with what this app recognises. */
export function readBackstageCatalog(text: string): BackstageResult {
  let documents: unknown[]
  try {
    documents = parseYamlDocuments(text)
  } catch (error) {
    return { ok: false, error: `The catalog could not be read as YAML: ${(error as Error).message}` }
  }
  const components: BackstageComponent[] = []
  for (const document of documents) {
    const record = asRecord(document)
    if (!record) continue
    if (record.kind !== 'Component') continue
    const metadata = asRecord(record.metadata)
    const spec = asRecord(record.spec)
    const rawName = asText(metadata?.name)
    if (rawName === undefined) continue
    const namespace = asText(metadata?.namespace)
    const name = namespace !== undefined ? `${namespace}/${rawName}` : rawName

    const unsupported: string[] = []
    const links: Partial<BlockAbout> = {}
    const annotations = asRecord(metadata?.annotations)
    const slug = asText(annotations?.['github.com/project-slug'])
    if (slug !== undefined) links.repository = `https://github.com/${slug}`
    for (const key of Object.keys(annotations ?? {})) {
      if (key === 'github.com/project-slug' || key === 'backstage.io/techdocs-ref') continue
      unsupported.push(`annotation ${key} is not carried`)
    }
    const catalogLinks = Array.isArray(metadata?.links) ? (metadata?.links as unknown[]) : []
    for (const one of catalogLinks) {
      const link = asRecord(one)
      const url = asText(link?.url)
      const title = asText(link?.title) ?? ''
      if (url === undefined || safeHref(url) === null) {
        unsupported.push(`link "${title || url || '?'}" would not open, so it is left out`)
        continue
      }
      const lower = title.toLowerCase()
      if (lower.includes('dashboard')) links.dashboard = url
      else if (lower.includes('runbook')) links.runbook = url
      else if (lower.includes('doc')) links.docs = url
      else unsupported.push(`link "${title}" is not named as a dashboard, runbook or docs`)
    }
    if (asText(annotations?.['backstage.io/techdocs-ref']) !== undefined && links.docs === undefined) {
      unsupported.push('techdocs-ref points at a folder, not a link a browser opens')
    }
    const rawOwner = asText(spec?.owner)
    const owner = rawOwner !== undefined ? rawOwner.replace(/^(group|user):/, '') : undefined
    for (const key of Object.keys(spec ?? {})) if (key !== 'owner') unsupported.push(`spec.${key} is not carried`)

    components.push({ name, ...(owner !== undefined ? { owner } : {}), links, unsupported })
  }
  if (components.length === 0) return { ok: false, error: 'No component was found in the file: a catalog names each one with `kind: Component`.' }
  return { ok: true, components }
}

/** What a component would fill and what it would overwrite, against one block. */
export function backstageConflicts(component: BackstageComponent, block: ModelNode): { field: keyof BlockAbout; imported: string; local: string }[] {
  const conflicts: { field: keyof BlockAbout; imported: string; local: string }[] = []
  const values: Partial<BlockAbout> = { ...(component.owner !== undefined ? { owner: component.owner } : {}), ...component.links }
  for (const [field, imported] of Object.entries(values) as [keyof BlockAbout, string][]) {
    const local = block.about?.[field]
    if (local !== undefined && local !== imported) conflicts.push({ field, imported, local })
  }
  return conflicts
}

/** The block a component maps to, by the names they share; undefined when none does. */
export function blockForComponent(component: BackstageComponent, modelLike: Model): ModelNode | undefined {
  const wanted = normalizeResourceName(component.name.split('/').at(-1) ?? component.name)
  if (wanted === '') return undefined
  return (
    modelLike.nodes.find((node) => normalizeResourceName(node.name) === wanted) ??
    modelLike.nodes.find((node) => {
      const nodeNormalized = normalizeResourceName(node.name)
      return nodeNormalized !== '' && (nodeNormalized.includes(wanted) || wanted.includes(nodeNormalized))
    })
  )
}

/** What one component maps to here: the block, and the conflicts a yes would have to settle. */
export function matchBackstage(component: BackstageComponent, modelLike: Model): { blockId?: string; conflicts: { field: keyof BlockAbout; imported: string; local: string }[] } {
  const block = blockForComponent(component, modelLike)
  if (!block) return { conflicts: [] }
  return { blockId: block.id, conflicts: backstageConflicts(component, block) }
}

/** One chosen fill: which component, onto which block, and which fields of its About. */
export type BackstageSelection = { component: BackstageComponent; blockId: string; fields: (keyof BlockAbout)[] }

/** Applies the selections in one pure model transition (one undo step). A repeat of the same import changes nothing. */
export function applyBackstage(modelLike: Model, selections: readonly BackstageSelection[]): Model {
  let next = modelLike
  for (const selection of selections) {
    const block = next.nodes.find((one) => one.id === selection.blockId)
    if (!block) continue
    const values: Partial<BlockAbout> = { ...(selection.component.owner !== undefined ? { owner: selection.component.owner } : {}), ...selection.component.links }
    const patch: Partial<BlockAbout> = {}
    for (const field of selection.fields) {
      const value = values[field]
      if (value === undefined) continue
      // What the block already carries and would not change is no work, so a repeat import is one too.
      if (block.about?.[field] === value) continue
      patch[field] = value
    }
    if (Object.keys(patch).length === 0) continue
    const updated = { ...next, nodes: next.nodes.map((one) => (one.id === selection.blockId ? { ...one, about: { ...one.about, ...patch } } : one)) }
    // Keep the key-shape the same helper the inspector uses would leave: nothing empty is stored.
    const cleaned = updated.nodes.map((one) => {
      if (one.about === undefined) return one
      const { about, ...rest } = one
      const kept = Object.fromEntries(Object.entries(about).filter(([, value]) => value !== undefined && value !== ''))
      return Object.keys(kept).length > 0 ? { ...rest, about: kept as BlockAbout } : rest
    })
    next = { ...updated, nodes: cleaned }
  }
  return next === modelLike ? modelLike : next
}

export type BackstagePreviewChoices = Record<string, boolean>

/**
 * Gathers the selections a person confirmed in the preview (roadmap #178): a field is in when its box
 * is ticked and out when it is unticked; an untouched box means yes for a field the block does not
 * carry and no for a conflict, so overwriting something local is always an explicit act.
 */
export function collectSelections(result: BackstageResult, modelLike: Model, chosen: BackstagePreviewChoices = {}): BackstageSelection[] {
  if (!result.ok) return []
  const selections: BackstageSelection[] = []
  for (const component of result.components) {
    const block = blockForComponent(component, modelLike)
    if (!block) continue
    const values: Partial<BlockAbout> = { ...(component.owner !== undefined ? { owner: component.owner } : {}), ...component.links }
    const conflicts = new Set(backstageConflicts(component, block).map((one) => one.field))
    const keyFor = (field: keyof BlockAbout) => `${component.name}:${field}`
    const fields = (Object.keys(values) as (keyof BlockAbout)[])
      .filter((field) => {
        const chosenValue = chosen[keyFor(field)]
        return chosenValue === undefined ? !conflicts.has(field) : chosenValue
      })
    if (fields.length > 0) selections.push({ component, blockId: block.id, fields })
  }
  return selections
}
