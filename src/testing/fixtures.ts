// Small builders so rule and model tests read like diagrams.
import type { Model, ModelEdge, ModelNode, PackRef, Props } from '../model/types.ts'
import { parseModel } from '../model/validate.ts'
import { runRules } from '../rules/engine.ts'
import type { Finding } from '../rules/types.ts'
import { core } from '../packs/core/manifest.ts'

/*
 * The trap drawing, in trap.json beside this: a connected design that looks careful, and that the rules must have
 * something to say about. It is read as a file is when it is opened, so what a test asks of it is what the app would.
 */
const trapText = import.meta.glob('./trap.json', { eager: true, query: '?raw', import: 'default' })['./trap.json']

export async function openedTrap(): Promise<Model> {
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
