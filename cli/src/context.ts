import {
  acceptedDecisionsFor,
  aspectOwnersOf,
  diagramsAbove,
  inheritedDecisionsFor,
  ownerOfBlock,
  unconfirmedFactsOf,
  type AcceptedDecisionRecord,
} from '../../src/io/agentContext.ts'
import { impactOf } from '../../src/io/impact.ts'
import { resolveOpens } from '../../src/io/migrate.ts'
import { parseDrawingValue } from '../../src/io/parseDrawing.ts'
import { DEFAULT_VIEWPORT, type StoredDiagram } from '../../src/io/storage.ts'
import { treeProblems } from '../../src/io/systems.ts'
import { systemsOf } from '../../src/io/systemMap.ts'
import { plainAboutOf, resolvedAboutOf } from '../../src/model/about.ts'
import { flowsOf, stepsOf } from '../../src/model/flows.ts'
import { isRecord } from '../../src/model/guards.ts'
import { standInRef } from '../../src/model/standIn.ts'
import type { Model, ModelEdge, ModelNode, Step } from '../../src/model/types.ts'
import { blockRowsOf, systemContextOf } from '../../src/panels/systemOverview.ts'
import { describeLeftOut, packsFor, type Registry } from '../../src/packs/registry.ts'
import { contextLinks, flowParticipants } from './contextLinks.ts'
import { webLink, type ContextArgs } from './contextArgs.ts'
import { drawingValue } from './drawingValue.ts'
import { TRUST } from './mcp/contract.ts'
import { InputError, readSourceFile, textOf } from './readInput.ts'

export class StaleContext extends InputError {}
const PAGE_BYTES = 64 * 1024
const PAGE_ITEMS = 50
const MAX_DECISION_TEXT = 2048
function decisionText(text: string) {
  return text.length > MAX_DECISION_TEXT ? text.slice(0, MAX_DECISION_TEXT).replace(/[\uD800-\uDBFF]$/, '') : text
}

// Decisions from above come after the component's own, so a long ancestry cannot crowd them out of a page.
const MAX_INHERITED_DECISIONS = 20

function decisionItem(diagram: string, system: string, decision: AcceptedDecisionRecord) {
  // Drop oversized optional fields whole. A partial link or date could be misleading.
  const date = (decision.date?.length ?? 0) <= 128 ? decision.date : undefined
  const link = (decision.link?.length ?? 0) <= 4096 ? decision.link : undefined
  const statement = decisionText(decision.statement)
  const source = decision.source && { ...decision.source, name: decisionText(decision.source.name) }
  const truncated = statement !== decision.statement || source?.name !== decision.source?.name || date !== decision.date || link !== decision.link
  return {
    kind: 'decision', diagram, system, id: decision.id, target: decision.target, scope: decision.scope, statement,
    ...(date !== undefined ? { date } : {}),
    ...(link !== undefined ? { link } : {}),
    ...(source !== undefined ? { source } : {}),
    ...(truncated ? { truncated: true } : {}),
  }
}

function componentOwnerItem(drawing: StoredDiagram, node: ModelNode) {
  const resolved = ownerOfBlock(drawing.model, node.id)
  return {
    kind: 'owner', diagram: drawing.id, system: drawing.systemId, scope: 'component', id: node.id, name: node.name,
    owner: resolved?.value ?? 'unknown',
    ...(resolved ? { source: resolved.source } : {}),
  }
}

function* aspectOwnerItems(drawing: StoredDiagram) {
  for (const { aspect, responsible } of aspectOwnersOf(drawing.model)) {
    yield { kind: 'owner', diagram: drawing.id, system: drawing.systemId, scope: 'aspect', aspect, owner: responsible }
  }
}

