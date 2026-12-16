import { isBag as isRecord, isText } from '../model/guards.ts'
import { resolveFlowDiagrams } from '../model/flows.ts'
import type { Model, PackRef } from '../model/types.ts'
import { parseModel } from '../model/validate.ts'
import { besidesCore, packRegistry } from '../packs/registry.ts'
import type { LeftOut, Registry } from '../packs/registry.ts'
import { emptyModel } from '../model/defaults.ts'
import type { StoredDiagram, SystemRecord } from './storage.ts'
import { useUi } from '../state/ui.ts'

/**
 * `id` and `name` are what the main diagram had in its file, and `others` are the diagrams saved
 * beside it, which blocks in it open, each as it had them. A file of one diagram says neither: the
 * diagram is named after the file. `warnings` say what was left out of a diagram for it to hold
 * together; `leftOut` names packs that cannot be used here.
 */
export type ImportResult =
  | {
      ok: true
      id: string
      name: string
      model: Model
      systemId?: string
      others: { id: string; name: string; model: Model; systemId?: string; parent?: { diagramId: string; blockId: string } | null }[]
      /** The systems the file was written with. A file from before systems has none, and its tree is read from the opens links between its diagrams. */
      systems?: SystemRecord[]
      leftOut: LeftOut[]
      warnings: string[]
    }
  | { ok: false; errors: string[] }

/**
 * Reads the text of a .json file as a diagram. A bad file comes back as problems, never as a
 * half-loaded diagram. The file says which packs it was drawn with, so those are the packs it is
 * checked against; a listed pack that cannot be used here is reported rather than refused, and so is
 * a connection or a group that names something the file does not have.
 *
 * A file can hold several diagrams, when blocks in one of them open another. They are read all
 * together or not at all, so a link never arrives pointing at nothing because its diagram was left out.
 */
export async function importDiagram(text: string, registry: Registry = packRegistry): Promise<ImportResult> {
  if (text.trim() === '') return { ok: false, errors: ['This file is empty.'] }

  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return { ok: false, errors: ['This file is not valid JSON.'] }
  }

  if (isRecord(parsed) && parsed.diagrams !== undefined && !Array.isArray(parsed.nodes)) {
    return Array.isArray(parsed.diagrams) ? importBundle(parsed.diagrams, registry, parsed) : { ok: false, errors: ['diagrams: must be array'] }
  }

  const listed = packRefsOf(parsed)
  // The bundled packs are fetched only when the file uses one besides core, which is always on.
  if (besidesCore(listed).length > 0) await registry.whenLoaded()
  const active = registry.activeFor(listed)
  const result = await parseModel(parsed, active.packs)

  return result.ok ? { ok: true, id: '', name: '', model: result.model, others: [], leftOut: active.leftOut, warnings: result.warnings } : result
}

