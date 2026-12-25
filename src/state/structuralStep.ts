import type { Viewport } from '@xyflow/react'
import type { Stop, StoredDiagram, SystemRecord } from '../io/storage.ts'
import type { Model } from '../model/types.ts'

/** Where the visitor stood when the step found them or left them. */
export type OpenSpot = { id: string; trail: Stop[]; viewport: Viewport | null }

/** One diagram the step touched: what was there before, what was there after, either of them none. */
export type DiagramChange = { id: string; before: StoredDiagram | null; after: StoredDiagram | null }

export type StructuralStep = {
  /** The order the step came in, against the diagrams' own changes. */
  seq: number
  /** What the step did, in a few words, for the tests and the console. */
  label: string
  diagrams: DiagramChange[]
  systemsBefore: Record<string, SystemRecord>
  systemsAfter: Record<string, SystemRecord>
  /** Where to put the visitor back. None when the step did not move them. */
  openBefore: OpenSpot | null
  openAfter: OpenSpot | null
  /** A zoom-in's child: its step back takes the child only while nothing has been drawn in it. */
  blankChild?: string
  /**
   * Taking back the making of a block that has an inside: the content entry the undo spent, held
   * here so redo puts it back where the diagram's own history expects it.
   */
  content?: { diagramId: string; entry: Model; seq?: number }
  /**
   * A step that stands for a taking-back — the compound that removes a block together with the
   * inside it had gained. It enters the forward pile, not the back one: doing it again puts what it
   * found back, and taking it back does what it did.
   */
  reversed?: boolean
  /**
   * Blocks moved out of the diagram `from` into the new diagram `to`. Undo says why this cannot be taken back: either
   * diagram may have changed since, so putting the old drawing back could lose edits or leave two copies of the blocks.
   */
  movedOut?: { from: string; to: string }
}
