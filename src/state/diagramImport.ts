import { removeDiagram, reidentified, storedDiagram, uniqueDiagramName, upsertDiagram } from '../io/diagrams.ts'
import { importDiagram, tellLeftOut, tellOverBlockLimit } from '../io/importExport.ts'
import type { ImportResult } from '../io/importExport.ts'
import type { ImportedDiagram } from '../io/parseDrawing.ts'
import { resolveOpens } from '../io/migrate.ts'
import { describeLeftOut } from '../packs/registry.ts'
import { DEFAULT_VIEWPORT, newDiagramId } from '../io/storage.ts'
import { uniqueNameInSystem } from '../io/systems.ts'
import type { Saved, StoredDiagram, SystemRecord } from '../io/storage.ts'
import { plural } from '../model/summary.ts'
import { hasDiagramLink } from './diagramLink.ts'
import { tellOverlapping } from './overlaps.ts'
import { useResourceMatchConflicts } from './resourceMatchConflicts.ts'
import { useDiagram } from './store.ts'
import { useUi } from './ui.ts'
import { tellNotOpened } from './watchForInput.ts'
import { read, write } from './diagrams.ts'
import type { DiagramsContext } from './diagrams.ts'

/*
 * Opening what came in from outside: a file of one diagram, a file of several whose blocks open one
 * another, and the words said once something is on screen. The ids a file gave its diagrams are mapped
 * to the ones this browser gave them, kept with the preferences. The reads and writes of the kept
 * diagrams, and the putting of a diagram on screen, are the store's shared machinery (diagrams.ts).
 */

/** The button of the top bar that opens the Library, where a file is chosen again after one was refused. */
const LIBRARY_BUTTON = '.topbar__home, .topbar__diagram[aria-haspopup="dialog"]'

/**
 * Ids a file gave its diagrams, mapped to the new ones this browser gave them when the file was
 * opened. A link to here names the file's id; opening it maps that to what is kept here. Kept with
 * the preferences, so a reload or another file does not leave the map behind.
 */
let fileIds = new Map<string, string>()
/** Each imported local diagram id mapped back to its original file id, kept per copy across re-imports. */
let sourceIds = new Map<string, string>()
/** The systems a file named, mapped to the ids this browser gave them, kept with the same preferences. */
let systemIds = new Map<string, string>()
/** The maps as they will be stored with the next save, without changing module state yet. */
function savedWithIds(
  saved: Saved,
  files: ReadonlyMap<string, string>,
  systems: ReadonlyMap<string, string>,
  sources: ReadonlyMap<string, string>,
): Saved {
  return {
    ...saved,
    prefs: {
      ...saved.prefs,
      fileIds: Object.fromEntries(files),
      sourceIds: Object.fromEntries(sources),
      systemIds: Object.fromEntries(systems),
    },
  }
}
function rememberFileIds(map: ReadonlyMap<string, string>, sources: ReadonlyMap<string, string>): void {
  const next = new Map(map)
  const nextSources = new Map(sources)
  if (!write(savedWithIds(read(), next, systemIds, nextSources))) return
  fileIds = next
  sourceIds = nextSources
}
/** Brings the file-id, source-id and system-id maps back after a reload. */
export function adoptFileIds(saved: Saved): void {
  const kept = saved.prefs?.fileIds
  fileIds = new Map(Object.entries(kept ?? {}))
  sourceIds = new Map(Object.entries(saved.prefs?.sourceIds ?? {}))
  // Older saves only recorded the latest copy per file. Keep its source before a reimport replaces it.
  for (const [fileId, localId] of fileIds) {
    if (!sourceIds.has(localId)) sourceIds.set(localId, fileId)
  }
  systemIds = new Map(Object.entries(saved.prefs?.systemIds ?? {}))
}
/** The system here that the file a link came from named, when one is known. */
export function localSystemOf(fileSystemId: string): string | undefined {
  return systemIds.get(fileSystemId)
}
/** The id a diagram has in the file it was opened from, or the id it has here when nothing is known. */
export function fileIdOf(id: string): string {
  const recorded = sourceIds.get(id)
  if (recorded !== undefined) return recorded
  for (const [fileId, localId] of fileIds) if (localId === id) return fileId
  return id
}
/** The id a file's diagram has in this browser after it was opened. */
export function localIdOf(fileId: string): string {
  return fileIds.get(fileId) ?? fileId
}

