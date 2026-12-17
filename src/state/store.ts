import { create } from 'zustand'
import { copyOf } from '../model/clipboard.ts'
import type { Clipboard, Pasted } from '../model/clipboard.ts'
import { pasted } from '../model/clipboard.ts'
import type { Layer, Model, Props, Step } from '../model/types.ts'
import type { DiagramLevel } from '../model/levels.ts'
import { emptyModel, idPrefix, nextId } from '../model/defaults.ts'
import * as ops from '../model/ops.ts'
import { tidyDiagram } from '../model/tidy.ts'
import type { TidyDirection } from '../model/tidy.ts'
import type { PaletteEntry } from '../packs/types.ts'
import { alignBlocks, distributeBlocks, orderBlocks, setLocked } from '../model/arrange.ts'
import { absoluteOf, canJoin, descendants, dropNode, groupSelection, storedOf } from '../model/groups.ts'
import { NOTE_TYPE, isNote } from '../model/notes.ts'
import * as flows from '../model/flows.ts'
import * as layers from '../model/layers.ts'
import type { LayerPatch } from '../model/layers.ts'
import { ungroup } from '../model/ops.ts'
import { separateOverlaps } from '../model/overlaps.ts'
import type { Align, Order, Spread } from '../model/arrange.ts'
import { moveBlocks, resizeBlock, updateBlocks, updateConnections } from '../model/ops.ts'
import type { BlockPatch, EdgePatch, Move, Point, Size } from '../model/ops.ts'
import type { Finding } from '../rules/types.ts'
import { questionKey, mergeFindings, runRules } from '../rules/engine.ts'
import { findingKey } from '../rules/types.ts'
import type { PackManifest } from '../packs/types.ts'
import { besidesCore, packRegistry, packsOfModel } from '../packs/registry.ts'
import type { Registry } from '../packs/registry.ts'
import { emptyHistory, record, redo, undo } from './history.ts'
import { useUi } from './ui.ts'
import type { History } from './history.ts'

/** Why a pack could not be switched on, in a sentence. */
type PackChange = { ok: true } | { ok: false; error: string }