/** Reads the diagrams of a file that holds several. The first is the one the file is about; the rest are saved beside it. A file written with systems carries them and each diagram's place in its system; one from before systems carries neither, and the tree is read from the opens links later. */
async function importBundle(entries: unknown[], registry: Registry, whole?: Record<string, unknown>): Promise<ImportResult> {
  if (entries.length === 0) return { ok: false, errors: ['This file holds no diagram.'] }
  const systems = systemsOf(whole)

  const listed = entries.flatMap((entry) => (isRecord(entry) ? packRefsOf(entry.model) : []))
  if (besidesCore(listed).length > 0) await registry.whenLoaded()

  const diagrams: { id: string; name: string; model: Model }[] = []
  const warnings: string[] = []
  const leftOut: LeftOut[] = []
  for (const [at, entry] of entries.entries()) {
    const where = `diagrams[${at}]`
    if (!isRecord(entry) || !isRecord(entry.model)) return { ok: false, errors: [`${where}: has no diagram in it, so nothing was opened`] }
    if (!isText(entry.id) || !isText(entry.name)) return { ok: false, errors: [`${where}: needs an id and a name of its own, so nothing was opened`] }
    // Blocks open a diagram by its id, so two with the same one could not be told apart.
    if (diagrams.some((own) => own.id === entry.id)) return { ok: false, errors: [`${where}: repeats the id "${entry.id}"`] }

    const active = registry.activeFor(packRefsOf(entry.model))
    const result = await parseModel(entry.model, active.packs, { around: () => 'defer' })
    // One diagram that does not hold together means none is opened, so the links between them stay whole.
    if (!result.ok) return { ok: false, errors: result.errors.map((error) => `${entry.name}: ${error}`) }
    // What was left out of a diagram beside the main one is said with its name, so it is known where to look.
    warnings.push(...(at === 0 ? result.warnings : result.warnings.map((warning) => `${entry.name}: ${warning}`)))
    for (const item of active.leftOut) if (!leftOut.some((own) => own.id === item.id)) leftOut.push(item)
    diagrams.push({
      id: entry.id,
      name: entry.name,
      model: result.model,
      ...(typeof entry.systemId === 'string' && entry.systemId !== '' ? { systemId: entry.systemId } : {}),
      ...(isRecord(entry.parent) && typeof entry.parent.diagramId === 'string' && typeof entry.parent.blockId === 'string'
        ? { parent: { diagramId: entry.parent.diagramId, blockId: entry.parent.blockId } }
        : {}),
    })
  }

  // Validate steps that belong to other diagrams now that every diagram in the bundle is parsed.
  const byId = new Map(diagrams.map((diagram) => [diagram.id, diagram.model]))
  const resolved = diagrams.map((diagram, at) => {
    const stepWarnings: string[] = []
    const model = resolveFlowDiagrams(diagram.model, (id) => byId.get(id), stepWarnings)
    warnings.push(...(at === 0 ? stepWarnings : stepWarnings.map((warning) => `${diagram.name}: ${warning}`)))
    return { ...diagram, model }
  })

  const [main, ...others] = resolved as ({ id: string; name: string; model: Model; systemId?: string; parent?: { diagramId: string; blockId: string } | null })[]
  return {
    ok: true,
    id: resolved[0]?.id ?? '',
    name: resolved[0]?.name ?? '',
    model: main?.model ?? emptyModel(),
    ...(main?.systemId !== undefined ? { systemId: main.systemId } : {}),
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

/** Tells what a file named that is not in the diagram, so what is missing from the canvas is no surprise. */
export function tellLeftOut(source: string, warnings: readonly string[]): void {
  if (warnings.length === 0) return
  const one = warnings.length === 1
  // A toast is only so tall: three lines fit, and the rest are counted.
  const shown = warnings.slice(0, 3)
  const rest = warnings.length - shown.length
  useUi.getState().toast('info', `"${source}" names ${warnings.length} ${one ? 'thing that is' : 'things that are'} not in the diagram, so ${one ? 'it was' : 'they were'} ignored.`, {
    detail: [...shown, ...(rest > 0 ? [`… and ${rest} more.`] : [])].join('\n'),
  })
}

/** The packs a diagram says it was drawn with, read without trusting the list to be well-formed. */
export function packRefsOf(diagram: unknown): PackRef[] {
  const listed = (diagram as { packs?: unknown } | null)?.packs
  if (!Array.isArray(listed)) return []

  return listed.flatMap((entry) => {
    if (typeof entry !== 'object' || entry === null) return []
    const { id, version } = entry as { id?: unknown; version?: unknown }
    if (typeof id !== 'string') return []
    return [typeof version === 'string' ? { id, version } : { id }]
  })
}

/** The name of a downloaded diagram: its name made safe for a file name, or else the moment it was made. */
export function diagramFilename(name?: string, date: Date = new Date()): string {
  return `${fileStem(name, date)}.json`
}

/** The part of a file's name before the dot: the diagram's name, made safe, or else a date and time. */
export function fileStem(name?: string, date: Date = new Date()): string {
  const slug = name
    ?.trim()
    .toLowerCase()
    // Letters and digits of any script, with spaces as dashes; nothing else.
    .replace(/[^\p{L}\p{N} -]+/gu, '')
    .replace(/ +/g, '-')
    .replace(/^-+|-+$/g, '')
  if (slug) return slug

  const two = (n: number) => String(n).padStart(2, '0')
  return `diagram-${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}-${two(date.getHours())}${two(date.getMinutes())}`
}

/** Offers a file to be saved, under the name given. */
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.append(link)
  link.click()
  link.remove()
  // The file has been handed over by now; keeping the address would keep the file in memory.
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** Offers the diagram as a pretty-printed .json file. */
export function downloadDiagram(model: Model, name?: string): void {
  downloadBlob(new Blob([`${JSON.stringify(model, null, 2)}\n`], { type: 'application/json' }), diagramFilename(name))
}

/**
 * The text of a file holding these diagrams. One is written on its own, as it always was, so every
 * reader of the file still knows it. Several, which happens when blocks in one open another, are
 * written together with their names, so the links between them survive the file.
 */
export function bundleText(diagrams: readonly StoredDiagram[], systems: readonly SystemRecord[] = []): string {
  const [only] = diagrams
  if (diagrams.length === 1 && only) return `${JSON.stringify(only.model, null, 2)}\n`
  return `${JSON.stringify(
    {
      version: 2,
      systems,
      diagrams: diagrams.map(({ id, name, systemId, parent, model }) => ({ id, name, systemId, parent, model })),
    },
    null,
    2,
  )}\n`
}

/** Offers the diagram, with every diagram its blocks open, as a .json file. */
export function downloadDiagrams(diagrams: readonly StoredDiagram[], name?: string, systems: readonly SystemRecord[] = []): void {
  downloadBlob(new Blob([bundleText(diagrams, systems)], { type: 'application/json' }), diagramFilename(name))
}
