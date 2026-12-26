import type { ValidateFunction } from 'ajv/dist/2020.js'
import { core } from '../packs/core/manifest.ts'
import type { PackManifest } from '../packs/types.ts'
import { blockLimitProblem, malformedBlockTypes, wellFormedBlockTypes } from './blockLimit.ts'
import { startSize } from './defaults.ts'
import { readFlows } from './flows.ts'
import type { ReadFlowsOptions } from './flows.ts'
import { LAYER_ORIENTATIONS, sortedLayers } from './layers.ts'
import { parentsFirst } from './groups.ts'
import { describeSchemaError } from './schemaErrors.ts'
import { cleanBlockShapes } from './blockShapes.ts'
import { cleanBlockSources } from './blockSources.ts'
import { cleanAbout } from './about.ts'
import { cleanAppliedPolicies } from './appliedPolicies.ts'
import { policyRecordWarnings } from './policyRecordWarnings.ts'
import { readResourceMatches } from './resourceMatches.ts'
import type { ResourceMatchIssues } from './resourceMatches.ts'
import { cleanOverview } from './overview.ts'
import { responsibilityWarnings, setResponsibilities } from './responsibilities.ts'
import { withNormalizedEvidenceKeys } from './evidence.ts'
import { cleanDecisions } from './decisions.ts'
import { cleanConcerns, type Concern } from './concerns.ts'
import { cleanExternalLinks } from './externalLinks.ts'
import { cleanLinkedSystems } from './linkedSystems.ts'
import { cleanDeployedMemory, cleanReviewBaseline } from './reviewMetadata.ts'
import { cleanChecked } from './checked.ts'
import { DIAGRAM_LEVELS } from './levels.ts'
import type { DiagramLevel } from './levels.ts'
import type { EvidenceRecord, Layer, Layout, LineStyle, Model, ModelEdge, ModelNode, PackRef, Props } from './types.ts'

/**
 * `warnings` say what was left out or moved for the diagram to hold together; the diagram itself is fine to use.
 * `responsibilityWarnings` and `policyRecordWarnings` are those of them about who is responsible and about records that
 * do not read. No question depends on either, so a reader that refuses a diagram with warnings has no reason to refuse it for these.
 */
export type ParseResult =
  | { ok: true; model: Model; warnings: string[]; resourceMatchIssues?: ResourceMatchIssues; responsibilityWarnings?: readonly string[]; policyRecordWarnings?: readonly string[] }
  | { ok: false; errors: string[] }

export type ParseOptions = ReadFlowsOptions & {
  /**
   * Keeps every block type of a diagram that defines more than the limit, instead of refusing it. For what is already in
   * use and cannot be corrected first: diagrams saved in this browser, and shared links.
   */
  keepExtraBlockTypes?: boolean
}

const SUPPORTED_DIAGRAM_VERSION = 1

/**
 * Checks that something is a well-formed diagram, then completes it. On success the result is a
 * model with nothing missing. When it is not, it lists the problems in plain words and the
 * diagram that was on screen is never touched.
 *
 * A reference to something that is not there, such as a connection to a block that is not in the
 * file or a `parent` that is not a group, is not a reason to refuse the file: that one reference
 * is left out, the rest is loaded, and each one is said in a warning.
 *
 * Throws `CheckerUnavailableError` when the code that checks the diagram could not be loaded.
 */
export async function parseModel(input: unknown, packs: readonly PackManifest[], options?: ParseOptions): Promise<ParseResult> {
  const validate = await validatorFor(packs)

  // An "if" error only says that a "then" branch did not hold; the error inside that branch is already listed.
  if (!validate(input)) {
    const problems = (validate.errors ?? []).filter((error) => error.keyword !== 'if')
    // Show recovery guidance first even if a newer format has many other differences.
    const errors: string[] = []
    for (const error of problems) {
      if (error.instancePath === '/version' && error.keyword === 'const') {
        errors.unshift(unsupportedVersionError((input as { version: unknown }).version))
      } else errors.push(describeSchemaError(error, 'the diagram'))
    }
    return { ok: false, errors }
  }

  // The schema has checked every shape by now; these types describe what it guaranteed.
  const diagram = input as LooseDiagram
  const { errors, warnings } = crossCheck(diagram)
  const overLimit = options?.keepExtraBlockTypes ? null : blockLimitProblem(diagram.blocks ?? [], diagram.nodes)
  // First, since a message shows only the first few problems.
  if (overLimit) errors.unshift(overLimit)
  if (errors.length > 0) return { ok: false, errors }

  const model = setResponsibilities(complete(diagram, packs, warnings, options), diagram.responsibilities)
  const { matches, ...resourceMatchIssues } = readResourceMatches(diagram.resourceMatches)
  if (matches.length > 0) model.resourceMatches = matches
  const unreadResponsibilities = responsibilityWarnings(diagram.responsibilities)
  const recordWarnings = await policyRecordWarnings(diagram.policyRecords)
  return {
    ok: true,
    model,
    warnings: [...warnings, ...resourceMatchIssues.warnings, ...unreadResponsibilities, ...recordWarnings],
    ...(resourceMatchIssues.warnings.length > 0 && { resourceMatchIssues }),
    ...(unreadResponsibilities.length > 0 && { responsibilityWarnings: unreadResponsibilities }),
    ...(recordWarnings.length > 0 && { policyRecordWarnings: recordWarnings }),
  }
}

