import type { Policy } from '../rules/policyFormat.ts'
import type { PaletteEntry } from '../packs/types.ts'
import type { BlockShapes } from './blockShapes.ts'
import type { DiagramLevel } from './levels.ts'
/** A value that can live in the JSON file. */
export type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue }

/** Properties of a block or a connection. Which keys are meaningful is defined by a pack. */
export type Props = Record<string, JsonValue>

/** Where a value came from, for a review that must not take a guess for a decision. */
export type EvidenceOrigin = 'human' | 'imported' | 'inferred' | 'generated'

/**
 * What is known about one property value: who or what supplied it, when, how sure it is, and
 * whether a person has since confirmed it. Confirmation is kept apart from origin, so confirming
 * an inferred value leaves it inferred.
 */
export type Evidence = {
  certainty?: 'unknown' | 'assumed' | 'verified'
  reviewHistory?: EvidenceEvent[]
  origin: EvidenceOrigin
  /** The person or agent that supplied the value. */
  actor?: string
  /** The tool that generated it, such as an importer or an outline reader. */
  tool?: string
  /** ISO time when it was supplied. */
  at?: string
  /** How sure an estimate is, from 0 to 1. */
  confidence?: number
  /** Who confirmed it, and when. A changed value loses its confirmation. */
  confirmedBy?: string
  confirmedAt?: string
  /**
   * That it was confirmed, with no name or time. Set only when a saved review is read back: the
   * baseline keeps what the rules need, not who did it.
   */
  confirmed?: boolean
}

export type EvidenceEvent = {
  state: 'unknown' | 'assumed' | 'verified'
  count?: number
  note?: string
  source?: string
  at: string
  by: string
}

/** Evidence by property key, '' for the whole element, or @question/N for an investigation. */
export type EvidenceRecord = Record<string, Evidence>

/** Where a block sits on the canvas, in flow units. Kept apart from what the block means. */
export type Layout = { x: number; y: number; w: number; h: number }

/** A named view beside the inside (roadmap #199): another diagram that says this block differently —
    a deployment, a batch process, a request flow. The marker offers the inside first, then these. */
export type NamedView = { label: string; diagram: string }

export type ModelNode = {
  concerns?: import('./concerns.ts').Concern[]
  id: string
  /** Resolved against the palettes of the active packs. A `group` is a container for other blocks. */
  type: string
  name: string
  props: Props
  notes?: string
  /** The group this block sits inside. Its position is then relative to that group. */
  parent?: string
  /** A stage or concern this block belongs to, from the diagram's `layers`. */
  layer?: string
  /** A locked block stays where it is when it is dragged. */
  locked?: boolean
  /** Optional individual appearance. Omission follows the block type. */
  outline?: import('./blockShapes.ts').BlockShape
  /**
   * The id of another diagram that says more about this block: what is inside it, or where it sits
   * among its neighbours. The block then carries a marker that opens that diagram.
   */
  opens?: string
  /**
   * Named views beside the inside (roadmap #199). They are ways in, not structure: nothing counts
   * them as depth, and the tree rules read only `parent`. Left out when the block names none.
   */
  views?: NamedView[]
  /**
   * This block only stands for one that is drawn in full in another diagram, which it opens. The
   * rules ask nothing about it here: they ask where it is drawn in full. `true` is the older form,
   * which does not name the original; a file is upgraded when its diagram is opened.
   */
  standIn?: boolean | StandInRef
  /** Who owns this block and where its repository, docs, API, dashboard and runbook live (spec 19, N.5). Left out when empty. */
  about?: BlockAbout
  /** Where each value came from, by property key. Left out when nothing is recorded. */
  evidence?: EvidenceRecord
  /** Links to records kept elsewhere, such as an issue in a tracker. Left out when there are none. */
  externalLinks?: ExternalLink[]
}

/** A link to a record kept elsewhere: its HTTP or HTTPS address, and what a person calls it. */
export type ExternalLink = { url: string; label?: string }

/**
 * A requirement sentence copied from a document kept elsewhere (spike for #1551): pinned to blocks by
 * id, with the source address and the revision the copy was taken at. The external document stays
 * authoritative; this is a labeled copy, never a sync.
 */
