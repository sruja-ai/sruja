import { resolveOpens } from '../../src/io/migrate.ts'
import { parseDrawingValue } from '../../src/io/parseDrawing.ts'
import { DEFAULT_VIEWPORT, type StoredDiagram } from '../../src/io/storage.ts'
import { treeProblems } from '../../src/io/systems.ts'
import { systemsOf } from '../../src/io/systemMap.ts'
import { plainAboutOf, resolvedAboutOf } from '../../src/model/about.ts'
import { flowsOf, stepsOf } from '../../src/model/flows.ts'
import { isRecord } from '../../src/model/guards.ts'
import { standInRef } from '../../src/model/standIn.ts'
import type { Model, ModelNode, Step } from '../../src/model/types.ts'
import { blockRowsOf, systemContextOf } from '../../src/panels/systemOverview.ts'
import { describeLeftOut, packsFor, type Registry } from '../../src/packs/registry.ts'
import { contextLinks, flowParticipants } from './contextLinks.ts'
import type { ContextArgs } from './contextArgs.ts'
import { MAX_BLOCKS, MAX_CONNECTIONS, shapeProblems } from './limits.ts'
import { TRUST } from './mcp/contract.ts'
import { InputError, readSourceFile, textOf } from './readInput.ts'

export class StaleContext extends InputError {}
const MAX_DIAGRAMS = 100
const PAGE_BYTES = 64 * 1024
const PAGE_ITEMS = 50

/** Apply headless limits to the whole bundle before resolving packs or following diagram links. */
function drawingValue(text: string): unknown {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    throw new InputError('context requires a JSON drawing')
  }
  const problems = shapeProblems(raw)
  if (problems.length) throw new InputError(problems.join('\n'))
  if (!isRecord(raw) || !Array.isArray(raw.diagrams)) return raw
  if (Array.isArray(raw.nodes)) throw new InputError('ambiguous file with both diagrams and nodes')
  if (raw.diagrams.length > MAX_DIAGRAMS) throw new InputError('context accepts up to 100 diagrams per file')
  let nodes = 0
  let edges = 0
  for (const entry of raw.diagrams) {
    if (!isRecord(entry) || typeof entry.id !== 'string' || !entry.id.trim()) throw new InputError('each diagram needs a non-empty ID')
    if (!isRecord(entry.model)) continue
    if (Array.isArray(entry.model.nodes)) nodes += entry.model.nodes.length
    if (Array.isArray(entry.model.edges)) edges += entry.model.edges.length
  }
  if (nodes > MAX_BLOCKS || edges > MAX_CONNECTIONS) throw new InputError('bundle exceeds the block or connection limit')
  return raw
}

function component(diagram: string, model: Model, node: ModelNode, detail = false) {
  const resolved = resolvedAboutOf(model, node.id)
  return {
    kind: 'component', diagram, id: node.id, name: node.name, type: node.type,
    owner: resolved.owner?.value ?? null, ownerSource: resolved.owner?.source,
    about: detail ? plainAboutOf(resolved) : undefined,
    opens: node.opens, original: standInRef(node), views: node.views,
  }
}

function* neighbors(drawing: StoredDiagram, node: ModelNode) {
  const { model, id: diagram } = drawing
  yield { ...component(diagram, model, node, true), notes: node.notes, constraints: isRecord(node.props) ? node.props : {}, evidence: node.evidence }
  for (const edge of model.edges) {
    if (edge.from !== node.id && edge.to !== node.id) continue
    const { id, from, to, label, props, evidence } = edge
    yield {
      kind: from === to ? 'self-loop' : from === node.id ? 'dependency' : 'caller',
      diagram, id, from, to, label, call: props.call ?? null, constraints: props, evidence,
    }
  }
}

function* journey(home: StoredDiagram, id: string, drawings: StoredDiagram[]) {
  const flow = flowsOf(home.model).find(item => item.id === id)!
  const edges = new Map(drawings.map(d => [d.id, new Map(d.model.edges.map(edge => [edge.id, edge]))]))
  function record(step: Step): Record<string, unknown> {
    const diagram = step.diagram ?? home.id
    const edge = step.edge === undefined ? undefined : edges.get(diagram)?.get(step.edge)
    return { ...step, kind: 'step', diagram, from: edge?.from, to: edge?.to, parallel: step.parallel?.map(record) }
  }
  for (const step of stepsOf(home.model, flow)) {
    yield record(step)
  }
}

function* overview(drawings: StoredDiagram[], registry: Registry) {
  const packs = (model: Model) => packsFor(model, registry)
  for (const drawing of drawings) {
    const { id, name, model, parent, systemId } = drawing
    yield { kind: 'diagram', id, system: systemId, name, parent, purpose: model.overview?.purpose ?? null, level: model.level }
    for (const flow of flowsOf(model)) {
      yield { kind: 'flow', diagram: id, id: flow.id, name: flow.name, base: flow.base, branchAfter: flow.branchAfter }
    }
  }
  // When scoped to a child, read its own context even if its parent is outside this selection.
  const groups = drawings.length === 1 ? [{ top: drawings[0]!, members: drawings }] : systemsOf(drawings)
  for (const { top, members } of groups) {
    const context = systemContextOf(members, packs)
    const origin = context.authored ? 'authored' : 'derived'
    for (const actor of context.participants) {
      yield { kind: 'participant', root: top.id, origin, id: actor.id, role: actor.role, name: actor.name, target: actor.target }
    }
    for (const relation of context.relations) yield { kind: 'relation', root: top.id, origin, ...relation }
  }
  for (const { id, model } of drawings) {
    const nodes = new Map(model.nodes.map(node => [node.id, node]))
    const incoming = new Set(model.edges.map(edge => edge.to))
    const outgoing = new Set(model.edges.map(edge => edge.from))
    for (const row of blockRowsOf(model, packs(model))) {
      yield { ...component(id, model, nodes.get(row.id)!), entryPoint: outgoing.has(row.id) && !incoming.has(row.id) }
    }
  }
}