function stripControlChars(text: string): string {
  let out = ''
  for (const ch of text) {
    const code = ch.charCodeAt(0)
    out += code < 0x20 || (code >= 0x7f && code <= 0x9f) ? ' ' : ch
  }
  return out
}

function describeDetectedVersion(value: unknown): string {
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : 'not a finite number'
  if (typeof value === 'string') {
    const clean = stripControlChars(value.slice(0, 41))
    return JSON.stringify(clean.length > 40 ? `${clean.slice(0, 40)}…` : clean)
  }
  if (typeof value === 'boolean' || value === null) return JSON.stringify(value)
  if (Array.isArray(value)) return 'an array'
  if (typeof value === 'object') return 'an object'
  return String(value)
}

function unsupportedVersionError(version: unknown): string {
  const detected = describeDetectedVersion(version)
  const recovery =
    typeof version === 'number' && Number.isInteger(version) && version > SUPPORTED_DIAGRAM_VERSION
      ? `Upgrade Sruja to a release that supports version ${detected}, or restore a backup saved in version ${SUPPORTED_DIAGRAM_VERSION}.`
      : typeof version === 'number' && Number.isInteger(version) && version < SUPPORTED_DIAGRAM_VERSION
        ? `Open it in a release that supports version ${detected} to upgrade a copy, or restore a backup saved in version ${SUPPORTED_DIAGRAM_VERSION}.`
        : `Check that it is a diagram file, upgrade Sruja if it came from a newer release, or restore a backup saved in version ${SUPPORTED_DIAGRAM_VERSION}.`
  return [
    `version: unsupported diagram version ${detected} (supported: ${SUPPORTED_DIAGRAM_VERSION}).`,
    `Keep the original file unchanged. ${recovery}`,
  ].join('\n')
}

/**
 * Thrown when the code that checks a diagram could not be loaded, for example because the connection dropped or a new
 * version replaced the file. Nothing is known about the diagram then, so a caller must not treat it as a broken one.
 */
export class CheckerUnavailableError extends Error {
  constructor(cause: unknown) {
    super('The part of the app that checks diagrams could not be loaded.', { cause })
    this.name = 'CheckerUnavailableError'
  }
}

/** Loads the schema checker. It is only needed when a diagram is loaded, so it is not in the first load of the app. */
async function loadChecker() {
  try {
    const [{ Ajv2020 }, { buildModelSchema }] = await Promise.all([import('ajv/dist/2020.js'), import('./schema.ts')])
    return { Ajv2020, buildModelSchema }
  } catch (cause) {
    throw new CheckerUnavailableError(cause)
  }
}

/** Compiling a schema is expensive, so it is done once per set of packs. */
const validators = new Map<string, ValidateFunction>()

async function validatorFor(packs: readonly PackManifest[]): Promise<ValidateFunction> {
  const key = packs.map((pack) => `${pack.id}@${pack.version}`).join(',')
  const cached = validators.get(key)
  if (cached) return cached

  const { Ajv2020, buildModelSchema } = await loadChecker()
  const validate = new Ajv2020({ allErrors: true }).compile(buildModelSchema(packs))
  validators.set(key, validate)
  return validate
}