export type RequirementExcerpt = {
  id: string
  /** The requirement as the source has it, in a sentence or two. */
  text: string
  /** The block ids this requirement speaks about. A name that matches no block here is kept but shown nowhere. */
  targets: string[]
  /** Where it was copied from, kept as it was pasted and never fetched. */
  sourceUrl?: string
  /** A few words naming the source, shown instead of the bare address. */
  sourceLabel?: string
  /** The revision or date of the source this copy was taken at, so a changed source can be seen. */
  copiedAt?: string
}

/** Ownership and operational links on a block (spec 19, N.5). */
export type BlockAbout = {
  owner?: string
  repository?: string
  docs?: string
  api?: string
  dashboard?: string
  runbook?: string
}

/** A journey the overview names as one of the system's outcomes: the diagram that records it, and the flow there. */
export type OverviewJourneyRef = { diagram: string; flow: string }

/**
 * What the system says of itself in the overview (roadmap #206): a purpose in plain words, and the
 * journeys chosen to stand for its outcomes, in the order they are told. Both are a maintainer's
 * own words, so nothing is guessed: what is left out stays unknown on screen.
 */
export type OverviewMeta = { purpose?: string; journeys?: OverviewJourneyRef[] }

/** Which block, in which diagram, a stand-in stands for. */
export type StandInRef = { diagram: string; block: string }

/** How a connection is drawn. One that says nothing is drawn "smooth". */
export type LineStyle = 'smooth' | 'straight' | 'curved' | 'angled'

/** Which side of a block a connection attaches to when chosen by hand. */
export type AnchorSide = 'top' | 'right' | 'bottom' | 'left'

/** Manual anchor on one side of a block. `offset` runs from 0 (start of the edge) to 1 (end). */
export type EdgeAnchor = { side: AnchorSide; offset?: number }

/** Manual drawing adjustments for one connection. Kept apart from semantics, like `layout`. */
export type EdgeLayout = {
  from?: EdgeAnchor
  to?: EdgeAnchor
  /** Points the connection runs through between its two ends, in canvas units. */
  waypoints?: { x: number; y: number }[]
  /** Normalized distance (0..1) along the connection path where the label sits. */
  labelAt?: number
}

export type ModelEdge = {
  id: string
  from: string
  to: string
  props: Props
  line?: LineStyle
  /** A few words shown on the connection, such as what it carries. */
  label?: string
  /** Where each value came from, by property key. Left out when nothing is recorded. */
  evidence?: EvidenceRecord
  /** Links to records kept elsewhere, such as an issue in a tracker. Left out when there are none. */
  externalLinks?: ExternalLink[]
}

/** A pack a diagram was drawn with. */
export type PackRef = { id: string; version?: string }

/** Whether a layer is a band that runs down the canvas (a column, as for stages side by side) or across it (a row). */
export type LayerOrientation = 'column' | 'row'

/**
 * A stage or concern of the system, such as ingestion, storage or processing, drawn as a band
 * behind the diagram. A lens rather than a container: a layer can cross groups, and a block is in at most one.
 */
export type Layer = { id: string; name: string; order: number; orientation: LayerOrientation }

/**
 * The whole diagram as plain JSON. This one object is what the rules read, what goes into
 * history, what is saved to local storage and what is downloaded or uploaded.
 *
 * A key this version does not know is kept as it is, so a file written by a newer version loses
 * nothing here. That is also why a misspelt key is not a type error: the index signature allows it.
 */
/** A comment pinned to something in the drawing: at most 500 words of it, with who wrote it and when. */
export type Comment = {
  id: string
  /** What the comment is pinned to: a block's id, a connection's id, or a question's key. */
  target: string
  author: string
  /** When it was written, as an ISO time. */
  at: string
  text: string
}

/** Who last marked a diagram as checked, and when (spec 19, N.5). */
export type DiagramChecked = { by: string; at: string }