export type DiagramState = {
  /** The diagram, as plain JSON. */
  model: Model
  /** The packs whose blocks, properties and rules are active: core, then those the model lists and that can be used. */
  packs: readonly PackManifest[]
  /** What the rules ask about the current model, most severe first. */
  findings: Finding[]
  history: History
  /** The model as it was before the drag or resize under way, if there is one. */
  gesture: Model | null
  /** Whether a diagram has been put on the canvas at all. False from the store's birth until `openReady` — the window where an empty canvas means not loaded, not emptied. */
  putOnScreen: boolean

  /**
   * Adds a block and returns its id, so the canvas can select it. With `connectFrom`, a connection from that block comes in the
   * same step. A new note opens for writing at once.
   */
  addBlock: (type: string, at: Point, connectFrom?: string) => string
  addConnection: (from: string, to: string) => void
  updateBlock: (id: string, patch: BlockPatch) => void
  updateConnection: (id: string, props: Props, removeProps?: readonly string[]) => void
  /** Changes which blocks a connection joins, how it is drawn, or its properties. */
  updateEdge: (id: string, patch: EdgePatch) => void
  /** Sets a property on every block and connection named, in one undo step. */
  setProperties: (nodeIds: readonly string[], edgeIds: readonly string[], props: Props, removeProps?: readonly string[]) => void
  /** Removes what is named. What was inside a removed group is kept: it moves up one level. */
  removeElements: (nodeIds: readonly string[], edgeIds: readonly string[]) => void
  /** Removes what is named, with everything inside any group among it. */
  removeWithContents: (nodeIds: readonly string[], edgeIds: readonly string[]) => void
  /** Puts a question aside or brings it back. A question asked of several blocks can be put aside whole. */
  setDismissed: (key: string | readonly string[], dismissed: boolean) => void
  setDismissalNote: (key: string, note: string) => void
  /** The level the diagram is drawn at, from C4 (spec 12). None of them: it is taken away. */
  setLevel: (level: DiagramLevel | undefined) => void
  /** Marks the open diagram as checked by `by` today (or at `at`). */
  markChecked: (by: string, at?: string) => void
  /** Turns an optional rule (off by default) on or off for this diagram. */
  setRuleEnabled: (ruleId: string, on: boolean) => void
  addComment: (target: string, author: string, text: string, at?: string) => void
  /** Lays the drawing out when the person asks for it (spec 09). One undo step. With a selection, only what is selected is laid out. */
  tidy: (direction: TidyDirection, only?: readonly string[]) => Promise<void>
  /** Defines a block type in the drawing (spec 10). One undo step. Says what went wrong, if it did. */
  defineBlockType: (entry: PaletteEntry) => string[]
  /** Takes a block type away: its blocks become plain blocks of the kind they extended, or go with it. One undo step. */
  removeBlockType: (type: string, withBlocks: 'plain' | 'blocks') => void
  updateComment: (id: string, text: string) => void
  removeComment: (id: string) => void
  /** Draws a new group round the blocks named, and selects the group. Only the outermost blocks go into it. */
  group: (ids: readonly string[]) => void
  /** Takes the groups named away and leaves their contents where they are, one level up. The selection is left as it is. */
  ungroup: (ids: readonly string[]) => void
  /** Adds a layer at the end of the order, and adds nothing to the file while there are none. */
  addLayer: () => void
  /** Adds the layers given that the diagram does not have yet, after its own. For the ones a pack offers. */
  addLayers: (offered: readonly Layer[]) => void
  updateLayer: (id: string, patch: LayerPatch) => void
  /** Takes a layer away. The blocks that were in it are in no layer after that. */
  removeLayer: (id: string) => void
  /** Moves a layer one place along the order. */
  moveLayer: (id: string, direction: -1 | 1) => void
  /** Puts a block in a layer, or in none. */
  setLayer: (nodeId: string, layerId: string | null) => void
  /** Moves apart the blocks and groups that sit on top of each other. One undo step, and no change at all when none can move. */
  separate: () => void
  /** Adds an empty flow and returns its id. */
  addFlow: (name?: string) => string
  renameFlow: (id: string, name: string) => void
  duplicateFlow: (id: string) => void
  /** Takes a flow away. A variant of it keeps its own steps. */
  removeFlow: (id: string) => void
  /** Adds a step to a flow, at the end or at a place among its own steps, and returns its id. */
  addStep: (flowId: string, step: Omit<Step, 'id'>, at?: number) => string
  /** Adds a step that plays at the same time as another, and returns its id. */
  addParallelStep: (flowId: string, stepId: string, step: Omit<Step, 'id'>) => string
  /** Adds a variant of a flow, which plays the same steps up to one of them and then its own, and returns its id. */
  addVariant: (flowId: string, branchAfter?: string) => string
  /** Changes a step. A field set to undefined is taken away. */
  updateStep: (flowId: string, stepId: string, patch: Partial<Step>) => void
  removeStep: (flowId: string, stepId: string) => void
  /** Moves a step one place along the flow. */
  moveStep: (flowId: string, stepId: string, by: -1 | 1) => void
  /** What is named, ready to be put somewhere else. Reads the diagram and changes nothing. */
  copy: (nodeIds: readonly string[]) => Clipboard
  /** Puts what was copied back with new ids and selects nothing itself. One undo step. With `keepIds`, a cut's ids come back as they were. */
  paste: (clipboard: Clipboard, at?: Point, keepIds?: boolean) => Pasted
  /** Copies the blocks named and pastes them straight back, a little to the side. One undo step. */
  duplicate: (nodeIds: readonly string[], at?: Point) => Pasted
  /** Switches a pack on or off. A pack is part of the diagram, so this is a change like any other: saved with it, and undoable. */
  setPackActive: (id: string, on: boolean) => Promise<PackChange>
  /** Swaps in another diagram, for example one that was uploaded. The old one stays undoable. */
  replace: (model: Model) => Promise<void>
  /** Ensures packs listed by `model` are loaded before replacing the open diagram. */
  prepare: (model: Model) => Promise<void>
  /** Replaces the open diagram synchronously once its packs are ready. */
  openReady: (model: Model, kept?: History) => void
  /** Puts a diagram on screen as if it had always been there, with only the steps given to undo: the ones kept for it from an earlier visit in this tab. */
  open: (model: Model, kept?: History) => Promise<void>
  /** Puts a model on screen as part of a structural step: no history entry of its own, so the step is the one undo of the whole change. */
  assume: (model: Model) => void
  /** Lines blocks up, or spaces them out evenly. Locked blocks stay where they are. */
  alignBlocks: (ids: readonly string[], how: Align) => void
  distributeBlocks: (ids: readonly string[], how: Spread) => void
  /** Brings blocks in front of the others, or sends them behind. */
  orderBlocks: (ids: readonly string[], where: Order) => void
  /** Locks or unlocks blocks, so they are not moved by accident. */
  setLocked: (ids: readonly string[], locked: boolean) => void
  /** Groups the moves or resizes between `beginGesture` and `endGesture` into one undo step. */
  beginGesture: () => void
  gestureMove: (moves: readonly Move[]) => void
  gestureResize: (id: string, size: Size) => void
  /**
   * Puts a dragged block at a point on the canvas, in the group its middle lands in. Part of the
   * drag's undo step. With `withLayer`, the block also goes into the layer whose band it lands in,
   * or into none, as it is when the bands are showing.
   */
  gestureDrop: (id: string, at: Point, withLayer?: boolean) => void
  endGesture: () => void
  /**
   * Makes a block exactly tall enough for its words. It is not a step of its own in the history:
   * the room the words need is part of the change that made them need it.
   */
  settleBlock: (id: string, height: number) => void
  undo: () => void
  redo: () => void
}

