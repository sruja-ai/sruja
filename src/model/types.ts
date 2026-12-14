/** A value that can live in the JSON file. */
export type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue }

/** Properties of a block or a connection. Which keys are meaningful is defined by a pack. */
export type Props = Record<string, JsonValue>

/** Where a block sits on the canvas, in flow units. Kept apart from what the block means. */
export type Layout = { x: number; y: number; w: number; h: number }

export type ModelNode = {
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
  /**
   * The id of another diagram that says more about this block: what is inside it, or where it sits
   * among its neighbours. The block then carries a marker that opens that diagram.
   */
  opens?: string
  /**
   * This block only stands for one that is drawn in full in another diagram, which it opens. The
   * rules ask nothing about it here: they ask where it is drawn in full.
   */
  standIn?: boolean
}

/** How a connection is drawn. One that says nothing is drawn "smooth". */
export type LineStyle = 'smooth' | 'straight' | 'curved' | 'angled'

export type ModelEdge = {
  id: string
  from: string
  to: string
  props: Props
  line?: LineStyle
  /** A few words shown on the connection, such as what it carries. */
  label?: string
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
export type Model = {
  version: 1
  nodes: ModelNode[]
  edges: ModelEdge[]
  layout: Record<string, Layout>
  /** Dismissed findings, each written as "ruleId:targetId". */
  dismissed: string[]
  /** The packs the diagram was drawn with. Core is always active and comes first. */
  packs: PackRef[]
  /** The layers of the diagram, in the order their bands are drawn. Left out when there are none. */
  layers?: Layer[]
  /** The stories the diagram tells, step by step. Left out when there are none. */
  flows?: Flow[]
  /** The id of the challenge the diagram was opened from. A version that does not know it keeps it as it is. */
  challenge?: string
  [key: string]: unknown
}

/** What kind of beat a step of a flow is. It decides how the step is shown while the flow plays. */
export type StepType = 'intro' | 'message' | 'response' | 'process' | 'timeout' | 'retry' | 'fallback' | 'note' | 'conclusion'

/**
 * One beat of a flow's story. It names blocks and connections by id. One that is not in the
 * diagram is left out when the file is read, with a warning, and skipped when the flow plays.
 */
export type Step = {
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
  /** The step goes into the diagram opened by a block it lights. The step after it is back in this diagram. */
  into?: boolean
}

/**
 * A named scenario: an ordered list of steps. A variant keeps the start of the flow it varies: it
 * names that flow in `base` and the step it branches after, so the shared steps are edited once.
 */
export type Flow = {
  id: string
  name: string
  steps: Step[]
  base?: string
  branchAfter?: string
}
