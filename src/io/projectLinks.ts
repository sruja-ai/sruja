import { isRecord } from '../model/guards.ts'
import type { Registry } from '../packs/registry.ts'
import { parseDrawingValue, type ImportedDiagram } from './parseDrawing.ts'

/** Bound the work of a single folder selection or project-check invocation. */
export const MAX_PROJECT_READS = 100
export const MAX_PROJECT_BYTES = 25 * 1024 * 1024

export type ProjectLink = {
  diagram: string
  block: string
  document: string
  documentId: string
  diagramId: string
}

export type ProjectDocument = {
  path: string
  documentId: string
  diagrams: ReadonlyMap<string, ImportedDiagram>
  links: readonly ProjectLink[]
}

// Paths are literal workspace keys. Adapters must also enforce their own access boundaries.
function projectPath(from: string, relative: string): string {
  const parts: string[] = []
  if (!relative.endsWith('.json') || relative.startsWith('/') || /[:\\?#\p{Cc}]/u.test(relative)) {
    throw new Error('expected a relative JSON path')
  }
  for (const part of [...from.split('/').slice(0, -1), ...relative.split('/')]) {
    if (!part || part === '.') continue
    if (part === '..') {
      if (!parts.length) throw new Error('path escapes the project root')
      parts.pop()
    } else parts.push(part)
  }
  return parts.join('/')
}

export const projectIdentifier = (value: unknown): value is string => typeof value === 'string' && !!value.trim() && !/\p{Cc}/u.test(value)

function linksOf(raw: unknown, diagrams: ProjectDocument['diagrams']): ProjectLink[] {
  if (raw === undefined) return []
  if (!Array.isArray(raw)) throw new Error('projectLinks must be an array')
  const blocks = new Map([...diagrams].map(([id, diagram]) => [id, new Map(diagram.model.nodes.map(node => [node.id, node]))]))
  const seen = new Set<string>()
  return raw.map((entry: unknown, i) => {
    const where = `projectLinks[${i}]`
    if (!isRecord(entry)) throw new Error(`${where}: expected a link`)
    const { diagram, block, document, documentId, diagramId } = entry
    if (!projectIdentifier(diagram) || !projectIdentifier(block) || !projectIdentifier(document) || !projectIdentifier(documentId) || !projectIdentifier(diagramId)) {
      throw new Error(`${where}: expected diagram, block, document, documentId and diagramId`)
    }
    const source = `${where}: ${diagram}/${block} → ${document}#${diagramId}`
    const node = blocks.get(diagram)?.get(block)
    if (!node) throw new Error(`${source}: unknown source block`)
    const key = JSON.stringify([diagram, block])
    if (node.opens !== undefined || seen.has(key)) throw new Error(`${source} already has a primary link`)
    seen.add(key)
    return { diagram, block, document, documentId, diagramId }
  })
}

/** One resolver per workspace snapshot. The reader supplies bounded JSON, never credentials or handles. */
export function projectResolver(read: (path: string) => Promise<unknown>, registry: Registry, options: { cacheFailures?: boolean } = {}) {
  const documents = new Map<string, Promise<ProjectDocument>>()
  const paths = new Map<string, string>()
  const ambiguous = new Set<string>()
  function requireUnique(document: ProjectDocument) {
    if (ambiguous.has(document.documentId)) throw new Error('duplicate documentId ' + document.documentId + '. Choose a folder with one copy.')
    return document
  }

  async function load(path: string): Promise<ProjectDocument> {
    const raw = await read(path)
    if (!isRecord(raw) || !projectIdentifier(raw.documentId)) throw new Error('missing documentId')
    if (raw.diagrams !== undefined && raw.nodes !== undefined) throw new Error('ambiguous file with both diagrams and nodes')
    const parsed = await parseDrawingValue(raw, registry)
    if (!parsed.ok) throw new Error(parsed.errors.join('; '))
    if (parsed.leftOut.length) throw new Error('unavailable packs: ' + parsed.leftOut.map(pack => pack.id).join(', '))
    if (parsed.warnings.length) throw new Error(parsed.warnings.join('; '))

    const diagrams = new Map<string, ImportedDiagram>()
    for (const item of [parsed, ...parsed.others]) {
      const id = raw.diagrams === undefined ? 'root' : item.id
      if (!projectIdentifier(id)) throw new Error('missing diagram ID')
      diagrams.set(id, { id, name: item.name, model: item.model, parent: item.parent, systemId: item.systemId })
    }
    const links = linksOf(raw.projectLinks, diagrams)
    const previous = paths.get(raw.documentId)
    if (previous && previous !== path) {
      ambiguous.add(raw.documentId)
      throw new Error(`duplicate documentId ${raw.documentId} also in ${previous}`)
    }
    paths.set(raw.documentId, path)
    return { path, documentId: raw.documentId, diagrams, links }
  }

  async function openPath(path: string): Promise<ProjectDocument> {
    const existing = documents.get(path)
    if (existing) return requireUnique(await existing)
    const pending = load(path)
    documents.set(path, pending)
    try {
      return await pending
    } catch (error) {
      if (!options.cacheFailures) documents.delete(path)
      throw error
    }
  }

  async function follow(source: ProjectDocument, link: ProjectLink) {
    requireUnique(source)
    const target = await openPath(projectPath(source.path, link.document))
    if (target.documentId !== link.documentId) throw new Error(`expected documentId ${link.documentId}, found ${target.documentId}`)
    const diagram = target.diagrams.get(link.diagramId)
    if (!diagram) throw new Error(`unknown diagram ID ${link.diagramId}`)
    return { target, diagram }
  }

  async function open(entry: string) {
    return openPath(projectPath('', entry))
  }

  return { open, follow, requireUnique }
}