/** What repeated imports of the same deployment remember (roadmap #171). */
export type DeployedMemory = {
  /** The scope these identifiers were confirmed in, such as `kubernetes:production`. A mapping confirmed in one scope is never reused in another. */
  scope: string
  /** Confirmed renames: a deployed identity, scope-prefixed, and the block it is. */
  mappings: Record<string, string>
  /** Differences put aside on purpose, by identity key. The key names the block kind, so a material change to the same name is raised again. */
  ignored: string[]
  /** What the last reconciliation saw, for the freshness reading (roadmap #174). */
  last?: { at: string; unresolved: number; partial: boolean }
}

/** A match a person confirmed against an observation from one source and environment. */
export type ResourceMatch = {
  source: string
  environment: string
  resourceId: string
  block: string
  name: string
  observedAt: string
  revision?: string
}

/** The standing of a decision: a superseded one is kept for its rationale, not as a claim about the present. */
export type DecisionStatus = 'accepted' | 'superseded'

/** One architecture decision, kept beside what it was about (roadmap #172). */
export type Decision = {
  id: string
  /** The id of the block or connection it was about — or the literal `diagram` for the drawing itself. */
  target: string
  /** One sentence: what was decided. */
  statement: string
  context?: string
  tradeoffs?: string
  /** A link to the ADR that says more. Opens only where `safeHref` allows it. */
  link?: string
  /** When it was decided, as an ISO date, when one was given. */
  date?: string
  status: DecisionStatus
  /** The decision this one replaces, which stays in the file for its rationale. */
  supersedes?: string
}

/** What making a decision needs; the rest is the model's to give. */
export type DecisionInput = Pick<Decision, 'statement'> & Partial<Pick<Decision, 'context' | 'tradeoffs' | 'link' | 'date'>>

/** The block library a type was added from and its version there. The checksum is of the type as it was added, to tell when it was changed since. */
export type BlockSource = { library: string; name: string; version: string; checksum: string }

/** Who is responsible for one aspect of a system, as typed: a person or a team. It is information only and gives nobody any rights. */
export type Responsibility = { aspect: string; responsible: string }

/** A block that stands for a published system, by the id of its team link. The id alone opens nothing: the reader needs access. */
export type LinkedSystem = { block: string; link: string; target?: { diagram?: string; block: string } }