/**
 * A set of diagrams that came from outside, arranged into systems: each opens link between them becomes a parent
 * pointer, the old field comes off, and a system is made for every diagram nothing opens, named after it. Nothing is
 * merged into what is already here (the change, edge cases).
 */
function intoSystems(diagrams: readonly StoredDiagram[]): { diagrams: StoredDiagram[]; systems: Record<string, SystemRecord> } {
  const { parentByDiagram } = resolveOpens(diagrams)
  const rootOf = new Map<string, string>()
  for (const diagram of diagrams) {
    let current = diagram.id
    const seen = new Set<string>([current])
    while (parentByDiagram.has(current)) {
      const next = parentByDiagram.get(current)!.diagramId
      if (seen.has(next)) break
      seen.add(next)
      current = next
    }
    rootOf.set(diagram.id, current)
  }
  const now = new Date().toISOString()
  const systems: Record<string, SystemRecord> = {}
  for (const diagram of diagrams) {
    const rootId = rootOf.get(diagram.id)!
    if (systems[rootId] !== undefined) continue
    const root = diagrams.find((own) => own.id === rootId)
    systems[rootId] = { id: rootId, name: root?.name ?? rootId, rootDiagramId: rootId, createdAt: now, updatedAt: now }
  }
  // The old opens field stays beside the new parents: recorded scenario steps still read it.
  return {
    diagrams: diagrams.map((diagram) => ({
      ...diagram,
      systemId: rootOf.get(diagram.id)!,
      parent: parentByDiagram.get(diagram.id) ?? null,
    })),
    systems,
  }
}

/**
 * The import plumbing over the deps the store shares with its action groups: the five functions that
 * open what came in from outside, with the id maps kept beside them. All five are handed back;
 * the store destructures the four its context and thin actions need, and leaves importOne to them.
 */
