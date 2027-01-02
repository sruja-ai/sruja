// Small builders so rule and model tests read like diagrams.
import type { Model, ModelEdge, ModelNode, PackRef, Props } from '../model/types.ts'
import { parseModel } from '../model/validate.ts'
import { runRules } from '../rules/engine.ts'
import type { Finding } from '../rules/types.ts'
import { core } from '../packs/core/manifest.ts'
import { DEFAULT_VIEWPORT } from '../io/storage.ts'
import type { Saved, StoredDiagram, SystemRecord } from '../io/storage.ts'

/*
 * The trap drawing, in trap.json beside this: a connected design that looks careful, and that the rules must have
 * something to say about. It is read as a file is when it is opened, so what a test asks of it is what the app would.
 */
export async function openedTrap(): Promise<Model> {
  const trapText = import.meta.glob('./trap.json', { eager: true, query: '?raw', import: 'default' })['./trap.json']
  const opened = await parseModel(JSON.parse(trapText ?? ''), [core])
  if (!opened.ok) throw new Error(`The trap drawing does not open: ${opened.errors.join('; ')}`)
  return opened.model
}

export function node(id: string, type: string, props: Props = {}): ModelNode {
  return { id, type, name: id, props }
}

export function edge(from: string, to: string, props: Props = {}, id = `${from}->${to}`): ModelEdge {
  return { id, from, to, props }
}

/** Core's entry in a diagram's list of packs. */
const CORE: PackRef = { id: core.id, version: core.version }

export function model(nodes: ModelNode[] = [], edges: ModelEdge[] = [], dismissed: string[] = [], packs: PackRef[] = [CORE]): Model {
  const layout = Object.fromEntries(nodes.map((n, i) => [n.id, { x: i * 240, y: 0, w: 200, h: 64 }]))
  return { version: 1, nodes, edges, layout, dismissed, packs }
}

/** Everything the core rules ask about a model. */
export function coreFindings(m: Model): Finding[] {
  return runRules(m, [core])
}

/** What one core rule asks about a model, found through the real engine and the real pack. */
export function askedBy(ruleId: string, m: Model): Finding[] {
  return coreFindings(m).filter((finding) => finding.ruleId === ruleId)
}

/** One diagram as it is kept, its place in a system left to the caller. */
export function stored(id: string, name: string, nodes: ModelNode[], over: Partial<StoredDiagram> = {}): StoredDiagram {
  return { id, name, model: model(nodes), viewport: DEFAULT_VIEWPORT, savedAt: 1, systemId: '', parent: null, ...over }
}

/** One system as it is kept, its times fixed so a test can compare them. */
export function systemRecord(id: string, name: string, rootDiagramId: string, over: Partial<SystemRecord> = {}): SystemRecord {
  const now = '2026-12-15T00:00:00.000Z'
  return { id, name, rootDiagramId, createdAt: now, updatedAt: now, ...over }
}

/** A save in the shape the app keeps now, opened on the first diagram unless the caller says otherwise. */
export function savedWith(diagrams: StoredDiagram[], over: Partial<Saved> = {}): Saved {
  return { version: 3, open: diagrams[0]?.id ?? null, prefs: {}, diagrams, systems: {}, ...over }
}