type LooseNode = { concerns?: Concern[]; id: string; type: string; name: string; props?: Props; notes?: string; parent?: string; layer?: string; locked?: boolean; outline?: ModelNode['outline']; opens?: string; views?: unknown; standIn?: boolean | { diagram?: unknown; block?: unknown }; about?: unknown; evidence?: EvidenceRecord; externalLinks?: unknown }
type LooseEdge = { id: string; from: string; to: string; props?: Props; line?: LineStyle; label?: string; evidence?: EvidenceRecord; externalLinks?: unknown }
type LooseLayer = { id: string; name: string; order?: number; orientation?: unknown }
type LooseDiagram = {
  concerns?: Concern[]
  version?: unknown
  nodes: LooseNode[]
  edges: LooseEdge[]
  layers?: LooseLayer[]
  flows?: unknown
  layout?: Record<string, Layout>
  dismissed?: string[]
  dismissalNotes?: Record<string, string>
  blocks?: { type?: unknown; label?: unknown; colour?: unknown; category?: unknown; extends?: unknown; icon?: unknown; defaults?: unknown; props?: unknown }[]
  comments?: { id: string; target: string; author: string; at: string; text: string }[]
  packs?: (PackRef & Record<string, unknown>)[]
  level?: unknown
  checked?: unknown
  enabledRules?: string[]
  [key: string]: unknown
}

/**
 * Things a schema cannot express: that ids are unique, and that connections, groups and layers go
 * somewhere real. Ids that clash refuse the file. A connection, a group or a layer that is not
 * there does not: it is only warned about, and `complete` leaves it out.
 */
function crossCheck(diagram: LooseDiagram): { errors: string[]; warnings: string[] } {
  const errors: string[] = []
  const warnings: string[] = []
  const blockIds = new Set(diagram.nodes.map((node) => node.id))
  const layerIds = new Set((diagram.layers ?? []).map((layer) => layer.id))
  const seen = new Set<string>()

  for (const element of [...diagram.nodes, ...diagram.edges]) {
    if (seen.has(element.id)) errors.push(`two elements share the id "${element.id}"`)
    seen.add(element.id)
  }
  const seenLayers = new Set<string>()
  for (const layer of diagram.layers ?? []) {
    if (seenLayers.has(layer.id)) errors.push(`two layers share the id "${layer.id}"`)
    seenLayers.add(layer.id)
  }

  diagram.nodes.forEach((node, index) => {
    const problem = parentProblem(diagram, node)
    if (problem) warnings.push(`nodes[${index}]: ${problem}, so the block is left at the top level`)
  })
  diagram.nodes.forEach((node, index) => {
    // The name is kept in the file, in case the layer comes from a pack that is not here, but nothing is done with it.
    if (node.layer !== undefined && !layerIds.has(node.layer)) warnings.push(`nodes[${index}]: "layer" names "${node.layer}", which is not one of the diagram's layers, so it is ignored`)
  })
  diagram.edges.forEach((edge, index) => {
    const end = edge.from !== undefined && !blockIds.has(edge.from) ? `from "${edge.from}"` : !blockIds.has(edge.to) ? `to "${edge.to}"` : null
    if (end) warnings.push(`edges[${index}]: connects ${end}, which is not a block, so the connection is left out`)
  })

  return { errors, warnings }
}

/** Why a block cannot sit inside the group its `parent` names, or null when it can. */
function parentProblem(diagram: LooseDiagram, node: LooseNode): string | null {
  const { parent } = node
  if (parent === undefined) return null
  if (parent === node.id) return `"parent" names the block itself`

  let above = diagram.nodes.find((candidate) => candidate.id === parent)
  if (!above) return `"parent" names "${parent}", which is not in the diagram`
  if (above.type !== 'group') return `"parent" names "${parent}", which is not a group`

  // Following the groups upwards must never come back to a group already been through.
  const seen = new Set<string>([node.id, above.id])
  let group: LooseNode | undefined = above
  while (group?.parent !== undefined) {
    group = diagram.nodes.find((candidate) => candidate.id === group?.parent)
    // A group missing further up is reported for the group that names it; this block's own parent is fine.
    if (!group) return null
    if (seen.has(group.id)) return `following "parent" from "${node.id}" comes back to a group it was already in`
    seen.add(group.id)
  }
  return null
}

const MARGIN = 40
const COLUMN_GAP = 120
const ROW_GAP = 40