/** A scope selects exact IDs. Duplicate component or journey IDs need their diagram as well. */
function select(drawings: StoredDiagram[], args: ContextArgs, registry: Registry) {
  const scope = drawings.filter(d => (!args.system || d.systemId === args.system) && (!args.diagram || d.id === args.diagram))
  if (!scope.length) throw new InputError('unknown system or diagram ID')
  if (!args.component && !args.flow) return args.links ? contextLinks(scope, args.links) : overview(scope, registry)
  const matches = scope.filter(d => args.flow
    ? flowsOf(d.model).some(flow => flow.id === args.flow)
    : d.model.nodes.some(node => node.id === args.component))
  const [home] = matches
  if (!home) throw new InputError('unknown component or flow ID in this scope')
  if (matches.length > 1) throw new InputError('ambiguous ID, specify a diagram from: ' + matches.map(d => d.id).join(', '))
  if (args.links) {
    if (args.flow) {
      const members = drawings.filter(d => d.systemId === home.systemId)
      return contextLinks(members, args.links, flowParticipants(members, home, args.flow))
    }
    return contextLinks([home], args.links, new Map([[home.id, new Set([args.component!])]]))
  }
  if (args.flow) return journey(home, args.flow, drawings)
  return neighbors(home, home.model.nodes.find(node => node.id === args.component)!)
}

function page(records: Iterable<object>, offset: number) {
  const items: object[] = []
  let bytes = 0
  let index = 0
  for (const record of records) {
    if (index++ < offset) continue
    bytes += Buffer.byteLength(JSON.stringify(record)) + 1
    if (items.length === PAGE_ITEMS || bytes > PAGE_BYTES) {
      if (!items.length) throw new InputError('one context item exceeds 64 KiB')
      return { items, nextOffset: offset + items.length }
    }
    items.push(record)
  }
  if (offset && !items.length) throw new InputError('offset is past the last item')
  return { items, nextOffset: null }
}

export async function systemContext(args: ContextArgs, registry: Registry) {
  const file = await readSourceFile(args.path)
  if (args.revision && args.revision !== file.revision) throw new StaleContext('stale revision, start again with the first page')
  const raw = drawingValue(textOf(file))
  await registry.whenLoaded()
  const result = await parseDrawingValue(raw, registry)
  if (!result.ok) throw new InputError(result.errors.join('\n'))
  if (result.leftOut.length) throw new InputError(result.leftOut.map(describeLeftOut).join('\n'))

  const drawings: StoredDiagram[] = [result, ...result.others].map(entry => ({
    id: entry.id || 'root', name: entry.name, model: entry.model, savedAt: 0, viewport: DEFAULT_VIEWPORT,
    systemId: entry.systemId ?? '', parent: entry.parent ?? null,
  }))
  // Saved parent pointers take precedence over navigation links back to other views.
  const links = result.systems ? undefined : resolveOpens(drawings)
  if (result.systems) {
    if (drawings.some(d => !d.systemId.trim())) throw new InputError('each diagram must identify its saved system')
    const systems = Object.fromEntries(result.systems.map(s => [s.id, s]))
    if (Object.keys(systems).length !== result.systems.length) throw new InputError('duplicate system ID')
    const problems = treeProblems({ version: 3, prefs: {}, open: null, diagrams: drawings, systems })
    if (problems.length) throw new InputError(problems[0]!.detail)
  } else if (links) {
    for (const d of drawings) d.parent = links.parentByDiagram.get(d.id) ?? null
    for (const { top, members } of systemsOf(drawings)) for (const d of members) d.systemId = top.id
  }
  const { warnings } = result
  const records = select(drawings, args, registry)
  function* withWarnings() {
    for (const message of warnings) {
      // Parser messages may quote a full user-supplied string. Keep the next record reachable.
      const truncated = message.length > 1024
      yield { kind: 'warning', message: truncated ? message.slice(0, 1024).replace(/[\uD800-\uDBFF]$/, '') : message, truncated }
    }
    if (!links) {
      const ids = new Set(drawings.map(d => d.id))
      for (const drawing of drawings) {
        if (args.system && drawing.systemId !== args.system) continue
        if (args.diagram && !args.flow && drawing.id !== args.diagram) continue
        for (const node of drawing.model.nodes) {
          if (node.opens && !ids.has(node.opens)) {
            yield { kind: 'warning', diagram: drawing.id, id: node.id, target: node.opens, message: 'missing-target' }
          }
        }
      }
    }
    for (const link of links?.dropped ?? []) {
      if (link.reason === 'duplicate-parent') continue
      if (args.diagram && !args.flow && args.diagram !== link.from) continue
      if (args.system && !drawings.some(d => d.id === link.from && d.systemId === args.system)) continue
      yield { kind: 'warning', diagram: link.from, id: link.block, target: link.to, message: link.reason }
    }
    yield* records
  }
  return {
    version: 1, trust: TRUST, revision: file.revision,
    view: args.links ? 'links' : args.flow ? 'authored-flow' : args.component ? 'derived-neighborhood' : 'overview',
    ...page(withWarnings(), args.offset ?? 0),
  }
}