/** A fresh diagram with only the core pack active. A registry can be given, so tests can supply their own packs. */
export function createInitialState(registry: Registry = packRegistry): DiagramState {
  // Which packs a diagram runs with follows from the list it carries, so it is worked out afresh every time a model is set.
  /** What the store holds once a drawing has been put on the canvas — its packs, its findings, nothing pending, and the canvas no longer waiting for one: from here an empty canvas is an emptied drawing, not a page still bringing one in. */
  const broughtOn = (model: Model, kept: History) => ({
    ...shown(model),
    history: kept,
    gesture: null,
    putOnScreen: true,
  })

  const shown = (model: Model) => {
    const packs = packsOfModel(model, registry)
    // The rules read the pack made up for the drawing's own block types, beside the packs of the file.
    const findings = runRules(model, packs)
    // A question answered with a comment (spec 15) is no longer asked: its answer sits on its card and beside its block,
    // and taking the answer away asks it again. Each finding is known by the card the review groups it into.
    const answered = new Set((model.comments ?? []).map((comment) => comment.target))
    if (answered.size === 0) return { model, packs, findings }
    const cardOf = new Map<string, string>()
    for (const question of mergeFindings(findings)) {
      const key = questionKey(question)
      for (const finding of question.findings) cardOf.set(findingKey(finding), key)
    }
    return { model, packs, findings: findings.filter((finding) => !answered.has(cardOf.get(findingKey(finding)) ?? '')) }
  }

  // Every lasting change goes through here: the earlier model goes into history, and the rules are asked again.
  // A change that leaves the diagram as it was (setting a property to the value it already had) is not an undo step.
  const commit = (model: Model) => {
    const state = useDiagram.getState()
    if (sameDiagram(model, state.model)) return
    useDiagram.setState({ ...shown(model), gesture: null, history: record(closing(state), state.model) })
    historyWatch?.recorded()
  }
  const change = (op: (model: Model, packs: readonly PackManifest[]) => Model) => {
    const state = useDiagram.getState()
    commit(op(state.model, state.packs))
  }
  // A block let go where a band is goes into that layer, when the bands are showing. A note is beside the diagram, and goes in no layer.
  const banded = (model: Model, id: string): Model => {
    if (!useUi.getState().layersShown || model.nodes.some((node) => node.id === id && isNote(node))) return model
    return layers.setLayer(model, id, layers.layerAt(model, id, absoluteOf(model, id)))
  }

  // Opening and replacing wait for the bundled packs when the diagram lists one, so a pack is never
  // missed because it was still loading. A diagram with no other pack does not make them load at all.
  const listed = async (model: Model) => {
    if (besidesCore(model.packs).length > 0) await registry.whenLoaded()
  }

  return {
    ...shown(emptyModel()),
    history: emptyHistory(),
    gesture: null,
    putOnScreen: false,

    addBlock: (type, at, connectFrom) => {
      const state = useDiagram.getState()
      const id = nextId(state.model, idPrefix(state.packs, type))
      change((model, packs) => {
        const added = ops.addBlock(model, type, at, packs)
        return banded(connectFrom ? ops.addConnection(added, connectFrom, id, packs) : added, id)
      })
      // A note arrives with nothing in it: it opens for writing, with the caret already in it.
      if (type === NOTE_TYPE) useUi.getState().setRenaming(id)
      return id
    },
    addConnection: (from, to) => {
      const state = useDiagram.getState()
      // Nothing that cannot be joined is joined, such as a note, and nothing is said: there is no such connection to make.
      if (!canJoin(state.model, from, to)) return
      const next = ops.addConnection(state.model, from, to, state.packs)
      if (next !== state.model) {
        commit(next)
        return
      }
      // The two blocks are already joined just so. Say it, and show the connection that is there.
      const existing = state.model.edges.find((edge) => edge.from === from && edge.to === to)
      if (existing) useUi.getState().select({ edges: [existing.id] }, { keepTab: true })
      useUi.getState().toast('info', 'These blocks are already joined, so nothing was added.', {
        detail: 'To have a second connection between them, first change what the first one carries.',
      })
    },
    updateBlock: (id, patch) => change((model) => ops.updateBlock(model, id, patch)),
    updateConnection: (id, props, removeProps) => change((model) => ops.updateConnection(model, id, props, removeProps)),
    updateEdge: (id, patch) => change((model) => ops.updateEdge(model, id, patch)),
    setProperties: (nodeIds, edgeIds, props, removeProps) =>
      change((model) => updateConnections(updateBlocks(model, nodeIds, { props, removeProps }), edgeIds, props, removeProps)),
    removeElements: (nodeIds, edgeIds) => change((model) => ops.removeElements(model, nodeIds, edgeIds)),
    removeWithContents: (nodeIds, edgeIds) => change((model) => ops.removeElements(model, [...nodeIds, ...nodeIds.flatMap((id) => descendants(model, id))], edgeIds)),
    setDismissed: (key, dismissed) => change((model) => ops.setDismissed(model, key, dismissed)),
    setDismissalNote: (key, note) => change((model) => ops.setDismissalNote(model, key, note)),
    setLevel: (level) => change((model) => ops.setLevel(model, level)),
    markChecked: (by, at = new Date().toISOString().slice(0, 10)) =>
      change((model) => {
        const who = by.trim()
        if (who === '') return model
        return { ...model, checked: { by: who, at } }
      }),
    setRuleEnabled: (ruleId, on) =>
      change((model) => {
        const current = new Set(model.enabledRules ?? [])
        if (on) current.add(ruleId)
        else current.delete(ruleId)
        const nextList = [...current]
        if (nextList.length === 0) {
          const { enabledRules: _gone, ...rest } = model
          return rest
        }
        return { ...model, enabledRules: nextList }
      }),
    addComment: (target, author, text, at) => change((model) => ops.addComment(model, target, author, text, at)),
    tidy: async (direction, only) => {
      // The places are laid over the drawing as it is by the time the library answers, so nothing
      // edited while it runs is lost. One that could not be made is said, and the drawing is left alone.
      const before = useDiagram.getState().model
      let tidied: Model
      try {
        tidied = await tidyDiagram(before, direction, only === undefined ? {} : { only })
      } catch {
        useUi.getState().toast('error', 'The drawing could not be laid out. Nothing moved.')
        return
      }
      const now = useDiagram.getState().model
      // A block taken away while the library ran leaves no position behind: only what is still in
      // the drawing is laid in from the places it worked out.
      const still = new Set(now.nodes.map((node) => node.id))
      const places = Object.fromEntries(Object.entries(tidied.layout).filter(([id]) => still.has(id)))
      commit({ ...now, layout: { ...now.layout, ...places } })
    },
    defineBlockType: (entry) => {
      const { model, warnings } = ops.defineBlockType(useDiagram.getState().model, entry)
      commit(model)
      return warnings
    },
    removeBlockType: (type, withBlocks) => change((model) => ops.removeBlockType(model, type, withBlocks)),
    updateComment: (id, text) => change((model) => ops.updateComment(model, id, text)),
    removeComment: (id) => change((model) => ops.removeComment(model, id)),
    copy: (nodeIds) => copyOf(useDiagram.getState().model, nodeIds),
    paste: (clipboard, at, keepIds) => {
      const state = useDiagram.getState()
      const result = pasted(clipboard, state.model, state.packs, at, keepIds === true)
      commit(result.model)
      return result
    },
    duplicate: (nodeIds, at) => {
      const state = useDiagram.getState()
      const result = pasted(copyOf(state.model, nodeIds), state.model, state.packs, at)
      commit(result.model)
      return result
    },
    setPackActive: async (id, on) => {
      await registry.whenLoaded()
      const status = registry.status(id)

      if (on && status.state !== 'ready') {
        return {
          ok: false,
          error:
            status.state === 'missing'
              ? `The pack "${id}" is not installed in this copy of the app.`
              : `The pack "${id}" could not be loaded: ${status.problems[0]}.`,
        }
      }
      const pack = status.state === 'ready' ? status.pack : undefined
      const next = ops.setPackActive(useDiagram.getState().model, on && pack ? { id, version: pack.version } : id, on)

      // The pack is installed, but it repeats a rule id that is already active.
      const refused = on ? registry.activeFor(next.packs).leftOut.find((leftOut) => leftOut.id === id) : undefined
      if (refused && pack) return { ok: false, error: `${pack.name} ${refused.reason}` }

      commit(next)
      return { ok: true }
    },
    replace: async (model) => {
      await listed(model)
      commit(model)
    },
    prepare: (model) => listed(model),
    openReady: (model, kept) => {
      useDiagram.setState(broughtOn(model, kept ?? emptyHistory()))
    },
    open: async (model, kept) => {
      await listed(model)
      // The restore's way in, and every other putting of a drawing on a canvas that was waiting for
      // one: the same initialization `openReady` does, for an empty canvas here means the same thing.
      useDiagram.setState(broughtOn(model, kept ?? emptyHistory()))
    },
    assume: (model) => {
      useDiagram.setState({ ...shown(model), gesture: null })
    },

    alignBlocks: (ids, how) => change((model) => alignBlocks(model, ids, how)),
    distributeBlocks: (ids, how) => change((model) => distributeBlocks(model, ids, how)),
    orderBlocks: (ids, where) => change((model) => orderBlocks(model, ids, where)),
    setLocked: (ids, locked) => change((model) => setLocked(model, ids, locked)),

    group: (ids) => {
      const before = useDiagram.getState().model
      const next = groupSelection(before, ids)
      commit(next)
      // The new group is the one block that was not there before.
      const created = next.nodes.find((node) => !before.nodes.some((had) => had.id === node.id))
      if (created) useUi.getState().select({ nodes: [created.id] })
    },
    ungroup: (ids) => change((model) => ungroup(model, ids)),

    addLayer: () => change((model) => layers.addLayer(model)),
    addLayers: (offered) => change((model) => layers.addLayers(model, offered)),
    updateLayer: (id, patch) => change((model) => layers.updateLayer(model, id, patch)),
    removeLayer: (id) => {
      change((model) => layers.removeLayer(model, id))
      // Nothing can be highlighted if it is no longer there.
      if (useUi.getState().layerFocus === id) useUi.getState().setLayerFocus(null)
    },
    moveLayer: (id, direction) => change((model) => layers.moveLayer(model, id, direction)),
    setLayer: (nodeId, layerId) => change((model) => layers.setLayer(model, nodeId, layerId)),
    separate: () => change((model) => separateOverlaps(model)),

    addFlow: (name) => {
      const next = flows.addFlow(useDiagram.getState().model, name)
      commit(next)
      return next.flows?.at(-1)?.id ?? ''
    },
    renameFlow: (id, name) => change((model) => flows.renameFlow(model, id, name)),
    duplicateFlow: (id) => change((model) => flows.duplicateFlow(model, id)),
    removeFlow: (id) => change((model) => flows.removeFlow(model, id)),
    addStep: (flowId, step, at) => {
      const before = useDiagram.getState().model
      const id = flows.nextStepId(before)
      const next = flows.addStep(before, flowId, step, at)
      if (next === before) return ''
      commit(next)
      return id
    },
    addParallelStep: (flowId, stepId, step) => {
      const before = useDiagram.getState().model
      const id = flows.nextStepId(before)
      const next = flows.addParallelStep(before, flowId, stepId, step)
      if (next === before) return ''
      commit(next)
      return id
    },
    addVariant: (flowId, branchAfter) => {
      const before = useDiagram.getState().model
      const next = flows.addVariant(before, flowId, branchAfter)
      commit(next)
      return next.flows?.at(-1)?.id ?? ''
    },
    updateStep: (flowId, stepId, patch) => change((model) => flows.updateStep(model, flowId, stepId, patch)),
    removeStep: (flowId, stepId) => change((model) => flows.removeStep(model, flowId, stepId)),
    moveStep: (flowId, stepId, by) => change((model) => flows.moveStep(model, flowId, stepId, by)),

    beginGesture: () => {
      if (!useDiagram.getState().gesture) useDiagram.setState({ gesture: useDiagram.getState().model })
    },
    // While a drag is under way the model follows the pointer, but nothing is recorded yet.
    gestureMove: (moves) => {
      const state = useDiagram.getState()
      useDiagram.setState({ model: moveBlocks(state.model, moves), gesture: state.gesture ?? state.model })
    },
    gestureResize: (id, size) => {
      const state = useDiagram.getState()
      useDiagram.setState({ model: resizeBlock(state.model, id, size), gesture: state.gesture ?? state.model })
    },
    gestureDrop: (id, at, withLayer = false) => {
      const state = useDiagram.getState()
      const moved = dropNode(state.model, id, at)
      useDiagram.setState({ model: withLayer ? banded(moved, id) : moved, gesture: state.gesture ?? state.model })
    },
    // Nothing is recorded if the drag or resize ended where it started.
    endGesture: () => {
      const { gesture, model, history } = useDiagram.getState()
      if (!gesture) return
      if (sameDiagram(gesture, model)) {
        useDiagram.setState({ gesture: null })
        return
      }
      useDiagram.setState({ gesture: null, history: record(history, gesture) })
      historyWatch?.recorded()
    },
    settleBlock: (id, height) => {
      const { model } = useDiagram.getState()
      if (model.nodes.some((node) => node.id === id) && model.layout[id]?.h !== height) {
        useDiagram.setState({ model: resizeBlock(model, id, { w: storedOf(model, id).w, h: height }) })
      }
    },

    undo: () => {
      const { history, model } = useDiagram.getState()
      const step = undo(history, model)
      if (step) {
        useDiagram.setState({ ...shown(step.model), history: step.history })
        historyWatch?.takenBack()
      }
    },
    redo: () => {
      const { history, model } = useDiagram.getState()
      const step = redo(history, model)
      if (step) {
        useDiagram.setState({ ...shown(step.model), history: step.history })
        historyWatch?.doneAgain()
      }
    },
  }
}

/**
 * What the diagrams store is told whenever this store's history moves, so the order of every change
 * — a diagram's own and a structural step's — can be kept in one place and "take that back" can
 * answer to the newer of the two. Nothing is told when a model is put on screen without a step.
 */
export type HistoryWatch = { recorded: () => void; takenBack: () => void; doneAgain: () => void }
let historyWatch: HistoryWatch | null = null
export function watchHistory(watch: HistoryWatch | null): void {
  historyWatch = watch
}

export const useDiagram = create<DiagramState>(() => createInitialState())

/** Every change makes new objects, so two diagrams are compared by what they hold rather than by identity. */
function sameDiagram(a: Model, b: Model): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}

/**
 * The history to record onto. A move or resize that is still open when another change comes in
 * (a block nudged with the arrow keys, then something deleted) is finished first, so each is its own step.
 */
function closing(state: DiagramState): History {
  if (!state.gesture || sameDiagram(state.gesture, state.model)) return state.history
  return record({ past: state.history.past, future: [] }, state.gesture)
}