/** Fills in what a hand-written file leaves out: properties, positions, the dismissed list, core. */
function complete(diagram: LooseDiagram, packs: readonly PackManifest[], warnings: string[], options?: ReadFlowsOptions): Model {
  const blockIds = new Set(diagram.nodes.map((node) => node.id))
  const saved = Object.fromEntries(Object.entries(diagram.layout ?? {}).filter(([id]) => blockIds.has(id)))

  // Blocks with no saved position go in a column beside everything that has one, or, inside a
  // group, in a column from the group's corner. Each one goes below the last in its column.
  const placed = Object.values(saved)
  const columnX = placed.length === 0 ? MARGIN : Math.max(...placed.map((layout) => layout.x + layout.w)) + COLUMN_GAP
  const bottoms = new Map<string, number>()
  const layout: Record<string, Layout> = {}

  const nodes = diagram.nodes.map((node, index) => {
    const inside = keptParent(node)
    let placed = saved[node.id]
    if (placed === undefined) {
      const column = inside ?? ''
      const y = bottoms.get(column) ?? MARGIN
      const size = startSize(node.type)
      bottoms.set(column, y + size.h + ROW_GAP)
      placed = { x: inside === undefined ? columnX : MARGIN, y, ...size }
    }
    layout[node.id] = placed

    const { id, type, name, props = {}, notes, layer, locked, opens, views, standIn, about, evidence } = node
    const block: ModelNode = { id, type, name, props }
    if (notes !== undefined) block.notes = notes
    // A group that is not there, is not a group, or loops, is left out: the block stays at the top level.
    if (inside !== undefined) block.parent = inside
    if (layer !== undefined) block.layer = layer
    if (node.outline !== undefined) block.outline = node.outline
    if (locked !== undefined) block.locked = locked
    // Which diagram it opens cannot be checked here: that diagram is a file of its own.
    if (opens !== undefined) block.opens = opens
    // A named view is two words and an id, nothing else; anything looser is refused by the schema
    // before this. The id cannot be checked here: that diagram is a file of its own (roadmap #199).
    if (views !== undefined && Array.isArray(views)) {
      const named = views.filter(
        (view): view is { label: string; diagram: string } =>
          typeof view === 'object' && view !== null && typeof (view as { label?: unknown }).label === 'string' && (view as { label: string }).label !== '' && typeof (view as { diagram?: unknown }).diagram === 'string' && (view as { diagram: string }).diagram !== '' && Object.keys(view).length === 2,
      )
      if (named.length > 0) block.views = named
    }
    // A block that is not a stand-in says nothing about it in the file. The old `true` form is kept
    // as it is; one that names its original is kept when both ids are there.
    if (standIn === true) block.standIn = true
    else if (standIn && typeof standIn === 'object' && typeof standIn.diagram === 'string' && standIn.diagram !== '' && typeof standIn.block === 'string' && standIn.block !== '') {
      block.standIn = { diagram: standIn.diagram, block: standIn.block }
    }
    const cleanedAbout = cleanAbout(about)
    if (cleanedAbout) block.about = cleanedAbout
    if (evidence !== undefined) block.evidence = evidence
    const concerns = cleanConcerns(node.concerns, warnings)
    if (concerns) block.concerns = concerns
    const externalLinks = cleanExternalLinks(node.externalLinks, `nodes[${index}].`, warnings)
    if (externalLinks) block.externalLinks = externalLinks
    return block
  })

  /** The group a block is inside once the file is loaded: the one it names, when that one can hold it. */
  function keptParent(node: LooseNode): string | undefined {
    return node.parent !== undefined && parentProblem(diagram, node) === null ? node.parent : undefined
  }

  const listed = (diagram.packs ?? []).map(({ id, version }) => (version === undefined ? { id } : { id, version }))
  const installed = packs.find((pack) => pack.id === core.id)?.version
  const coreEntry = listed.find((ref) => ref.id === core.id) ?? { id: core.id, version: installed }

  const model: Model = {
    version: 1,
    nodes,
    // A connection to a block that is not there cannot be drawn, so it is not kept.
    edges: diagram.edges
      .filter((edge) => blockIds.has(edge.from) && blockIds.has(edge.to))
      .map(({ id, from, to, props = {}, line, label, evidence, externalLinks }) => {
        const connection: ModelEdge = { id, from, to, props }
        if (line !== undefined) connection.line = line
        if (label !== undefined) connection.label = label
        if (evidence !== undefined) connection.evidence = evidence
        const links = cleanExternalLinks(externalLinks, `edges "${id}": `, warnings)
        if (links) connection.externalLinks = links
        return connection
      }),
    layout,
    dismissed: diagram.dismissed ?? [],
    packs: [coreEntry, ...listed.filter((ref) => ref.id !== core.id)],
  }
  // Each layer gets its place and its direction if the file leaves them out, and they are put in order.
  if (diagram.layers !== undefined) model.layers = sortedLayers(diagram.layers.map((layer, index) => completeLayer(layer, index)))
  // A step that names a block or a connection that is not there loses that name, and each one is said.
  const flows = readFlows(diagram.flows, { nodes, edges: model.edges }, warnings, options)
  if (flows) model.flows = flows
  // Why questions were put aside, when the file says.
  if (diagram.dismissalNotes !== undefined) model.dismissalNotes = diagram.dismissalNotes
  // The block types the drawing defines: the well-formed ones, and a word about the rest.
  if (diagram.blocks !== undefined) {
    warnings.push(...malformedBlockTypes(diagram.blocks).map((problem) => `${problem}, so it is left out`))
    model.blocks = wellFormedBlockTypes(diagram.blocks)
  }
  const blockShapes = cleanBlockShapes(diagram.blockShapes, model.blocks ?? [], warnings)
  if (blockShapes) model.blockShapes = blockShapes
  const blockSources = cleanBlockSources(diagram.blockSources, model.blocks ?? [], warnings)
  if (blockSources) model.blockSources = blockSources
  // The comments, as the file carries them. A comment whose target is gone stays: it is listed apart as belonging to nothing.
  if (diagram.comments !== undefined) model.comments = diagram.comments
  // The level the diagram is drawn at, when it names one this version knows.
  const level = DIAGRAM_LEVELS.find((known) => known === diagram.level)
  if (level !== undefined) model.level = level as DiagramLevel
  else if (diagram.level !== undefined) warnings.push(`level: is "${String(diagram.level)}", which this version does not know, so it is left out`)
  const checked = cleanChecked(diagram.checked)
  if (checked) model.checked = checked
  // The diagram's own about defaults (roadmap #166), cleaned the way a block's are.
  const diagramAbout = cleanAbout(diagram.about)
  if (diagramAbout) model.about = diagramAbout
  // The overview words the system says of itself (roadmap #206), the well-shaped parts only.
  const overview = cleanOverview(diagram.overview)
  if (overview) model.overview = overview
  // The decisions the drawing keeps (roadmap #172), the well-shaped ones only.
  const decisions = cleanDecisions(diagram.decisions)
  if (decisions) model.decisions = decisions
  const concerns = cleanConcerns(diagram.concerns, warnings)
  if (concerns) model.concerns = concerns
  const externalLinks = cleanExternalLinks(diagram.externalLinks, '', warnings)
  if (externalLinks) model.externalLinks = externalLinks
  const linkedSystems = cleanLinkedSystems(diagram.linkedSystems, nodes, warnings)
  if (linkedSystems) model.linkedSystems = linkedSystems
  // What repeated imports remember (roadmap #171), the well-shaped identifiers only.
  const deployedMemory = cleanDeployedMemory(diagram.deployed)
  if (deployedMemory) model.deployed = deployedMemory
  // The baseline of the last human review (roadmap #173), when the file carries a well-shaped one.
  const baseline = cleanReviewBaseline(diagram.reviewBaseline)
  if (baseline) model.reviewBaseline = baseline
  if (Array.isArray(diagram.enabledRules) && diagram.enabledRules.length > 0) {
    const cleanRules = diagram.enabledRules.filter((id): id is string => typeof id === 'string' && id.trim() !== '')
    if (cleanRules.length > 0) model.enabledRules = cleanRules
  }
  const policies = cleanAppliedPolicies(diagram.policies, warnings)
  if (policies) model.policies = policies
  // Kept as written, so a record that does not read is not lost. `parseModel` warns about those.
  if (diagram.policyRecords !== undefined) model.policyRecords = diagram.policyRecords
  // The canvas needs every group to come before the blocks inside it.
  model.nodes = parentsFirst(nodes)

  // Keys this version does not know are kept, so a file from a newer one loses nothing here.
  const newer = Object.fromEntries(Object.entries(diagram).filter(([key]) => !KNOWN_KEYS.has(key)))
  // Saved question keys are read in their stable form, so an answer written by an older version
  // still finds its question instead of asking it again.
  return withNormalizedEvidenceKeys({ ...model, ...newer })
}

const KNOWN_KEYS = new Set(['version', 'nodes', 'edges', 'layout', 'dismissed', 'dismissalNotes', 'comments', 'blocks', 'blockSources', 'blockShapes', 'packs', 'layers', 'flows', 'level', 'checked', 'enabledRules', 'policies', 'about', 'overview', 'decisions', 'concerns', 'externalLinks', 'deployed', 'resourceMatches', 'reviewBaseline', 'responsibilities', 'policyRecords', 'linkedSystems'])

/** A layer with everything filled in: its place in the list when it says none, and drawn as a column when it says nothing. Keys this version does not know are kept. */
function completeLayer({ order, orientation, ...rest }: LooseLayer, index: number): Layer {
  const known = LAYER_ORIENTATIONS.find((choice) => choice === orientation)
  return { ...rest, order: order ?? index, orientation: known === undefined ? 'column' : known }
}