export function importPlumbing(deps: Pick<DiagramsContext, 'current' | 'settled' | 'show' | 'followedDiagrams'>) {
  const { current, settled, show, followedDiagrams } = deps
  // A file of one diagram: it is named after the file, without the file's ending.
  async function importOne(result: Extract<ImportResult, { ok: true }>, source: string, stale: () => boolean): Promise<string | null> {
    const { model, id: fileId, resourceMatchConflicts } = result
    if (!(await current().importModel(model, source.replace(/\.[^.]+$/, ''), stale))) return null
    const localId = current().id
    useResourceMatchConflicts.getState().rememberConflicts(localId, resourceMatchConflicts)
    if (fileId) {
      rememberFileIds(new Map([...fileIds, [fileId, localId]]), new Map([...sourceIds, [localId, fileId]]))
    }
    return `Opened "${source}": ${plural(model.nodes.length, 'block')}, ${plural(model.edges.length, 'connection')}.`
  }

  // Imports one or more diagrams (a file bundle, share, or example), giving every diagram and every
  // carried system an independent local id and keeping the id maps only once the save is written.
  // `replaceId` names a kept diagram to take away in the same save. What opens still gets an id of
  // its own, so the canvas mounts afresh for it and fits it at once.
  async function importBundle(
    entries: readonly ImportedDiagram[],
    options?: { replaceId?: string; systems?: readonly SystemRecord[]; stale?: () => boolean; keepsSheet?: boolean; onKept?: (mainId: string) => void },
  ): Promise<{ main: StoredDiagram; made: StoredDiagram[] } | null> {
    if (entries.length === 0) return null
    const asSaved = entries.map((entry) => storedDiagram(entry.model, DEFAULT_VIEWPORT, { id: entry.id, name: entry.name, systemId: entry.systemId, parent: entry.parent }))
    const ids = new Map(entries.map((entry) => [entry.id, newDiagramId()] as const))
    // An exported nested subtree may carry a parent pointing outside the slice; clear any dangling parent so it stands as a root.
    const normalized = asSaved.map((diagram) => (diagram.parent !== null && !ids.has(diagram.parent.diagramId) ? { ...diagram, parent: null } : diagram))
    const carriedSystems = options?.systems ?? []
    const carries = carriedSystems.length > 0 || entries.some((entry) => entry.systemId !== undefined)
    const fresh = reidentified(normalized, ids)
    let arranged: { diagrams: StoredDiagram[]; systems: Record<string, SystemRecord> }
    const sysIds = new Map<string, string>()
    if (carries) {
      // Systems created via newSystem() have independent ids from their root diagram, so every
      // imported system gets a fresh id map of its own rather than reusing diagram ids.
      for (const system of carriedSystems) sysIds.set(system.id, newDiagramId())
      for (const diagram of normalized) {
        if (diagram.systemId !== '' && !sysIds.has(diagram.systemId)) sysIds.set(diagram.systemId, newDiagramId())
      }
      const diagrams = fresh.map((diagram) => ({ ...diagram, systemId: sysIds.get(diagram.systemId) ?? diagram.systemId }))
      const systems = Object.fromEntries(
        carriedSystems.map((system) => {
          const { lastOpenedDiagramId: oldLast, ...rest } = system
          const id = sysIds.get(system.id)!
          const mappedRoot = ids.get(system.rootDiagramId)
          const rootDiagramId = mappedRoot ?? diagrams.find((diagram) => diagram.systemId === id && diagram.parent === null)?.id ?? diagrams[0]?.id ?? system.rootDiagramId
          const lastOpenedDiagramId = oldLast !== undefined ? ids.get(oldLast) : undefined
          return [id, { ...rest, id, rootDiagramId, ...(lastOpenedDiagramId !== undefined ? { lastOpenedDiagramId } : {}) }]
        }),
      )
      arranged = { diagrams, systems }
    } else {
      arranged = intoSystems(fresh)
    }
    // Stand-ins in the set follow their originals once every diagram has its new id.
    const linked = followedDiagrams(arranged.diagrams)
    let saved = options?.replaceId ? removeDiagram(settled(), options.replaceId).saved : settled()
    // A system made here for a root takes the next free name. One that was carried in keeps its own.
    const systems = { ...saved.systems }
    for (const system of Object.values(arranged.systems)) {
      systems[system.id] = carries ? system : { ...system, name: uniqueNameInSystem(system.name, Object.values(systems).map((one) => one.name)) }
    }
    saved = { ...saved, systems }
    const made: StoredDiagram[] = []
    for (const diagram of linked) {
      const named = { ...diagram, name: uniqueDiagramName(saved, diagram.name) }
      saved = upsertDiagram(saved, named)
      made.push(named)
    }
    // A link to here names the diagram by the id it has in the file that was opened, not the new
    // one this browser gave it (spec 19, N.2b). The maps are stamped onto `saved` before `show`
    // writes it, and kept in memory only once the write succeeds.
    const byFile = new Map<string, string>()
    for (const [fileId, newId] of ids) byFile.set(fileId, newId)
    for (const [index, diagram] of made.entries()) {
      const entry = linked[index]
      if (entry) byFile.set(entry.id, diagram.id)
    }
    const fileByNew = new Map<string, string>()
    for (const [fileId, newId] of ids) fileByNew.set(newId, fileId)
    const byLocal = new Map<string, string>()
    for (const [index, diagram] of made.entries()) {
      const entry = linked[index]
      if (!entry) continue
      byLocal.set(diagram.id, fileByNew.get(entry.id) ?? entry.id)
    }
    const nextFileIds = new Map([...fileIds, ...byFile])
    const nextSourceIds = new Map([...sourceIds, ...byLocal])
    const nextSystemIds = carries ? new Map([...systemIds, ...sysIds]) : systemIds
    saved = savedWithIds(saved, nextFileIds, nextSystemIds, nextSourceIds)
    const [main] = made
    if (!main) return null
    // A share can start while the packs load, after the caller chose to replace the diagram.
    const nowLinked = () => {
      if (options?.replaceId === undefined || !hasDiagramLink(options.replaceId)) return false
      useUi.getState().toast('info', 'The diagram on screen was shared while another was opening. Please try again.')
      return true
    }
    if (!(await show(main.model, main, saved, { history: 'replace', stale: () => options?.stale?.() === true || nowLinked(), keepsSheet: options?.keepsSheet, onKept: () => options?.onKept?.(main.id) }))) return null
    fileIds = nextFileIds
    sourceIds = nextSourceIds
    systemIds = nextSystemIds
    for (const { id, resourceMatchConflicts } of entries) useResourceMatchConflicts.getState().rememberConflicts(ids.get(id)!, resourceMatchConflicts)
    return { main, made }
  }

  // A file that holds several diagrams has blocks in one opening another. Every diagram is given a
  // new id, and every link is made to point at the diagram as it is now, so nothing collides with
  // what is kept here and the links still hold. The diagrams keep the names they were saved with.
  // A share is put on the service in this shape, so it is opened the same way, from wherever it came.
  // Nothing is saved or shown where `stale` answers yes just before the save.
  async function importMany(result: Extract<ImportResult, { ok: true }>, filename: string, from = '', stale?: () => boolean, keepsSheet = false, onKept?: (id: string) => void): Promise<string | null> {
    const mainSystemId = result.systemId ?? result.systems?.find((system) => system.rootDiagramId === result.id)?.id ?? result.systems?.[0]?.id
    const entries = [{ id: result.id, name: result.name, model: result.model, systemId: mainSystemId, parent: null, resourceMatchConflicts: result.resourceMatchConflicts }, ...result.others]
    const imported = await importBundle(entries, { systems: result.systems, stale, keepsSheet, onKept })
    if (imported === null) return null
    const { made } = imported
    const blocks = made.reduce((sum, diagram) => sum + diagram.model.nodes.length, 0)
    const connections = made.reduce((sum, diagram) => sum + diagram.model.edges.length, 0)
    const what = made.length === 1 ? `${plural(blocks, 'block')}, ${plural(connections, 'connection')}` : `${plural(made.length, 'diagram')}, ${plural(blocks, 'block')}, ${plural(connections, 'connection')}`
    return `Opened "${filename}"${from}: ${what}.`
  }

  // Says what was opened and what was left out of it. It is said once the diagram is on screen: what was said about
  // the one before goes with that one.
  const tellOpened = (source: string, opened: string, result: Extract<ImportResult, { ok: true }>): void => {
    useUi.getState().toast('success', opened)
    // A pack it lists that this copy of the app cannot run is named, so its blocks are not a surprise.
    for (const leftOut of result.leftOut) useUi.getState().toast('info', describeLeftOut(leftOut))
    tellLeftOut(source, result.warnings)
    tellOverBlockLimit(source, result.model)
    tellOverlapping(useDiagram.getState().model)
  }

  // Once `isHeard` returns true nothing is opened, since text still in a field would be lost, and a toast says so.
  async function importText(text: string, source: string, isHeard: () => boolean): Promise<string | null> {
    const result = await importDiagram(text)
    if (!result.ok) {
      useUi.getState().toast('error', `"${source}" is not a diagram this app can open. Nothing was changed.`, { detail: result.errors.slice(0, 4).join('\n'), returnFocusTo: LIBRARY_BUTTON })
      return null
    }
    // A file that carries a system goes the bundle's way, so the system it named is remembered here
    // under the name a link to it will use, however few diagrams it holds.
    const opened = result.others.length === 0 && !result.systems?.length ? await importOne(result, source, isHeard) : await importMany(result, source, '', isHeard)
    if (opened === null) {
      if (isHeard()) tellNotOpened(`"${source}"`)
      return null
    }
    tellOpened(source, opened, result)
    return current().id
  }
  return { importOne, importBundle, importMany, tellOpened, importText }
}
