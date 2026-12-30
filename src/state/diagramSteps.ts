import { narrowWindow } from './layout.ts'
import { insideName, newSystem, removeDiagram, storedDiagram, summariesOf, uniqueDiagramName, unlinked, upsertDiagram, viewToShow } from '../io/diagrams.ts'
import { forgetFile } from '../io/files/links.ts'
import { forgetShare } from '../io/shareRecords.ts'
import { DEFAULT_VIEWPORT, UNTITLED_DIAGRAM, newDiagramId } from '../io/storage.ts'
import type { Saved, StoredDiagram } from '../io/storage.ts'
import { blocksWithInsides, childOfBlock, descendantIds, hangingWithBlocks, pathOf, stopsTo } from '../io/systems.ts'
import { descendants } from '../model/groups.ts'
import { emptyModel } from '../model/defaults.ts'
import { loadDetail } from './loadDetail.ts'
import * as ops from '../model/ops.ts'
import { plural } from '../model/summary.ts'
import { forgetFileWrite } from './fileWrites.ts'
import { pushStep } from './structural.ts'
import { useDiagram } from './store.ts'
import { editingLocked } from './editingLock.ts'
import { useUi } from './ui.ts'
import { diagramsKept, moveIntoSystem, systemsKept, useDiagrams } from './diagrams.ts'
import type { DiagramsContext, DiagramsState, MoveRefusal } from './diagrams.ts'

/*
 * The structural steps of the kept diagrams: making one the inside of a block, zooming into a block,
 * moving blocks to a diagram of their own, and taking diagrams or blocks away as one step that can be
 * taken back whole. The reads and writes of the kept diagrams, and the putting of a diagram on screen,
 * are the store's shared machinery (diagrams.ts), handed in as deps.
 */

/**
 * The store's structural steps, over the deps the store shares with its action groups. `takeAway` is
 * the one removal body every removal walks, and it comes back beside the actions for the staying
 * `remove` to use as well.
 */