function* unconfirmedItems(drawing: StoredDiagram, nodes: readonly ModelNode[], edges: readonly ModelEdge[]) {
  for (const node of nodes) {
    for (const fact of unconfirmedFactsOf(node, 'block')) {
      yield { kind: 'unconfirmed', diagram: drawing.id, system: drawing.systemId, ...fact }
    }
  }
  for (const edge of edges) {
    for (const fact of unconfirmedFactsOf(edge, 'connection')) {
      yield { kind: 'unconfirmed', diagram: drawing.id, system: drawing.systemId, ...fact }
    }
  }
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

function contextEvidence(target: ModelNode | ModelEdge) {
  // Investigation notes and sources are private and can exceed the context page budget.
  return target.evidence && Object.fromEntries(Object.entries(target.evidence).map(([key, entry]) => {
    const { reviewHistory: _history, ...fact } = entry
    return [key, fact]
  }))
}

function* neighbors(home: StoredDiagram, node: ModelNode, drawings: readonly StoredDiagram[]) {
  const { model, id: diagram, systemId: system } = home
  yield { ...component(diagram, model, node, true), notes: node.notes, constraints: isRecord(node.props) ? node.props : {}, evidence: contextEvidence(node) }
  const incident: ModelEdge[] = []
  for (const edge of model.edges) {
    if (edge.from !== node.id && edge.to !== node.id) continue
    incident.push(edge)
    const { id, from, to, label, props } = edge
    const evidence = contextEvidence(edge)
    yield {
      kind: from === to ? 'self-loop' : from === node.id ? 'dependency' : 'caller',
      diagram, id, from, to, label, call: props.call ?? null, constraints: props, evidence,
    }
  }
  const targets = [node.id, ...incident.map(edge => edge.id)]
  for (const decision of acceptedDecisionsFor(model, targets, { includeDiagram: true, safeLink: webLink })) {
    yield decisionItem(diagram, system, decision)
  }
  // A decision recorded above the component reaches down into it: on an enclosing group, which is in this
  // diagram, or on a diagram above and the block in it that opens the next one down. Each says where it was recorded.
  const inherited = inheritedDecisionsFor(model, node.id, diagramsAbove(home, drawings), { safeLink: webLink })
  for (const { decision, recordedIn } of inherited.slice(0, MAX_INHERITED_DECISIONS)) {
    yield decisionItem(recordedIn?.id ?? diagram, recordedIn?.systemId ?? system, decision)
  }
  if (inherited.length > MAX_INHERITED_DECISIONS) {
    yield { kind: 'warning', diagram, message: 'decisions-left-out', count: inherited.length - MAX_INHERITED_DECISIONS }
  }
  yield componentOwnerItem(home, node)
  yield* aspectOwnerItems(home)
  yield* unconfirmedItems(home, [node], incident)
}

type Touched = Map<string, { blocks: Set<string>; edges: Set<string> }>

function* journey(home: StoredDiagram, id: string, drawings: StoredDiagram[]) {
  const flow = flowsOf(home.model).find(item => item.id === id)!
  const edges = new Map(drawings.map(d => [d.id, new Map(d.model.edges.map(edge => [edge.id, edge]))]))
  const touched: Touched = new Map([[home.id, { blocks: new Set<string>(), edges: new Set<string>() }]])
  function record(step: Step): Record<string, unknown> {
    const diagram = step.diagram ?? home.id
    const scope = touched.get(diagram) ?? { blocks: new Set<string>(), edges: new Set<string>() }
    touched.set(diagram, scope)
    for (const blockId of [...(step.nodes ?? []), ...(step.failedNodes ?? [])]) scope.blocks.add(blockId)
    const edge = step.edge === undefined ? undefined : edges.get(diagram)?.get(step.edge)
    if (edge) {
      scope.edges.add(edge.id)
      scope.blocks.add(edge.from)
      scope.blocks.add(edge.to)
    }
    return { ...step, kind: 'step', diagram, from: edge?.from, to: edge?.to, parallel: step.parallel?.map(record) }
  }
  for (const step of stepsOf(home.model, flow)) {
    yield record(step)
  }
  yield* affectedContext(home, drawings, touched)
}

function* affectedContext(home: StoredDiagram, drawings: StoredDiagram[], touched: Touched) {
  const byId = new Map(drawings.map(d => [d.id, d]))
  // A selection can visit both a diagram and its parent. Prefer the direct record in that case.
  const direct = new Set<string>()
  const inherited = new Map<string, ReturnType<typeof decisionItem>>()
  for (const [diagramId, scope] of touched) {
    const drawing = byId.get(diagramId)
    if (!drawing) continue
    const nodes = drawing.model.nodes.filter(node => scope.blocks.has(node.id))
    const usedEdges = drawing.model.edges.filter(edge => scope.edges.has(edge.id))
    const targets = [...nodes.map(node => node.id), ...usedEdges.map(edge => edge.id)]
    for (const decision of acceptedDecisionsFor(drawing.model, targets, { includeDiagram: true, safeLink: webLink })) {
      direct.add(JSON.stringify([drawing.id, decision.id]))
      yield decisionItem(drawing.id, drawing.systemId, decision)
    }
    const above = diagramsAbove(drawing, drawings)
    for (const { decision, recordedIn } of inheritedDecisionsFor(drawing.model, nodes.map(node => node.id), above, { safeLink: webLink })) {
      const source = recordedIn ?? drawing
      inherited.set(JSON.stringify([source.id, decision.id]), decisionItem(source.id, source.systemId, decision))
    }
    for (const node of nodes) yield componentOwnerItem(drawing, node)
    yield* aspectOwnerItems(drawing)
    yield* unconfirmedItems(drawing, nodes, usedEdges)
  }
  for (const key of direct) inherited.delete(key)
  yield* [...inherited.values()].slice(0, MAX_INHERITED_DECISIONS)
  if (inherited.size > MAX_INHERITED_DECISIONS) {
    yield { kind: 'warning', diagram: home.id, message: 'decisions-left-out', count: inherited.size - MAX_INHERITED_DECISIONS }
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
  for (const drawing of drawings) {
    for (const decision of acceptedDecisionsFor(drawing.model, [], { all: true, safeLink: webLink })) {
      yield decisionItem(drawing.id, drawing.systemId, decision)
    }
    const nodes = new Map(drawing.model.nodes.map(node => [node.id, node]))
    for (const row of blockRowsOf(drawing.model, packs(drawing.model))) {
      yield componentOwnerItem(drawing, nodes.get(row.id)!)
    }
    yield* aspectOwnerItems(drawing)
    yield* unconfirmedItems(drawing, drawing.model.nodes, drawing.model.edges)
  }
}

function* impactItems(drawings: StoredDiagram[], home: StoredDiagram, id: string, scope: 'file' | 'system-in-file' = 'system-in-file') {
  const members = scope === 'file' ? drawings : drawings.filter(d => d.systemId === home.systemId)
  // The engine builds all shortest paths and cycles before we can paginate them.
  const keys = new Set<string>()
  let edges = 0
  for (const drawing of members) {
    edges += drawing.model.edges.length
    if (keys.size + drawing.model.nodes.length > 256 || edges > 512) {
      throw new InputError('impact supports up to 256 blocks and 512 connections in the selected scope; use component for direct neighbors')
    }
    for (const node of drawing.model.nodes) {
      const key = drawing.id + ':' + node.id
      if (keys.has(key)) throw new InputError('ambiguous diagram and block key for impact')
      keys.add(key)
    }
  }
  const result = impactOf(members, home.id, id, { includeEdgeDiagram: scope === 'file' })
  yield { kind: 'impact-scope', scope, system: home.systemId, diagram: home.id, id }
  for (const { diagramId, from } of result.missing) yield { kind: 'impact-missing', diagramId, from }
  for (const names of result.cycles) yield { kind: 'impact-cycle', names }
  for (const { steps } of result.dependents) yield { kind: 'dependent-path', steps }
  for (const { steps } of result.dependencies) yield { kind: 'dependency-path', steps }
  if (scope === 'file') {
    const touched: Touched = new Map()
    function include(diagram: string, kind: 'blocks' | 'edges', target: string) {
      const entry = touched.get(diagram) ?? { blocks: new Set<string>(), edges: new Set<string>() }
      entry[kind].add(target)
      touched.set(diagram, entry)
    }
    include(home.id, 'blocks', id)
    // The graph collapses the starting stand-in into its original and omits it from every path.
    const start = home.model.nodes.find(node => node.id === id)!
    function originalOf(node: ModelNode) {
      const ref = standInRef(node)
      if (ref && members.some(d => d.id === ref.diagram && d.model.nodes.some(n => n.id === ref.block))) return ref
    }
    const original = originalOf(start)
    if (original) {
      include(original.diagram, 'blocks', original.block)
    }
    for (const { steps } of [...result.dependents, ...result.dependencies]) {
      for (const step of steps) {
        include(step.diagramId, 'blocks', step.blockId)
        if (step.edgeDiagramId && step.edgeId) include(step.edgeDiagramId, 'edges', step.edgeId)
      }
    }
    const unresolved = members.some(d => d.model.nodes.some(node =>
      node.standIn && touched.get(d.id)?.blocks.has(node.id) && !originalOf(node)))
    if (unresolved) yield { kind: 'warning', message: 'unresolved stand-in: impact may be incomplete' }
    yield* affectedContext(home, members, touched)
  }
}

/** A scope selects exact IDs. Duplicate component or journey IDs need their diagram as well. */
function select(drawings: StoredDiagram[], args: ContextArgs, registry: Registry) {
  const scope = drawings.filter(d => (!args.system || d.systemId === args.system) && (!args.diagram || d.id === args.diagram))
  if (!scope.length) throw new InputError('unknown system or diagram ID')
  const componentId = args.component ?? args.impact
  if (!componentId && !args.flow) return args.links ? contextLinks(scope, args.links) : overview(scope, registry)
  const matches = scope.filter(d => args.flow
    ? flowsOf(d.model).some(flow => flow.id === args.flow)
    : d.model.nodes.some(node => node.id === componentId))
  const [home] = matches
  if (!home) throw new InputError('unknown component or flow ID in this scope')
  if (matches.length > 1) throw new InputError('ambiguous ID, specify a diagram from: ' + matches.map(d => d.id).join(', '))
  if (args.impact) return impactItems(drawings, home, args.impact, args.scope)
  if (args.flow) {
    // Keep authored step references, but resolve their targets only in the flow's own system.
    const members = drawings.filter(d => d.systemId === home.systemId)
    return args.links ? contextLinks(members, args.links, flowParticipants(members, home, args.flow)) : journey(home, args.flow, members)
  }
  if (args.links) return contextLinks([home], args.links, new Map([[home.id, { blocks: new Set([args.component!]), edges: new Set<string>() }]]))
  return neighbors(home, home.model.nodes.find(node => node.id === args.component)!, drawings)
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
  // A context read covers one file: project links to other documents are not followed here, so a file
  // that declares any says once that what they point at stays unknown.
  const hasProjectLinks = isRecord(raw) && Array.isArray(raw.projectLinks) && raw.projectLinks.length > 0
  const records = select(drawings, args, registry)
  function* withWarnings() {
    // Said first, so a page full of parser warnings cannot push it past the first page.
    if (hasProjectLinks) yield { kind: 'warning', message: 'linked files were not read: external dependencies remain unknown' }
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
    view: args.impact ? 'derived-impact' : args.links ? 'links' : args.flow ? 'authored-flow' : args.component ? 'derived-neighborhood' : 'overview',
    ...page(withWarnings(), args.offset ?? 0),
  }
}
