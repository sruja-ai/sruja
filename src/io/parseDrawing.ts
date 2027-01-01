import { isRecord, isText } from '../model/guards.ts'
import type { ResourceMatchConflict } from '../model/resourceMatches.ts'
import type { Model } from '../model/types.ts'
import { parseModel } from '../model/validate.ts'
import type { ParseOptions, ParseResult } from '../model/validate.ts'
import { besidesCore, packRefsOf } from '../packs/registry.ts'
import type { LeftOut, Registry } from '../packs/registry.ts'
import { emptyModel } from '../model/defaults.ts'
import type { SystemRecord } from './storage.ts'

/** One diagram read from a file or link, with the ids it has there. */
export type ImportedDiagram = {
  id: string
  name: string
  model: Model
  systemId?: string
  parent?: { diagramId: string; blockId: string } | null
  resourceMatchConflicts?: readonly ResourceMatchConflict[]
}

/**
 * `id` and `name` are what the main diagram had in its file, and `others` are the diagrams saved
 * beside it, which blocks in it open, each as it had them. A file of one diagram says neither: the
 * diagram is named after the file. `warnings` say what was left out of a diagram for it to hold
 * together; `leftOut` names packs that cannot be used here. `resourceMatchConflicts` holds the resource
 * confirmations of one diagram that contradicted each other and were left out of its model.
 */
export type ImportResult =
  | {
      ok: true
      id: string
      name: string
      model: Model
      systemId?: string
      parent?: { diagramId: string; blockId: string } | null
      resourceMatchConflicts?: readonly ResourceMatchConflict[]
      others: ImportedDiagram[]
      /** The systems the file was written with. A file from before systems has none, and its tree is read from the opens links between its diagrams. */
      systems?: SystemRecord[]
      leftOut: LeftOut[]
      warnings: string[]
    }
  | { ok: false; errors: string[] }

/** How a file or link is read. `keepExtraBlockTypes` is for links, whose reader has no file to correct. */
export type DrawingOptions = Pick<ParseOptions, 'keepExtraBlockTypes'>

/**
 * Reads the text of a .json file as a diagram. A bad file comes back as problems, never as a
 * half-loaded diagram. The file says which packs it was drawn with, so those are the packs it is
 * checked against; a listed pack that cannot be used here is reported rather than refused, and so is
 * a connection or a group that names something the file does not have.
 *
 * A file can hold several diagrams, when blocks in one of them open another. They are read all
 * together or not at all, so a link never arrives pointing at nothing because its diagram was left out.
 */
export async function parseDrawing(text: string, registry: Registry, options?: DrawingOptions): Promise<ImportResult> {
  if (text.trim() === '') return { ok: false, errors: ['This file is empty.'] }

  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return { ok: false, errors: ['This file is not valid JSON.'] }
  }

  return parseDrawingValue(parsed, registry, options)
}

/** The CLI checks input limits before calling this shared model and bundle parser. */
export async function parseDrawingValue(parsed: unknown, registry: Registry, options?: DrawingOptions): Promise<ImportResult> {
  if (isRecord(parsed) && parsed.diagrams !== undefined && !Array.isArray(parsed.nodes)) {
    return Array.isArray(parsed.diagrams) ? importBundle(parsed.diagrams, registry, parsed, options) : { ok: false, errors: ['diagrams: must be array'] }
  }

  const listed = packRefsOf(parsed)
  // The bundled packs are fetched only when the file uses one besides core, which is always on.
  if (besidesCore(listed).length > 0) await registry.whenLoaded()
  const active = registry.activeFor(listed)
  const result = await parseModel(parsed, active.packs, options)

  if (!result.ok) return result
  return { ok: true, id: '', name: '', model: result.model, ...conflictsOf(result), others: [], leftOut: active.leftOut, warnings: result.warnings }
}

function conflictsOf({ resourceMatchIssues }: Extract<ParseResult, { ok: true }>): Pick<ImportedDiagram, 'resourceMatchConflicts'> {
  return resourceMatchIssues?.conflicts.length ? { resourceMatchConflicts: resourceMatchIssues.conflicts } : {}
}