export function stepActions(
  deps: Pick<DiagramsContext, 'current' | 'settled' | 'read' | 'write' | 'show' | 'goBack' | 'storage'> & {
    /** What stayed but lost a mark in a removal sweep, as before/after pairs, for the one step. */
    sweptChanges: (before: Saved, after: Saved, already: ReadonlySet<string>) => { id: string; before: StoredDiagram; after: StoredDiagram }[]
  },
): Pick<DiagramsState, 'setChildBlock' | 'zoomIn' | 'move' | 'deleteDiagrams' | 'removeBlocksCascade'> & { takeAway: (roots: readonly string[]) => Promise<void> } {
  const { current, settled, read, write, show, goBack, storage, sweptChanges } = deps
  // Whether a zoom-in is being put on screen now: a second ask inside it opens nothing twice (the
  // diagramNav group keeps its own guard for its own moves).
  let zoomSwitching = false

  // Takes the diagrams named and everything beneath each of them, as one structural step: ids, contents,
  // views and all come back when the step is taken back. This is the one body every removal walks —
  // the neighbour it opens, the sweep of marks, the recording it ends, the trail it prunes.
  const takeAway = async (roots: readonly string[]): Promise<void> => {
    const before = settled()
    const openId = current().id
    const going: string[] = []
    for (const root of roots) {
      for (const gone of [root, ...descendantIds(root, before.diagrams)]) {
        if (!going.includes(gone)) going.push(gone)
      }
    }
    const name = before.diagrams.find((diagram) => diagram.id === roots[0])?.name
    const snapshots = going.map((gone) => before.diagrams.find((diagram) => diagram.id === gone)!)
    let withoutIt = before
    let openNext: StoredDiagram | undefined
    for (const gone of going) {
      const step = removeDiagram(withoutIt, gone)
      withoutIt = step.saved
      if (gone === roots[0]) openNext = step.openNext
    }
    // No block anywhere goes on opening a diagram that is gone — and none of the subtree's does either.
    let saved = withoutIt
    let lost = 0
    for (const gone of going) {
      const swept = unlinked(saved, gone)
      saved = swept.saved
      lost += swept.lost
    }
    // A diagram that was on the way to any of these is no longer a way back, and neither is anything opened from it.
    const firstGoneStop = current().trail.findIndex((stop) => going.includes(stop.diagram))
    const trail = firstGoneStop >= 0 ? current().trail.slice(0, firstGoneStop) : current().trail
    // Kept first: a browser that cannot keep anything is told so, and nothing is given up — the
    // recordings, the links, the visitor, all stay exactly as they were.
    if (!write({ ...saved, trail })) return
    // A diagram going away ends a recording that lives in one of them or runs through one.
    const recorder = useUi.getState()
    if (
      recorder.recording &&
      recorder.recordingContext &&
      going.some((gone) => recorder.recordingContext!.homeId === gone || recorder.recordingContext!.stack.some((visit) => visit.diagramId === gone))
    ) {
      recorder.setRecording(false)
      recorder.setStep(null)
    }
    // What this browser knew of their links and files goes too. The shares and files stay where they are.
    for (const gone of going) {
      forgetShare(gone, storage())
      forgetFile(gone, storage())
      forgetFileWrite(gone, storage())
    }
    // The one on screen may be one that goes: its name is given up here, so no save can put it back.
    if (going.includes(openId)) useDiagrams.setState({ id: '' })
    // Where the visitor lands: the nearest survivor above what went, or, when none of these was on the
    // way, the neighbour the list chooses.
    let candidate: StoredDiagram | undefined
    if (going.includes(openId)) {
      const way = pathOf(openId, before.diagrams).slice(0, -1).reverse()
      candidate = way.find((stop) => saved.diagrams.some((diagram) => diagram.id === stop.id))
    }
    candidate =
      candidate ??
      (openNext !== undefined && saved.diagrams.some((diagram) => diagram.id === openNext.id)
        ? openNext
        : (saved.diagrams.find((diagram) => diagram.id === openId) ?? saved.diagrams[0]))
    const surviving = candidate === undefined ? undefined : saved.diagrams.find((diagram) => diagram.id === candidate.id)
    const goneIds = new Set(going)
    pushStep({
      label: `"${name ?? UNTITLED_DIAGRAM}" and what is beneath it`,
      diagrams: [
        ...snapshots.map((diagram) => ({ id: diagram.id, before: diagram, after: null as StoredDiagram | null })),
        ...sweptChanges(before, saved, goneIds).map((change) => ({ id: change.id, before: change.before, after: change.after as StoredDiagram | null })),
      ],
      systemsBefore: before.systems,
      systemsAfter: saved.systems,
      openBefore: { id: openId, trail: current().trail, viewport: current().viewport },
      openAfter:
        surviving === undefined
          ? null
          : surviving.id === openId
            ? { id: openId, trail, viewport: current().viewport }
            : { id: surviving.id, trail, viewport: null },
    })
    write({ ...saved, trail })
    useDiagrams.setState({ trail, listing: summariesOf(saved) })
    // Said once the diagram opened in its place is on screen: it is about the blocks of that one, and a diagram going on
    // screen takes the messages of the one before it.
    const tellOfLost = () => {
      if (lost > 0) useUi.getState().toast('info', `"${name ?? UNTITLED_DIAGRAM}" was removed. ${plural(lost, 'block')} that opened it no longer do.`)
    }
    if (surviving !== undefined && surviving.id === openId) {
      // The open diagram stays. The list changes around it; when what is kept differs from what is on screen, the kept
      // one comes back, with the steps back it had on screen.
      const keptNow = saved.diagrams.find((diagram) => diagram.id === surviving.id)
      if (keptNow !== undefined && keptNow !== before.diagrams.find((diagram) => diagram.id === surviving.id)) {
        await useDiagram.getState().open(keptNow.model, useDiagram.getState().history)
      }
      tellOfLost()
      return
    }
    if (surviving === undefined) {
      const made = newSystem(saved, emptyModel().packs)
      await show(made.diagram.model, made.diagram, made.saved, { history: 'replace' })
      tellOfLost()
      return
    }
    await show(surviving.model, surviving, { ...saved, trail }, { history: 'replace' })
    tellOfLost()
  }

  return {
    setChildBlock: async (childId, parentDiagramId, blockId) => {
      const said: Record<MoveRefusal, string> = {
        'missing-diagram': 'That diagram is not kept in this browser, so it was not moved.',
        'missing-block': 'That block is not in the diagram it was named in, so nothing was moved.',
        occupied: 'That block already has a diagram inside it, so nothing was moved.',
        descendant: 'That would put a diagram inside itself, so it was not moved.',
      }
      // The shape of the move is decided on what is kept first, so those refusals write nothing at
      // all — not even the settling of the diagram on screen. Whether the block is there and free is
      // decided on the settled save, for a block added on screen is real before it is saved.
      const preview = moveIntoSystem(read(), childId, parentDiagramId, blockId)
      if ('refuse' in preview && (preview.refuse === 'missing-diagram' || preview.refuse === 'descendant')) {
        useUi.getState().toast('error', said[preview.refuse])
        return false
      }
      const before = settled()
      const made = moveIntoSystem(before, childId, parentDiagramId, blockId)
      if ('refuse' in made) {
        useUi.getState().toast('error', said[made.refuse])
        return false
      }
      // Kept first: a keeper that refuses leaves the list on the page exactly as it was, so the page
      // never says a move that is not in the browser. The way to the diagram on screen is the tree's.
      const trail = stopsTo(current().id, made.saved.diagrams)
      if (!current().applySaved({ ...made.saved, trail })) return false
      // One step that can be taken back: every diagram of the moved tree from where it stood to
      // where it stands, both systems, and where the visitor stood.
      const openId = current().id
      pushStep({
        label: `move into system: "${made.saved.diagrams.find((diagram) => diagram.id === parentDiagramId)?.name ?? parentDiagramId}"`,
        diagrams: made.movedIds.map((id) => ({
          id,
          before: before.diagrams.find((one) => one.id === id) ?? null,
          after: made.saved.diagrams.find((one) => one.id === id) ?? null,
        })),
        systemsBefore: before.systems,
        systemsAfter: made.saved.systems,
        openBefore: { id: openId, trail: current().trail, viewport: current().viewport },
        openAfter: { id: openId, trail, viewport: current().viewport },
      })
      // The address names the system the diagram stands in now: stood in the place of the old one,
      // never pushed — the move was no move of the person's own.
      const landed = made.saved.diagrams.find((diagram) => diagram.id === openId)
      const systemChanged = landed !== undefined && landed.systemId !== before.diagrams.find((one) => one.id === openId)?.systemId
      if (landed !== undefined && systemChanged) {
        await show(useDiagram.getState().model, landed, { ...made.saved, trail }, { history: 'replace' })
      }
      return true
    },

    zoomIn: async (blockId) => {
      // Opened once, however many clicks arrive while the reading and the making are under way.
      if (zoomSwitching) return false
      zoomSwitching = true
      try {
        const origin = current().id
        const initialModel = useDiagram.getState().model
        const tools = childOfBlock(origin, blockId, read().diagrams) ? null : await loadDetail()
        if (current().id !== origin || useDiagram.getState().model !== initialModel) return false
        // Nothing changes in what is only looked at, and nothing in a talk.
        const ui = useUi.getState()
        if (editingLocked(ui) || ui.presenting !== null) return false
        const live = useDiagram.getState()
        const block = live.model.nodes.find((node) => node.id === blockId)
        if (!block) return false
        const from = current()
        const saved = settled()
        // A block that has an inside already is zoomed into: what is there opens, and nothing is made twice.
        const existing = childOfBlock(from.id, blockId, saved.diagrams)
        if (existing !== undefined && existing.id !== from.id) {
          const above = from.trail.findIndex((stop) => stop.diagram === existing.id)
          if (above !== -1) {
            await goBack(saved, above)
            return true
          }
          // A child never seen is fitted anew; one seen before comes back at the view it was left at.
          await show(existing.model, existing, saved, { trail: [...from.trail, { diagram: from.id, name: from.name, block: blockId }], whole: viewToShow(existing) === null, panelOpen: narrowWindow() ? false : undefined })
          return true
        }
        if (existing !== undefined || !tools) return false
        const home = saved.diagrams.find((own) => own.id === from.id)
        const id = newDiagramId()
        // The mark on the block is part of the step, not a change of its own, so the whole zoom is one undo.
        const modelBefore = live.model
        const modelAfter = { ...modelBefore, nodes: modelBefore.nodes.map((node) => (node.id === blockId ? { ...node, opens: id } : node)) }
        // The frame alone, named after the block: the canvas is otherwise empty, and nothing comes along.
        const started = tools.detailStart(modelAfter, blockId, from.id, live.packs, { around: false })
        const made = storedDiagram(started, DEFAULT_VIEWPORT, {
          id,
          name: uniqueDiagramName(saved, insideName(block.name)),
          systemId: home?.systemId ?? '',
          parent: { diagramId: from.id, blockId },
        })
        const before = home ?? storedDiagram(modelBefore, from.viewport ?? DEFAULT_VIEWPORT, { id: from.id, name: from.name, systemId: made.systemId })
        useDiagram.getState().assume(modelAfter)
        const savedWithChild = upsertDiagram(settled(), made)
        // The mark and the child are kept first: a browser that cannot keep anything is told so, and
        // the visitor stays here with the diagram as it was — no step, no move (the change, edge cases).
        if (!write(savedWithChild)) {
          useDiagram.getState().assume(modelBefore)
          return false
        }
        const trail = [...from.trail, { diagram: from.id, name: from.name, block: blockId }]
        pushStep({
          label: `zoom in: "${made.name}"`,
          diagrams: [
            { id: from.id, before: { ...before, model: modelBefore }, after: { ...before, model: modelAfter } },
            { id, before: null, after: made },
          ],
          systemsBefore: savedWithChild.systems,
          systemsAfter: savedWithChild.systems,
          openBefore: { id: from.id, trail: from.trail, viewport: from.viewport },
          openAfter: { id, trail, viewport: null },
          blankChild: id,
        })
        await show(started, made, savedWithChild, { trail, whole: true, panelOpen: narrowWindow() ? false : undefined })
        return true
      } finally {
        zoomSwitching = false
      }
    },

    move: async (nodeIds, name) => {
      const diagram = useDiagram.getState()
      const from = current()
      // With no name given, the group left behind and the new diagram take the name of the first block, as the dialog suggested.
      const wanted = name.trim() || diagram.model.nodes.find((node) => nodeIds.includes(node.id))?.name || UNTITLED_DIAGRAM
      const id = newDiagramId()
      const tools = await loadDetail()
      if (!tools || current().id !== from.id || useDiagram.getState().model !== diagram.model || editingLocked(useUi.getState()) || useUi.getState().presenting !== null) return
      const moved = tools.extract(diagram.model, nodeIds, { id, name: wanted }, { id: from.id }, diagram.packs)
      if (!moved) return
      // Refuse before changing the diagram if moving any block (including group contents or emptied groups) would orphan an inner diagram.
      const staying = new Set(moved.parent.nodes.map((node) => node.id))
      const removed = diagram.model.nodes.map((node) => node.id).filter((blockId) => !staying.has(blockId))
      const withInside = blocksWithInsides(from.id, removed, read().diagrams)
      if (withInside.length > 0) {
        const first = diagram.model.nodes.find((node) => node.id === withInside[0])?.name ?? withInside[0]!
        useUi.getState().toast('info', withInside.length === 1
          ? `Cannot move to a new diagram because "${first}" has a diagram inside.`
          : `Cannot move to a new diagram because ${withInside.length} blocks have diagrams inside.`, {
          detail: withInside.length === 1
            ? 'Move the inner diagram first, or leave that block out of the selection.'
            : 'Move those inner diagrams first, or leave those blocks out of the selection.',
        })
        return
      }
      // What is left behind is put on screen as one change to this diagram, so it can be taken back.
      await diagram.replace(moved.parent)
      const saved = settled()
      const home = saved.diagrams.find((own) => own.id === from.id)
      // Going back from the new diagram lands on the group that takes the blocks' place.
      const group = useDiagram.getState().model.nodes.find((node) => node.opens === id)?.id ?? null
      const made = storedDiagram(moved.detail, DEFAULT_VIEWPORT, {
        id,
        name: uniqueDiagramName(saved, wanted),
        systemId: home?.systemId ?? '',
        parent: group === null ? null : { diagramId: from.id, blockId: group },
      })
      const shown = await show(moved.detail, made, upsertDiagram(saved, made), { trail: [...from.trail, { diagram: from.id, name: from.name, block: group }], whole: true })
      if (shown) pushStep({ label: `move to "${made.name}"`, diagrams: [], systemsBefore: {}, systemsAfter: {}, openBefore: null, openAfter: null, movedOut: { from: from.id, to: id } })
    },

    deleteDiagrams: async (ids) => {
      const ui = useUi.getState()
      if (editingLocked(ui) || ui.presenting !== null) return
      // A root is never among them: the overview goes with its system, or not at all.
      const kept = diagramsKept()
      const keptSystems = systemsKept().systems
      for (const id of ids) {
        const ownSystem = kept.find((diagram) => diagram.id === id)?.systemId
        if (ownSystem !== undefined && ownSystem !== '' && keptSystems[ownSystem]?.rootDiagramId === id) {
          useUi.getState().toast('info', `Delete the system instead — its overview is never removed on its own.`)
          return
        }
      }
      await takeAway(ids)
    },

    removeBlocksCascade: async (nodeIds, edgeIds) => {
      const ui = useUi.getState()
      if (editingLocked(ui) || ui.presenting !== null) return
      const { id } = current()
      const live = useDiagram.getState()
      const saved = settled()
      const homeBefore = saved.diagrams.find((diagram) => diagram.id === id)
      if (homeBefore === undefined) return
      // The contents of the groups named ride with them when the ask said so, as RemoveDialog's answer does.
      const askNow = useUi.getState().deleting
      const named = askNow?.kind === 'blocks' && askNow.withContents === true
        ? [...nodeIds, ...nodeIds.flatMap((blockId) => descendants(live.model, blockId))]
        : [...nodeIds]
      // Every block taken that has diagrams hanging from it: the inside, its named views, and
      // everything beneath each, go with the block — the one list the ask counted (roadmap #199).
      const unique = hangingWithBlocks(id, named, saved.diagrams)
      const snapshots = unique.map((gone) => saved.diagrams.find((diagram) => diagram.id === gone)!)
      // The drawing changes without a step of its own: the step below is the one undo of the whole thing.
      // Everything is worked out in memory and written once — a half-done tree is never offered to the keeper.
      const nextModel = ops.removeElements(live.model, named, edgeIds)
      const homeAfter = { ...homeBefore, model: nextModel }
      let next: Saved = { ...saved, diagrams: saved.diagrams.map((diagram) => (diagram.id === id ? homeAfter : diagram)) }
      let lost = 0
      for (const gone of unique) {
        const swept = unlinked(next, gone)
        next = swept.saved
        lost += swept.lost
      }
      for (const gone of unique) next = removeDiagram(next, gone).saved
      const firstGoneStop = current().trail.findIndex((stop) => unique.includes(stop.diagram))
      const trail = firstGoneStop >= 0 ? current().trail.slice(0, firstGoneStop) : current().trail
      // Kept first: a browser that cannot keep anything is told so, and nothing is given up — the
      // recording, the links, the step, the list, all stay exactly as they were.
      if (!current().applySaved({ ...next, trail })) return
      // A diagram going away ends a recording that lives in one of them or runs through one.
      const recorder = useUi.getState()
      if (
        recorder.recording &&
        recorder.recordingContext &&
        unique.some((gone) => recorder.recordingContext!.homeId === gone || recorder.recordingContext!.stack.some((visit) => visit.diagramId === gone))
      ) {
        recorder.setRecording(false)
        recorder.setStep(null)
      }
      // What this browser knew of their links and files goes too. The shares and files stay where they are.
      for (const gone of unique) {
        forgetShare(gone, storage())
        forgetFile(gone, storage())
        forgetFileWrite(gone, storage())
      }
      pushStep({
        label: 'the blocks and their insides',
        diagrams: [
          { id, before: homeBefore, after: homeAfter },
          ...snapshots.map((diagram) => ({ id: diagram.id, before: diagram, after: null as StoredDiagram | null })),
          ...sweptChanges(saved, next, new Set([...unique, id])).map((change) => ({ id: change.id, before: change.before, after: change.after as StoredDiagram | null })),
        ],
        systemsBefore: saved.systems,
        systemsAfter: next.systems,
        openBefore: { id, trail: current().trail, viewport: current().viewport },
        openAfter: { id, trail, viewport: current().viewport },
      })
      useDiagrams.setState({ trail, listing: summariesOf(next) })
      if (lost > 0) useUi.getState().toast('info', `${plural(lost, 'block')} that opened what went no longer do.`)
    },
    takeAway,
  }
}
