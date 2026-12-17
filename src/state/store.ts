import { create } from 'zustand'
import type { BlockAbout, Model, Props } from '../model/types.ts'
import type { DecisionInput } from '../model/decisions.ts'
import type { DiagramLevel } from '../model/levels.ts'
import { emptyModel, idPrefix, nextId } from '../model/defaults.ts'
import * as ops from '../model/ops.ts'
import { tidyDiagram } from '../model/tidy.ts'
import type { TidyDirection } from '../model/tidy.ts'
import type { PaletteEntry } from '../packs/types.ts'
import { alignBlocks, distributeBlocks, orderBlocks, setLocked } from '../model/arrange.ts'
import type { Align, Order, Spread } from '../model/arrange.ts'
import { absoluteOf, canJoin, descendants, groupSelection, storedOf } from '../model/groups.ts'
import { NOTE_TYPE, isNote } from '../model/notes.ts'
import * as layers from '../model/layers.ts'
import { ungroup } from '../model/ops.ts'
import { separateOverlaps } from '../model/overlaps.ts'
import { resizeBlock, updateBlocks, updateConnections } from '../model/ops.ts'
import type { BlockPatch, EdgePatch, Point } from '../model/ops.ts'
import type { Finding } from '../rules/types.ts'
import { questionKey, mergeFindings, runRules } from '../rules/engine.ts'
import { findingKey } from '../rules/types.ts'
import type { PackManifest } from '../packs/types.ts'
import { besidesCore, packRegistry, packsOfModel } from '../packs/registry.ts'
import { withReadinessProfile } from '../packs/core/readiness.ts'
import * as decisions from '../model/decisions.ts'
import { structuralSnapshot } from '../io/reviewDelta.ts'
import type { Registry } from '../packs/registry.ts'
import { emptyHistory, record, sameDiagram } from './history.ts'
import { useUi } from './ui.ts'
import type { History } from './history.ts'
import { createClipboardSlice } from './storeClipboard.ts'
import type { ClipboardSlice } from './storeClipboard.ts'
import { createFlowsSlice } from './storeFlows.ts'
import type { FlowsSlice } from './storeFlows.ts'
import { createGesturesSlice } from './storeGestures.ts'
import type { GesturesSlice } from './storeGestures.ts'
import { createHistorySlice } from './storeHistory.ts'
import type { HistorySlice } from './storeHistory.ts'
import { createLayersSlice } from './storeLayers.ts'
import type { LayersSlice } from './storeLayers.ts'

/** Why a pack could not be switched on, in a sentence. */
type PackChange = { ok: true } | { ok: false; error: string }

/**
 * The diagram: its blocks, connections, groups, layers and flows as one model, and everything the
 * interface needs to edit it. One zustand store, composed of one slice per concern into the one
 * hook — the clipboard, the flows, the layers, the gestures and the undo walk live beside the core,
 * which holds the model's own editing and the lasting-change machinery every slice funnels through.
 */
export type DiagramState = ClipboardSlice &
  FlowsSlice &
  GesturesSlice &
  HistorySlice &
  LayersSlice & {
    /** The diagram, as plain JSON. */
    model: Model
    /** The packs whose blocks, properties and rules are active: core, then those the model lists and that can be used. */
    packs: readonly PackManifest[]
    /** What the rules ask about the current model, most severe first. */
    findings: Finding[]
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
    /** Sets one of the diagram's About defaults (roadmap #166). A field emptied is taken away. */
    setDiagramAbout: (patch: Partial<BlockAbout>) => void
    /** Marks the open diagram as checked by `by` today (or at `at`). */
    markChecked: (by: string, at?: string) => void
    /** Turns an optional rule (off by default) on or off for this diagram. */
    setRuleEnabled: (ruleId: string, on: boolean) => void
    /** Switches the Production readiness profile (roadmap #165): its three questions together, one undo step. */
    setReadinessProfile: (on: boolean) => void
    /** Records a decision beside a block, connection or the drawing itself (roadmap #172). */
    addDecision: (target: string, input: DecisionInput) => void
    /** Supersedes a decision with a new one; the old words stand. */
    supersedeDecision: (oldId: string, input: DecisionInput) => void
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
    /** Moves apart the blocks and groups that sit on top of each other. One undo step, and no change at all when none can move. */
    separate: () => void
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
    /**
     * Makes a block exactly tall enough for its words. It is not a step of its own in the history:
     * the room the words need is part of the change that made them need it.
     */
    settleBlock: (id: string, height: number) => void
  }