/** Reads the diagrams of a file that holds several. The first is the one the file is about; the rest are saved beside it. A file written with systems carries them and each diagram's place in its system; one from before systems carries neither, and the tree is read from the opens links later. */
async function importBundle(entries: unknown[], registry: Registry, whole?: Record<string, unknown>, options?: DrawingOptions): Promise<ImportResult> {
  if (entries.length === 0) return { ok: false, errors: ['This file holds no diagram.'] }
  const systems = systemsOf(whole)

  const listed = entries.flatMap((entry) => (isRecord(entry) ? packRefsOf(entry.model) : []))
  if (besidesCore(listed).length > 0) await registry.whenLoaded()

  const diagrams: ImportedDiagram[] = []
  const warnings: string[] = []
  const leftOut: LeftOut[] = []
  for (const [at, entry] of entries.entries()) {
    const where = `diagrams[${at}]`
    if (!isRecord(entry) || !isRecord(entry.model)) return { ok: false, errors: [`${where}: has no diagram in it, so nothing was opened`] }
    if (!isText(entry.id) || !isText(entry.name)) return { ok: false, errors: [`${where}: needs an id and a name of its own, so nothing was opened`] }
    // Blocks open a diagram by its id, so two with the same one could not be told apart.
    if (diagrams.some((own) => own.id === entry.id)) return { ok: false, errors: [`${where}: repeats the id "${entry.id}"`] }

    const active = registry.activeFor(packRefsOf(entry.model))
    const result = await parseModel(entry.model, active.packs, { ...options, around: () => 'defer' })
    // One diagram that does not hold together means none is opened, so the links between them stay whole.
    if (!result.ok) return { ok: false, errors: result.errors.map((error) => `${entry.name}: ${error}`) }
    // What was left out of a diagram beside the main one is said with its name, so it is known where to look.
    // One at a time: a file can have more of them than one call takes arguments.
    for (const warning of result.warnings) warnings.push(at === 0 ? warning : `${entry.name}: ${warning}`)
    for (const item of active.leftOut) if (!leftOut.some((own) => own.id === item.id)) leftOut.push(item)
    diagrams.push({
      id: entry.id,
      name: entry.name,
      model: result.model,
      ...conflictsOf(result),
      ...(typeof entry.systemId === 'string' && entry.systemId !== '' ? { systemId: entry.systemId } : {}),
      ...(isRecord(entry.parent) && typeof entry.parent.diagramId === 'string' && typeof entry.parent.blockId === 'string'
        ? { parent: { diagramId: entry.parent.diagramId, blockId: entry.parent.blockId } }
        : {}),
    })
  }

  // Validate steps that belong to other diagrams now that every diagram in the bundle is parsed.
  // parseModel has already loaded the flow reader. Keep it out of the editor startup graph.
  const { resolveFlowDiagrams } = await import('../model/flowsRead.ts')
  const byId = new Map(diagrams.map((diagram) => [diagram.id, diagram.model]))
  const resolved = diagrams.map((diagram, at) => {
    const stepWarnings: string[] = []
    const model = resolveFlowDiagrams(diagram.model, (id) => byId.get(id), stepWarnings)
    warnings.push(...(at === 0 ? stepWarnings : stepWarnings.map((warning) => `${diagram.name}: ${warning}`)))
    return { ...diagram, model }
  })

  const [main, ...others] = resolved
  return {
    ok: true,
    id: resolved[0]?.id ?? '',
    name: resolved[0]?.name ?? '',
    model: main?.model ?? emptyModel(),
    ...(main?.systemId !== undefined ? { systemId: main.systemId } : {}),
    ...(main?.parent ? { parent: main.parent } : {}),
    ...(main?.resourceMatchConflicts ? { resourceMatchConflicts: main.resourceMatchConflicts } : {}),
    others,
    ...(systems.length > 0 ? { systems } : {}),
    leftOut,
    warnings,
  }
}

/** The systems a file was written with, read without trusting the list to be well-formed. */
function systemsOf(whole: Record<string, unknown> | undefined): SystemRecord[] {
  const listed = whole?.systems
  if (!Array.isArray(listed)) return []
  return listed.flatMap((one) => {
    if (typeof one !== 'object' || one === null) return []
    const record = one as { id?: unknown; name?: unknown; rootDiagramId?: unknown; createdAt?: unknown; updatedAt?: unknown; lastOpenedDiagramId?: unknown }
    if (typeof record.id !== 'string' || typeof record.name !== 'string' || typeof record.rootDiagramId !== 'string') return []
    return [
      {
        id: record.id,
        name: record.name,
        rootDiagramId: record.rootDiagramId,
        createdAt: typeof record.createdAt === 'string' ? record.createdAt : '',
        updatedAt: typeof record.updatedAt === 'string' ? record.updatedAt : '',
        ...(typeof record.lastOpenedDiagramId === 'string' ? { lastOpenedDiagramId: record.lastOpenedDiagramId } : {}),
      },
    ]
  })
}
