import { parentPort, workerData } from 'node:worker_threads'
import { nodeRegistry } from '../../../cli/src/packs.ts'
import { isRecord, isText, asProps } from '../../../src/model/guards.ts'
import type { Model } from '../../../src/model/types.ts'
import { packRefsOf, packsFor } from '../../../src/packs/registry.ts'
import { mergeFindings, questionKey, runRules } from '../../../src/rules/engine.ts'

/** Reviews just the named diagram with the same bundled packs and saved question keys as the page. */
async function questionWords(input: Record<string, unknown>, id: string): Promise<string | null> {
  if (!Array.isArray(input.nodes) || !Array.isArray(input.edges)) return null
  const nodes: Model['nodes'] = []
  const edges: Model['edges'] = []
  const ids = new Set<string>()
  for (const node of input.nodes) {
    if (!isRecord(node) || !isText(node.id) || !node.id || ids.has(node.id) || !isText(node.name) || !isText(node.type)) return null
    ids.add(node.id)
    nodes.push({ ...node, id: node.id, name: node.name, type: node.type, props: asProps(node.props) })
  }
  const nodeIds = new Set(ids)
  for (const edge of input.edges) {
    if (!isRecord(edge) || !isText(edge.id) || !edge.id || ids.has(edge.id)) return null
    if (!isText(edge.from) || !isText(edge.to) || !nodeIds.has(edge.from) || !nodeIds.has(edge.to)) return null
    ids.add(edge.id)
    edges.push({ ...edge, id: edge.id, from: edge.from, to: edge.to, props: asProps(edge.props) })
  }

  const registry = nodeRegistry()
  await registry.whenLoaded()
  const model: Model = {
    ...input, version: 1, layout: {}, packs: packRefsOf(input), nodes, edges, dismissed: [],
  }
  const packs = packsFor(model, registry).map((pack) => ({
    ...pack, rules: pack.rules?.filter((rule) => id.startsWith(`${pack.id}:${rule.id}:`)),
  }))
  // The review still shows cards that were answered or put aside.
  const questions = mergeFindings(runRules(model, packs, { includeDismissed: true }))
  return questions.find((one) => questionKey(one) === id)?.question ?? null
}

const { model, id } = workerData as { model: Record<string, unknown>; id: string }
parentPort?.postMessage(await questionWords(model, id))