export type Model = {
  concerns?: import('./concerns.ts').Concern[]
  version: 1
  nodes: ModelNode[]
  edges: ModelEdge[]
  layout: Record<string, Layout>
  /** Manual routing adjustments for connections, by edge id. Left out when every connection is auto-routed. */
  edgeLayout?: Record<string, EdgeLayout>
  /** Dismissed findings, each written as "ruleId:targetId". */
  dismissed: string[]
  /** Why each question was put aside, by the question's key. Left out until a reason is given. */
  dismissalNotes?: Record<string, string>
  /** The packs the diagram was drawn with. Core is always active and comes first. */
  packs: PackRef[]
  /** The layers of the diagram, in the order their bands are drawn. Left out when there are none. */
  layers?: Layer[]
  /** The stories the diagram tells, step by step. Left out when there are none. */
  flows?: Flow[]
  /** Words left beside the drawing, each pinned to a block, a connection or a question, with who wrote them and when. */
  comments?: Comment[]
  /** Block types this drawing defines, each a kind of a core type. Twenty at most. */
  blocks?: PaletteEntry[]
  /** The block library each defined type came from, by the id of the type. Left out when none came from one. */
  blockSources?: Record<string, BlockSource>
  blockShapes?: BlockShapes
  /** The id of the challenge the diagram was opened from. A version that does not know it keeps it as it is. */
  challenge?: string
  /** The level the diagram is drawn at, from C4: the system in its surroundings, its containers, or the parts of one. Left out when it is none of them. */
  level?: DiagramLevel
  /** Who last marked this diagram as checked and on what date (spec 19, N.5). */
  checked?: DiagramChecked
  /**
   * Ownership and operational link defaults for the whole diagram (roadmap #166): what a block
   * that names nothing inherits, after its parent groups. Left out when empty. Edited with
   * nothing selected.
   */
  about?: BlockAbout
  /** Who is responsible for each aspect of the system. Two entries may name one aspect. Left out when there are none. */
  responsibilities?: Responsibility[]
  /**
   * What the system says of itself in the overview (roadmap #206): its purpose, and the journeys
   * that stand for its outcomes, in the order a maintainer chose. Written on the system's top
   * diagram, so it travels with the whole system. Left out until a maintainer writes any of it.
   */
  overview?: OverviewMeta
  /** Architecture decisions kept beside what they were about (roadmap #172). Left out when there are none. */
  decisions?: Decision[]
  /**
   * Requirement excerpts copied from a document kept elsewhere (spike for #1551), pinned to the blocks
   * they speak about. THROWAWAY PROTOTYPE for the three-arm validation test: nothing in the app edits
   * these yet, and a shared copy leaves them out. Left out when there are none.
   */
  requirements?: RequirementExcerpt[]
  /**
   * The bindings of accepted decisions to the pairs of stable ids they speak about (#1124): which one service
   * may reach straight into which one database. Kept exactly as the file carries them; read them only through
   * `readDecisionBindings`, since a record this version does not read stays here so its check is never cleared.
   * Left out until a person binds a decision.
   */
  decisionBindings?: unknown
  /** Links from the diagram itself to records kept elsewhere. Left out when there are none. */
  externalLinks?: ExternalLink[]
  /** What the last import of a deployed snapshot confirmed (roadmap #171): the scope, the renames it
   * was told about, the differences put aside, and what the last import saw. Left out until an import
   * is confirmed. No raw infrastructure file or credential is ever kept here — only these identifiers. */
  deployed?: DeployedMemory
  /** Confirmed inventory resource IDs and their blocks, scoped to a source and environment. */
  resourceMatches?: ResourceMatch[]
  /** The blocks that stand for a system another team published. Left out when there are none. Read it through `linkedSystemOf`. */
  linkedSystems?: LinkedSystem[]
  /** The compact baseline marking the diagram as checked recorded (roadmap #173): what the drawing
   * meant then, so the live drawing can be compared against it. Left out on diagrams checked before
   * baselines were kept, which are said to have no comparison available. */
  reviewBaseline?: { at: string; by: string; snapshot: string }
  /** Optional rules (off by default) switched on for this diagram. Left out when empty. */
  enabledRules?: string[]
  /** The policies applied to this diagram, whose questions are part of its review. Left out when there are none. */
  policies?: Policy[]
  /** Evidence and decisions about the checks of policies, exactly as they were written. Read them only through `readPolicyRecords`. */
  policyRecords?: unknown
  [key: string]: unknown
}

export const STEP_TYPES = ['intro', 'message', 'response', 'process', 'timeout', 'retry', 'fallback', 'note', 'conclusion'] as const
export type StepType = typeof STEP_TYPES[number]

export const SCENE_PURPOSES = ['Problem', 'Requirement', 'User action', 'Implementation', 'Decision', 'Trade-off', 'Outcome'] as const
export type Scene = {
  purpose: typeof SCENE_PURPOSES[number]
  heading: string
  durationMs?: number
  implementations?: string[]
  open?: true
  missingFocus?: true
}

/**
 * One beat of a flow's story. It names blocks and connections by id. One that is not in the
 * diagram is left out when the file is read, with a warning, and skipped when the flow plays.
 */
export type Step = {
  scene?: Scene
  id: string
  type: StepType
  /** What the audience reads for this step, in plain words. */
  caption: string
  /** Who is acting, such as a patient or a billing system. */
  actor?: string
  /** The connection the step travels along, for the types that move along one. */
  edge?: string
  /** The blocks lit up during the step. A step that works on a block, such as a process, names it here. */
  nodes?: string[]
  /** The blocks shown as out of action. */
  failedNodes?: string[]
  /** Steps that play at the same time as this one. */
  parallel?: Step[]
  /** The id of the diagram this step belongs to, when it is not the scenario's own diagram. */
  diagram?: string
  /** The step goes into the diagram opened by a block it lights. */
  into?: boolean
  /** The step comes back up one level, to the diagram above. */
  out?: boolean
}

/**
 * A named scenario: an ordered list of steps. A variant keeps the start of the flow it varies: it
 * names that flow in `base` and the step it branches after, so the shared steps are edited once.
 */
export type Flow = {
  brief?: true
  id: string
  name: string
  steps: Step[]
  base?: string
  branchAfter?: string
  /** Links to records kept elsewhere. */
  externalLinks?: ExternalLink[]
}