/**
 * What the slices share with the store's core: the whole store to read and write, and the machinery
 * every lasting change funnels through. It is one handle bound to the registry a diagram is opened
 * with, so a slice needs none of this module's own wiring.
 */
export type DiagramCore = {
  /** The whole store as it stands now. */
  state: () => DiagramState
  /** Writes part of the whole store. */
  set: (partial: Partial<DiagramState>) => void
  /** Makes a lasting change: the earlier model goes into history, and the rules are asked again. */
  commit: (model: Model) => void
  /** `commit` for a change that is one op over the model as it is, with the active packs. */
  change: (op: (model: Model, packs: readonly PackManifest[]) => Model) => void
  /** What a model looks like on screen: its packs worked out and its rules run. */
  shown: (model: Model) => Pick<DiagramState, 'model' | 'packs' | 'findings'>
  /** Puts a block into the layer whose band it lands in, when the bands are showing. */
  banded: (model: Model, id: string) => Model
  /** The listener the diagrams store registered on the history, if there is one. */
  watch: () => HistoryWatch | null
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

  const core: DiagramCore = {
    state: () => useDiagram.getState(),
    set: (partial) => useDiagram.setState(partial),
    commit,
    change,
    shown,
    banded,
    watch: () => historyWatch,
  }

  return {
    ...shown(emptyModel()),
    putOnScreen: false,
    ...createClipboardSlice(core),
    ...createFlowsSlice(core),
    ...createGesturesSlice(core),
    ...createHistorySlice(core),
    ...createLayersSlice(core),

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
    setDiagramAbout: (patch) => change((model) => ops.setDiagramAbout(model, patch)),
    markChecked: (by, at = new Date().toISOString().slice(0, 10)) =>
      change((model) => {
        const who = by.trim()
        if (who === '') return model
        // The baseline is what the drawing means as it is reviewed (roadmap #173): changes after this are said against it.
        return { ...model, checked: { by: who, at }, reviewBaseline: { at, by: who, snapshot: structuralSnapshot(model) } }
      }),
    setReadinessProfile: (on) =>
      change((model) => {
        const nextList = withReadinessProfile(model.enabledRules, on)
        if (nextList.length === 0) {
          const { enabledRules: _gone, ...rest } = model
          return rest
        }
        return { ...model, enabledRules: nextList }
      }),
    addDecision: (target, input) => change((model) => decisions.addDecision(model, target, input)),
    supersedeDecision: (oldId, input) => change((model) => decisions.supersedeDecision(model, oldId, input)),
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
    separate: () => change((model) => separateOverlaps(model)),
    settleBlock: (id, height) => {
      const { model } = useDiagram.getState()
      if (model.nodes.some((node) => node.id === id) && model.layout[id]?.h !== height) {
        useDiagram.setState({ model: resizeBlock(model, id, { w: storedOf(model, id).w, h: height }) })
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

/**
 * The history to record onto. A move or resize that is still open when another change comes in
 * (a block nudged with the arrow keys, then something deleted) is finished first, so each is its own step.
 */
function closing(state: DiagramState): History {
  if (!state.gesture || sameDiagram(state.gesture, state.model)) return state.history
  return record({ past: state.history.past, future: [] }, state.gesture)
}
