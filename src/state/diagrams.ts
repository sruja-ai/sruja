import { useMemo } from 'react'
import { create } from 'zustand'
import type { Viewport } from '@xyflow/react'
import { bundleText, downloadDiagram, downloadDiagrams, fileStem, importDiagram, tellLeftOut } from '../io/importExport.ts'
import type { ImportResult } from '../io/importExport.ts'
import { warmDrive } from '../io/files/driveProvider.ts'
import { fileOf, forgetFile, noteFile } from '../io/files/links.ts'
import { providerOf } from '../io/files/providers.ts'
import type { FileProvider, FileRef, Problem, ProviderId, SaveAsOptions } from '../io/files/types.ts'
import { endShare, fetchShare, fetchTeamShare, linkTo, newShareId, newShareWord, sendShare, whyNot } from '../io/share.ts'
import { firebaseAuth } from '../io/firebaseAuth.ts'
import type { Refusal, SharedLink } from '../io/share.ts'
import { seal, unseal } from '../io/shareCrypto.ts'
import { SHARE_MAX_BYTES } from '../io/shareProtocol.ts'
import { forgetShare, mark, noteShare, shareOf } from '../io/shareRecords.ts'
import type { ShareRecord } from '../io/shareRecords.ts'
import {
  insideName,
  linkedDiagrams,
  withoutSystem,
  systemCopy,
  renamed,
  reidentified,
  newSystem,
  storedDiagram,
  summariesOf,
  systemsCovering,
  uniqueDiagramName,
  unlinked,
  UNTITLED_SYSTEM,
  upsert,
  viewToShow,
  without,
} from '../io/diagrams.ts'
import { childOfBlock, descendantIds, pathOf, treeProblems, uniqueNameInSystem } from '../io/systems.ts'
import * as ops from '../model/ops.ts'
import { pushStep } from './structural.ts'
import { resolveOpens } from '../io/migrate.ts'
import { DEFAULT_VIEWPORT, NOT_KEPT, UNTITLED_DIAGRAM, loadSaved, newDiagramId, pageStorage, saveSaved } from '../io/storage.ts'
import type { DiagramSummary, Saved, StorageLike, StoredDiagram, SystemRecord } from '../io/storage.ts'
import type { Stop } from '../io/storage.ts'
import { describeLeftOut } from '../packs/registry.ts'
import { detailStart, extract } from '../model/detail.ts'
import { beginBrowserMove, entryOf, remember } from './navHistory.ts'
import { playMove } from './navMove.ts'
import { isRef, isStandIn, originalOf, standInRef, followingAll } from '../model/standIn.ts'
import { retainDiagramMarks } from '../model/flows.ts'
import { emptyModel } from '../model/defaults.ts'
import { descendants } from '../model/groups.ts'
import type { Model } from '../model/types.ts'
import { useDiagram, watchHistory } from './store.ts'
import { tellOverlapping } from './overlaps.ts'
import { setOrigin } from './teamLinks.ts'
import { keptUndo } from './undoKeeper.ts'
import { contentWentBack, contentWentForward, restoreContentSeqs, noteContentChange } from './editClock.ts'
import { useUi } from './ui.ts'

/*
 * The diagrams kept in this browser, which one is open, and how it was reached. The open one's
 * content lives in the diagram store; the others are only in the browser's storage, and are read and
 * written whole each time one is added, renamed, copied or removed.
 *
 * A block can open another diagram. The diagrams gone through to reach the open one are the trail,
 * with the block that opened each next one, so going back lands where the presenter left off.
 */

/**
 * What the app starts with, once the saved diagrams have been read. With `trail`, the diagrams above the open one, as
 * they were kept: a reload, or a new tab, finds the way back where it was.
 */
export type Start = { id: string; name: string; viewport: Viewport | null; listing: DiagramSummary[]; trail?: Stop[] }

export type { Stop }

/** What came of making a link: the link and when it stops working, or the service's reason for keeping nothing. */
export type ShareOutcome = { ok: true; link: string; expiresAt: string; /** Whether this browser will know the link again. */ remembered: boolean } | { ok: false; reason: Refusal }

/** What came of stopping a link. */
export type StopOutcome = { ok: true } | { ok: false; reason: Refusal }

/** How a diagram is put on screen when it is opened or gone back to. */
type Arrival = {
  /** The diagrams above it. None when it was opened from the list of diagrams. */
  trail?: Stop[]
  /** Shown whole, as one arrived at through a block is, rather than where its view was left. */
  whole?: boolean
  /** A block to pick, so going back lands on the one that opened the other diagram. */
  pick?: string | null
  /** True when moving between levels while recording a scenario, keeping recording and the Flows tab open. */
  keepRecording?: boolean
}

export type DiagramsState = Start & {
  /** The diagrams above the open one, the outermost first. */
  trail: Stop[]
  /** Blocks that stand for one that is no longer drawn where they say it is. */
  missingOriginals: string[]
  /** Saves what is on screen now. The saving hook puts the real one in place. */
  flush: () => void
  /** Writes a whole save as a structural step left it, and puts the open diagram's model on screen when the step changed it. Says whether the keeper took it. */
  applySaved: (saved: Saved) => boolean
  adopt: (start: Start) => void
  setViewport: (viewport: Viewport) => void
  /** Names a diagram — the open one by default, or another by id. An empty name goes back to "Untitled diagram". */
  rename: (name: string, id?: string) => void
  /** Names a system. An empty name goes back to "Untitled system"; the name stands alone among the systems. */
  renameSystem: (systemId: string, name: string) => void
  /** Opens a system where its visitor was: the diagram last on show there, or its top when that one is no longer kept in it. */
  openSystem: (systemId: string) => Promise<void>
  /** Takes a system, its diagrams and everything drawn in them away, as one step that can be taken back whole. Another system opens; when none survives, an Untitled one is made. */
  deleteSystem: (systemId: string) => Promise<void>
  /** Opens the diagram this one is the inside of, with the block it hangs from picked. Nothing for a diagram at the top. */
  showBlockInParent: (diagramId: string) => Promise<void>
  open: (id: string) => Promise<void>
  /** Opens the diagram a block opens, and remembers the way back. Says whether it did: the diagram may not be kept here. */
  openFrom: (blockId: string, options?: { keepRecording?: boolean }) => Promise<boolean>
  /** Goes back to a diagram above: the nearest one, or one named. The block that opened the next diagram is picked. */
  back: (diagram?: string, options?: { keepRecording?: boolean }) => Promise<void>
  /** Goes up one level, to the block this diagram was opened from. */
  up: () => Promise<void>
  /** Shows a diagram as the browser's Back or Forward chose it. */
  historyTo: (id: string, trail: Stop[], pick?: string | null) => Promise<void>
  /** Asks the browser to go back or forward one diagram. */
  historyStep: (forward: boolean) => void
  /** Reads a popstate from the browser's Back or Forward. */
  historyPop: (state: unknown) => Promise<void>
  /** Starts a new system: a named system with its empty overview, core alone. */
  create: (name?: string) => Promise<void>
  /**
   * Makes a diagram the inside of a block: it, with everything beneath it, joins the block's system,
   * and the system it stood at the top of alone, if it was one, goes. The change is refused if it
   * would leave a tree that does not stand.
   */
  setChildBlock: (childId: string, parentDiagramId: string, blockId: string) => void
  /**
   * The one way in: opens the diagram that is the inside of the block, and makes it when there is
   * none yet — named after the block, the frame alone on the canvas. The making, the mark on the
   * block and the move are one step, so one undo takes them back together.
   */
  zoomIn: (blockId: string) => Promise<boolean>
  /** Moves blocks to a diagram of their own. A group that opens it takes their place, and the new diagram is opened. */
  move: (nodeIds: readonly string[], name: string) => Promise<void>
  /** Copies the whole system the open diagram stands at the top of, new ids throughout, and opens the copy's top. Nothing for a diagram that hangs from a block. */
  duplicateSystem: () => Promise<void>
  /** Takes a diagram away, and with it every block's link to it. Removing the open one opens its neighbour, or a fresh one if it was the last. */
  remove: (id?: string) => Promise<void>
  /** Takes the diagrams named and everything beneath each, as one step that can be taken back whole. */
  deleteDiagrams: (ids: readonly string[]) => Promise<void>
  /** Removes the blocks named and everything that hangs beneath any of them, as one step that can be taken back whole. */
  removeBlocksCascade: (nodeIds: readonly string[], edgeIds: readonly string[]) => Promise<void>
  /** The file the open diagram is linked to, if any. Set by `show`, `openRemote`, `saveRemoteAs`, and cleared when the file is gone. */
  file: FileRef | null
  /** Updates the stored model of a diagram kept in this browser (such as the home diagram while recording inside a child). */
  updateStoredModel: (id: string, model: Model) => void
  /** Opens a diagram as a new one among the saved ones. */
  importModel: (model: Model, name: string) => Promise<void>
  /** Opens a multi-diagram bundle (such as a multi-level example), optionally replacing an empty untitled diagram in place. A bundle written with systems carries them and each diagram's place. */
  openBundle: (
    entries: readonly { id: string; name: string; model: Model; systemId?: string; parent?: { diagramId: string; blockId: string } | null }[],
    options?: { replaceId?: string; systems?: readonly SystemRecord[] },
  ) => Promise<void>
  /** Reads a .json file as a diagram, or as several when blocks in one open another. Says whether they could be opened. */
  importFile: (file: File) => Promise<boolean>
  /** Offers the open diagram as a file to download, with every diagram its blocks open. */
  saveAs: () => void
  /** Shows the provider's chooser and opens what was chosen as new diagrams, as a file is opened. Says whether one was opened. */
  openRemote: (provider: ProviderId) => Promise<boolean>
  /** Writes the open diagram, with every diagram its blocks open, to a new file there, and links it. */
  saveRemoteAs: (provider: ProviderId, options?: SaveAsOptions & { filename?: string }) => Promise<boolean>
  /** Ctrl+S: to the linked file when there is one, and otherwise a download as before. `force` writes over a file changed elsewhere. */
  save: (force?: boolean) => Promise<boolean>
  /**
   * Puts the open diagram on the share service, sealed in this browser: as a new share, or in place of the one this
   * diagram already has, so that its link stays the same. `proof` is what the service asked for, where it asks.
   * `page` is the address of this page, which the link is built on.
   */
  share: (proof: string | null, page: string) => Promise<ShareOutcome>
  /** Takes away the share the open diagram was given, on the word kept for it. */
  stopSharing: () => Promise<StopOutcome>
  /** What would be shared now: a mark of it, which changes with the diagram, and how large it is in bytes. */
  toShare: () => { of: string; size: number }
  /** Opens what a shared link holds, as new diagrams, and then calls `clear`: the link is taken out of the page's address. */
  openShared: (link: SharedLink | { id: string; key: null }, clear: () => void) => Promise<void>
  /**
   * Opens one version of a team link, the way a shared link opens: as new diagrams beside what is here, nothing of
   * what is here written over, the main one named for the version. The copy remembers the link and the version it
   * holds. Says whether it did.
   */
  openTeamVersion: (share: string, n: number, text: string) => Promise<boolean>
  /** The open diagram and what it opens, as JSON — the same thing an anonymous link seals. */
  toTeamJson: () => string
}

/** The storage the diagrams are kept in. Swapped for a stand-in by tests. */
let backing: StorageLike | null = null
const storage = () => backing ?? pageStorage()
export function useDiagramStorage(where: StorageLike): void {
  backing = where
}

const NOTHING_SAVED: Saved = { version: 3, open: null, prefs: {}, diagrams: [], systems: {} }

/** The last diagrams of this system that were on show, newest first, kept with the preferences. */
const RECENT_LIMIT = 5
export function recentOf(saved: Saved): string[] {
  return (saved.prefs?.recentDiagrams as string[] | undefined) ?? []
}

function withRecent(saved: Saved, id: string): Saved {
  const recent = [id, ...recentOf(saved).filter((one) => one !== id)].slice(0, RECENT_LIMIT)
  const seen = new Set([...((saved.prefs?.seenDiagrams as string[] | undefined) ?? []), id])
  return { ...saved, prefs: { ...saved.prefs, recentDiagrams: recent, seenDiagrams: [...seen] } }
}

const read = (): Saved => loadSaved(storage()).saved ?? NOTHING_SAVED

/** Every diagram kept in this browser, for the map and the diagrams list. */
export function diagramsKept(): StoredDiagram[] {
  return read().diagrams
}

/** The whole save as it is kept this moment, for the structural steps to read and change. */
export function keptSave(): Saved {
  return read()
}

/** The systems kept in this browser, with the one the visitor was last in, for the map's headings. */
export function systemsKept(): { systems: Record<string, SystemRecord>; lastOpenedSystemId?: string } {
  const saved = read()
  return { systems: saved.systems, ...(saved.lastOpenedSystemId === undefined ? {} : { lastOpenedSystemId: saved.lastOpenedSystemId }) }
}

/** The system the map shows: the one the open diagram belongs to, or the last one visited when that diagram belongs to none. */
export function currentSystemId(): string | null {
  const saved = read()
  const open = saved.diagrams.find((diagram) => diagram.id === saved.open)
  if (open !== undefined && open.systemId !== '' && saved.systems[open.systemId] !== undefined) return open.systemId
  if (saved.lastOpenedSystemId !== undefined && saved.systems[saved.lastOpenedSystemId] !== undefined) return saved.lastOpenedSystemId
  return null
}

/**
 * The diagrams kept here, with the one on screen replaced by its live model so views that read the
 * whole system see edits before the next autosave.
 */
export function diagramsWithLive(openId: string, open: Model, diagrams: readonly StoredDiagram[], openName?: string): StoredDiagram[] {
  if (openId === '') return [...diagrams]
  let found = false
  const next = diagrams.map((diagram) => {
    if (diagram.id !== openId) return diagram
    found = true
    return { ...diagram, ...(openName !== undefined ? { name: openName } : {}), model: open }
  })
  if (!found) next.push(storedDiagram(open, DEFAULT_VIEWPORT, { id: openId, name: openName ?? UNTITLED_DIAGRAM }))
  return next
}

/** The last diagrams of this system that were on show, newest first. */
export function recentDiagrams(): string[] {
  return recentOf(read())
}

/**
 * Ids a file gave its diagrams, mapped to the new ones this browser gave them when the file was
 * opened. A link to here names the file's id; opening it maps that to what is kept here. Kept with
 * the preferences, so a reload or another file does not leave the map behind.
 */
let fileIds = new Map<string, string>()
/** The map as it will be stored with the next save. */
function withFileIds(saved: Saved, map: ReadonlyMap<string, string>): Saved {
  fileIds = new Map(map)
  return { ...saved, prefs: { ...saved.prefs, fileIds: Object.fromEntries(fileIds) } }
}
function rememberFileIds(map: ReadonlyMap<string, string>): void {
  write(withFileIds(read(), map))
}
/** Brings the file-id map back after a reload. */
export function adoptFileIds(saved: Saved): void {
  const kept = saved.prefs?.fileIds
  fileIds = new Map(Object.entries(kept ?? {}))
}
/** The id a diagram has in the file it was opened from, or the id it has here when nothing is known. */
export function fileIdOf(id: string): string {
  for (const [fileId, localId] of fileIds) if (localId === id) return fileId
  return id
}
/** The id a file's diagram has in this browser after it was opened. */
export function localIdOf(fileId: string): string {
  return fileIds.get(fileId) ?? fileId
}

function heldRef(diagramId: string, store: StorageLike): FileRef | null {
  const ref = fileOf(diagramId, store)
  if (!ref) return null
  const provider = providerOf(ref.provider)
  if (provider?.holds && !provider.holds(ref)) {
    forgetFile(diagramId, store)
    return null
  }
  return ref
}

/**
 * The linked file that covers `id`, and the diagram (`owner`) that owns that link. A diagram with
 * its own link returns itself; an inner diagram reached through a block inherits the first linked
 * diagram whose bundle contains it, so saving writes the whole bundle back under its owner.
 */
export function linkedFileFor(saved: Saved, id: string, store: StorageLike): { owner: string; ref: FileRef } | null {
  const own = heldRef(id, store)
  if (own) return { owner: id, ref: own }
  for (const diagram of saved.diagrams) {
    if (diagram.id === id) continue
    const ref = heldRef(diagram.id, store)
    if (ref && linkedDiagrams(saved, diagram.id).some((item) => item.id === id)) {
      return { owner: diagram.id, ref }
    }
  }
  return null
}

/** Whether a block of the diagram on show has a diagram inside it. Read from what is kept, and worked out again when the list changes. */
export function useHasInside(diagramId: string, blockId: string): boolean {
  const listing = useDiagrams((state) => state.listing)
  return useMemo(() => childOfBlock(diagramId, blockId, read().diagrams) !== undefined, [diagramId, blockId, listing])
}

/**
 * The tree a save would keep, or nothing when it does not stand: a change that would leave a diagram with no system,
 * or with two over one block, is refused here rather than kept (the change, systems).
 */
export function guardTree(saved: Saved): Saved | null {
  const problems = treeProblems(saved)
  if (problems.length === 0) return saved
  console.error('A change would have left the diagrams in a state that cannot be kept, so it was refused.', problems.map((problem) => problem.detail).join(' '))
  useUi.getState().toast('error', 'That change would have left the diagrams in a state that cannot be kept, so it was not saved.')
  return null
}

function write(saved: Saved): boolean {
  // A tree that does not stand is never kept; the change that made it is refused with a word in the console.
  const guarded = guardTree(saved)
  if (guarded === null) return false
  // In the words of the save after a change, with the same action, so that where both have something to say there is one
  // message. About the browser and not about a diagram, so it is not taken away with the messages of the diagram on screen.
  if (!saveSaved(guarded, storage())) {
    useUi.getState().toast('error', NOT_KEPT, {
      action: { label: 'Download it', run: () => downloadDiagram(useDiagram.getState().model, useDiagrams.getState().name) },
      stays: true,
    })
    return false
  }
  return true
}

export function createDiagramsState(): DiagramsState {
  const current = () => useDiagrams.getState()
  // Whether a diagram is being put on screen now, by a marker or by going back. The storage is read in that time, and
  // a second click on the same marker would otherwise be taken as opening it once more.
  let switching = false
  // Whether a linked file is being written now, and whether another Ctrl+S arrived in the meantime.
  let saving = false
  let again = false
  let againForce = false

/**
 * A set of diagrams that came from outside, arranged into systems: each opens link between them becomes a parent
 * pointer, the old field comes off, and a system is made for every diagram nothing opens, named after it. Nothing is
 * merged into what is already here (the change, edge cases).
 */
function intoSystems(diagrams: readonly StoredDiagram[]): { diagrams: StoredDiagram[]; systems: Record<string, SystemRecord> } {
  const { parentByDiagram } = resolveOpens(diagrams)
  const rootOf = new Map<string, string>()
  for (const diagram of diagrams) {
    let current = diagram.id
    const seen = new Set<string>([current])
    while (parentByDiagram.has(current)) {
      const next = parentByDiagram.get(current)!.diagramId
      if (seen.has(next)) break
      seen.add(next)
      current = next
    }
    rootOf.set(diagram.id, current)
  }
  const now = new Date().toISOString()
  const systems: Record<string, SystemRecord> = {}
  for (const diagram of diagrams) {
    const rootId = rootOf.get(diagram.id)!
    if (systems[rootId] !== undefined) continue
    const root = diagrams.find((own) => own.id === rootId)
    systems[rootId] = { id: rootId, name: root?.name ?? rootId, rootDiagramId: rootId, createdAt: now, updatedAt: now }
  }
  // The old opens field stays beside the new parents: recorded scenario steps still read it.
  return {
    diagrams: diagrams.map((diagram) => ({
      ...diagram,
      systemId: rootOf.get(diagram.id)!,
      parent: parentByDiagram.get(diagram.id) ?? null,
    })),
    systems,
  }
}

  // The diagrams that stayed but lost a mark in the sweep: their whole before and after stand in the
  // step, so taking it back brings their marks back too.
  const sweptChanges = (before: Saved, after: Saved, already: ReadonlySet<string>): { id: string; before: StoredDiagram; after: StoredDiagram }[] =>
    after.diagrams.flatMap((diagram) => {
      if (already.has(diagram.id)) return []
      const was = before.diagrams.find((own) => own.id === diagram.id)
      return was !== undefined && was.model !== diagram.model ? [{ id: diagram.id, before: was, after: diagram }] : []
    })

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
    const snapshots = going.map((gone) => before.diagrams.find((diagram) => diagram.id === gone)!).filter((found) => found !== undefined)
    let withoutIt = before
    let openNext: StoredDiagram | undefined
    for (const gone of going) {
      const step = without(withoutIt, gone)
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
      if (lost > 0) useUi.getState().toast('info', `"${name ?? UNTITLED_DIAGRAM}" was removed. ${count(lost, 'block')} that opened it no longer do.`)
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
      await show(made.diagram.model, made.diagram, made.saved)
      tellOfLost()
      return
    }
    await show(surviving.model, surviving, { ...saved, trail })
    tellOfLost()
  }

  // Every lasting change saves what is on screen first, so the diagram being left is kept whole.
  // Should that save not have reached the storage yet (it can only start once the app is up),
  // the diagram is written here, so one is never lost by switching away from it.
  const settled = (): Saved => {
    const { flush, id, name, viewport } = current()
    flush()
    if (id === '') return read()
    // A canvas that holds nothing while the diagram kept is not empty means the diagram was never put
    // on screen (a first open among them): what is kept must not be written over with that nothing.
    const known = read().diagrams.find((diagram) => diagram.id === id)
    const drawn = useDiagram.getState().model
    if (drawn.nodes.length === 0 && (known?.model.nodes.length ?? 0) > 0) return read()
    // Written here as well, not only by that save, so what is kept is what is on screen right now.
    // Where the diagram sits in its system is carried over from what is kept: only the drawing is written afresh.
    const kept = upsert(read(), storedDiagram(drawn, viewport, { id, name, systemId: known?.systemId, parent: known?.parent }))
    write(kept)
    return kept
  }

  // Puts a diagram on screen. One arrived at through a block is shown whole; one opened from the list is where its view was left.
  const show = async (model: Model, diagram: StoredDiagram, saved: Saved, arrival: Arrival = {}) => {
    // A stand-in names the block it stands for and takes its name and type, so every child agrees with
    // the original after a reload, a download and upload, or a share. An old `standIn: true` is
    // upgraded here too, once, when its diagram is opened.
    const around = (id: string) => saved.diagrams.find((own) => own.id === id)?.model
    const followed = followingAll(model, around)
    if (followed !== model) {
      model = followed
      diagram = { ...diagram, model: followed }
      saved = upsert({ ...saved, open: saved.open }, diagram)
    }
    const missingOriginals = model.nodes.filter((node) => isStandIn(node) && standInRef(node) !== undefined && originalOf(node, around) === undefined).map((node) => node.id)
    // Going into a block's diagram zooms the view; coming back does the reverse (spec 19, N.2b).
    const beforeTrail = useDiagrams.getState().trail.length
    const afterTrail = (arrival.trail ?? []).length
    if (useDiagrams.getState().id !== diagram.id) playMove(afterTrail > beforeTrail ? 'down' : 'up')
    useUi.getState().markSeen(diagram.id)
    // Another diagram goes on screen: what was said about the one leaving goes with it, and so are the review lists left open
    // in it, since its blocks are not this one's. What is said from here on is about the new one.
    useUi.getState().clearToasts()
    useUi.getState().setReviewOpen([])
    // So are the step chosen in the Flows tab and a recording on. Both name steps by their id, and a copy of the drawing has the
    // same ids: it would open with blocks lit that nobody chose there, and clicks would go into its scenario.
    if (!arrival.keepRecording) {
      useUi.getState().setStep(null)
      useUi.getState().setRecording(false)
    }
    useUi.getState().setFocusRequest(null)
    const keptSteps = keptUndo(diagram.id)
    await useDiagram.getState().open(model, keptSteps)
    // The steps the tab kept come back as the newest things in the order, so "take that back"
    // answers to them before anything older — and never before a step of the tree that happened
    // after they were made.
    restoreContentSeqs(diagram.id, keptSteps.past.length)
    const ui = useUi.getState()
    // Going back to the block that opened another diagram lands on it, chosen, so its properties open as they do for any block chosen.
    // Otherwise nothing is picked: a challenge opens on its goals, and any other diagram on the review — its questions are why it is looked at.
    if (arrival.keepRecording) {
      ui.select({}, { keepTab: true })
    } else if (arrival.pick && model.nodes.some((node) => node.id === arrival.pick)) ui.select({ nodes: [arrival.pick] })
    else {
      ui.select({})
      ui.setTab(model.challenge ? 'challenge' : 'review')
    }
    ui.setTool('select')
    ui.setQuickAdd(null)
    // One arrived at through a block keeps the diagrams above it, so the way back is still there after a reload.
    const trail = arrival.trail ?? []
    useDiagrams.setState({
      id: diagram.id,
      name: diagram.name,
      viewport: arrival.whole ? null : viewToShow(diagram),
      listing: summariesOf(saved),
      trail,
      missingOriginals,
      file: linkedFileFor(saved, diagram.id, storage())?.ref ?? null,
    })
    // The system remembers where its visitor was, so coming back to it lands where they left (the change, systems).
    const now = Date.now()
    const knownSystem = saved.systems[diagram.systemId]
    const systems =
      diagram.systemId === '' || knownSystem === undefined
        ? saved.systems
        : { ...saved.systems, [diagram.systemId]: { ...knownSystem, lastOpenedDiagramId: diagram.id, updatedAt: new Date(now).toISOString() } }
    const kept = withRecent(
      {
        ...saved,
        open: diagram.id,
        trail,
        systems,
        ...(diagram.systemId === '' ? {} : { lastOpenedSystemId: diagram.systemId }),
      },
      diagram.id,
    )
    write(kept)
    // The browser's Back and Forward walk the diagrams the person has been in (spec 19, N.2b).
    remember({ id: diagram.id, trail, pick: arrival.pick ?? null })
  }

  // Goes back to a diagram above the open one: the one at `at`, keeping the diagrams above that.
  const goBack = async (saved: Saved, at: number, keepRecording = false): Promise<void> => {
    const trail = current().trail
    const stop = trail[at]
    if (!stop) return
    const target = saved.diagrams.find((diagram) => diagram.id === stop.diagram)
    // It was removed from somewhere else. Its stop goes, and those above it with it, and the person is told why nothing opened.
    if (!target) {
      useDiagrams.setState({ trail: trail.slice(0, at), listing: summariesOf(saved) })
      write({ ...saved, trail: trail.slice(0, at) })
      useUi.getState().toast('info', `The diagram "${stop.name}" is no longer kept in this browser.`)
      return
    }
    await show(target.model, target, saved, { trail: trail.slice(0, at), pick: stop.block, ...(keepRecording ? { keepRecording: true } : {}) })
  }

  // What a downloaded file holds, each diagram with its name: the open diagram, and every diagram its blocks open.
  // A share is put on the service as this, and sealed as it is.
  const sharedText = (): string => {
    const saved = settled()
    const linked = linkedDiagrams(saved, current().id)
    const followed = followedDiagrams(linked)
    return JSON.stringify({
      version: 2,
      systems: systemsCovering(followed, Object.values(saved.systems)),
      diagrams: followed.map(({ id, name, systemId, parent, model }) => ({ id, name, systemId, parent, model })),
    })
  }

  /** The same diagrams, with every stand-in and cross-diagram step brought up to date against the others in the set. */
  function followedDiagrams(diagrams: readonly StoredDiagram[]): StoredDiagram[] {
    const around = (id: string) => diagrams.find((own) => own.id === id)?.model
    return diagrams.map((diagram) => {
      let model = followingAll(diagram.model, around)
      for (const other of diagrams) {
        if (other.id !== diagram.id) model = retainDiagramMarks(model, other.id, other.model)
      }
      return model === diagram.model ? diagram : { ...diagram, model }
    })
  }

  // A file of one diagram: it is named after the file, without the file's ending.
  async function importOne(model: Model, source: string, fileId?: string): Promise<string> {
    await current().importModel(model, source.replace(/\.[^.]+$/, ''))
    if (fileId) rememberFileIds(new Map([...fileIds, [fileId, current().id]]))
    return `Opened "${source}": ${count(model.nodes.length, 'block')}, ${count(model.edges.length, 'connection')}.`
  }

  // A file that holds several diagrams has blocks in one opening another. Every diagram is given a
  // new id, and every link is made to point at the diagram as it is now, so nothing collides with
  // what is kept here and the links still hold. The diagrams keep the names they were saved with.
  // A share is put on the service in this shape, so it is opened the same way, from wherever it came.
  async function importMany(result: Extract<ImportResult, { ok: true }>, filename: string, from = ''): Promise<string> {
    const entries = [{ id: result.id, name: result.name, model: result.model, systemId: result.systems?.length ? result.systems[0]?.id : undefined, parent: null }, ...result.others]
    const asSaved = entries.map((entry) => storedDiagram(entry.model, DEFAULT_VIEWPORT, { id: entry.id, name: entry.name, systemId: entry.systemId, parent: entry.parent }))
    const ids = new Map(entries.map((entry) => [entry.id, newDiagramId()] as const))
    const fresh = reidentified(asSaved, ids)
    // A file written with systems keeps them, under the ids this browser gave; one from before
    // systems has its tree read out of the opens links between its diagrams.
    const carries = (result.systems?.length ?? 0) > 0
    const arranged = carries
      ? {
          // The system's id and the diagrams' places move to the ids this browser gave, exactly together.
          diagrams: fresh.map((diagram) => ({ ...diagram, systemId: ids.get(diagram.systemId) ?? diagram.systemId })),
          systems: Object.fromEntries((result.systems ?? []).map((system) => [ids.get(system.id) ?? system.id, { ...system, id: ids.get(system.id) ?? system.id, rootDiagramId: ids.get(system.rootDiagramId) ?? system.rootDiagramId }])),
        }
      : intoSystems(fresh)
    // Stand-ins in the set follow their originals once every diagram has its new id.
    const linked = followedDiagrams(arranged.diagrams)
    let saved = settled()
    saved = { ...saved, systems: { ...saved.systems, ...arranged.systems } }
    const made: StoredDiagram[] = []
    for (const diagram of linked) {
      const named = { ...diagram, name: uniqueDiagramName(saved, diagram.name) }
      saved = upsert(saved, named)
      made.push(named)
    }
    // A link to here names the diagram by the id it has in the file that was opened, not the new
    // one this browser gave it (spec 19, N.2b). The map is stamped onto `saved` before `show`
    // writes it: `show` takes a full save and would otherwise put the old map back.
    const byFile = new Map<string, string>()
    for (const [fileId, newId] of ids) byFile.set(fileId, newId)
    for (const [index, diagram] of made.entries()) {
      const entry = linked[index]
      if (entry) byFile.set(entry.id, diagram.id)
    }
    saved = withFileIds(saved, new Map([...fileIds, ...byFile]))
    const [main] = made
    if (!main) return ''
    await show(main.model, main, saved)
    const blocks = made.reduce((sum, diagram) => sum + diagram.model.nodes.length, 0)
    const connections = made.reduce((sum, diagram) => sum + diagram.model.edges.length, 0)
    const what = made.length === 1 ? `${count(blocks, 'block')}, ${count(connections, 'connection')}` : `${count(made.length, 'diagram')}, ${count(blocks, 'block')}, ${count(connections, 'connection')}`
    return `Opened "${filename}"${from}: ${what}.`
  }

  // Says what was opened and what was left out of it. It is said once the diagram is on screen: what was said about
  // the one before goes with that one.
  const tellOpened = (source: string, opened: string, result: Extract<ImportResult, { ok: true }>): void => {
    useUi.getState().toast('success', opened)
    // A pack it lists that this copy of the app cannot run is named, so its blocks are not a surprise.
    for (const leftOut of result.leftOut) useUi.getState().toast('info', describeLeftOut(leftOut))
    tellLeftOut(source, result.warnings)
    tellOverlapping(useDiagram.getState().model)
  }

  async function importText(text: string, source: string): Promise<string | null> {
    const result = await importDiagram(text)
    if (!result.ok) {
      useUi.getState().toast('error', `"${source}" is not a diagram this app can open. Nothing was changed.`, { detail: result.errors.slice(0, 4).join('\n') })
      return null
    }
    const opened = result.others.length === 0 ? await importOne(result.model, source, result.id) : await importMany(result, source)
    tellOpened(source, opened, result)
    return current().id
  }

  function tellProblem(problem: Problem, provider: Pick<FileProvider, 'id' | 'label'>, doing: 'open' | 'save', ref?: FileRef): void {
    const { id, label } = provider
    if (problem === 'cancelled') return
    if (doing === 'open') {
      if (problem === 'gone' || problem === 'notFound') {
        useUi.getState().toast('error', `That file is no longer on ${label}, or could not be found with the account signed in.`)
        return
      }
      if (problem === 'denied') {
        const message =
          id === 'drive'
            ? `${label} did not allow it, or its sign-in window was blocked. Allow pop-ups for this page and open again. Nothing was opened.`
            : `${label} did not allow it. Nothing was opened.`
        useUi.getState().toast('error', message)
        return
      }
      if (problem === 'folder') {
        useUi.getState().toast('error', 'That is a folder, not a diagram file. Open a .json diagram file instead. Nothing was opened.')
        return
      }
      if (problem === 'forbidden') {
        const message =
          id === 'drive'
            ? `${label} does not let this account open that file. Nothing was opened.`
            : `${label} did not allow it. Nothing was opened.`
        useUi.getState().toast('error', message)
        return
      }
      useUi.getState().toast('error', `${label} could not be reached. The diagram is still kept in this browser.`)
      return
    }
    const target = ref ? `"${ref.name}"` : 'That file'
    if (problem === 'conflict' && ref) {
      useUi.getState().toast('error', `"${ref.name}" was changed on ${label} after it was opened here.`, {
        detail: 'Choose "Save to…" to keep both.',
        action: { label: 'Save over it', run: () => void current().save(true) },
      })
      return
    }
    if (problem === 'gone') {
      useUi.getState().toast('error', `${target} is no longer on ${label}, or this browser lost its way to it. Choose "Save to…" to keep the diagram there again.`)
      return
    }
    if (problem === 'notFound') {
      useUi.getState().toast('error', `${target} could not be found on ${label} with the account signed in. Sign in with the account that has it, or choose "Save to ${label}…" to keep a new copy there.`)
      return
    }
    if (problem === 'denied') {
      const message =
        id === 'drive'
          ? `${label} did not allow it, or its sign-in window was blocked. Allow pop-ups for this page and save again. The diagram is still kept in this browser.`
          : `${label} did not allow it. Nothing was saved there, and the diagram is still kept in this browser.`
      useUi.getState().toast('error', message)
      return
    }
    if (problem === 'forbidden') {
      const message =
        id === 'drive'
          ? ref
            ? `"${ref.name}" on ${label} cannot be changed by this account. Choose "Save to ${label}…" to keep a copy of your own. The diagram is still kept in this browser.`
            : `${label} does not let this account save there. Choose a folder you can edit, or save to My Drive instead. The diagram is still kept in this browser.`
          : `${label} did not allow it. Nothing was saved there, and the diagram is still kept in this browser.`
      useUi.getState().toast('error', message)
      return
    }
    useUi.getState().toast('error', `${label} could not be reached. The diagram is still kept in this browser.`)
  }

  return {
    id: '',
    name: UNTITLED_DIAGRAM,
    viewport: null,
    listing: [],
    trail: [],
    missingOriginals: [],
    file: null,
    flush: () => undefined,
    applySaved: (saved) => {
      const ok = write(saved)
      useDiagrams.setState({ listing: summariesOf(saved) })
      if (!ok) return false
      const openId = useDiagrams.getState().id
      const open = saved.diagrams.find((diagram) => diagram.id === openId)
      if (open !== undefined && JSON.stringify(open.model) !== JSON.stringify(useDiagram.getState().model)) {
        useDiagram.getState().assume(open.model)
      }
      return true
    },

    adopt: (start) => {
      adoptFileIds(read())
      const file = linkedFileFor(read(), start.id, storage())?.ref ?? null
      useDiagrams.setState({ ...start, trail: start.trail ?? [], missingOriginals: [], file })
      // The diagram the page starts on is the first entry of the browser's history, so Back from the
      // first move lands on it (spec 19, N.2b).
      // Replaced, not pushed: this is the page the person is already on, so Back from the first
      // move is a real step (spec 19, N.2b).
      remember({ id: start.id, trail: start.trail ?? [], pick: null }, true)
      // Preload Google's scripts once at start-up when the open diagram is on Drive so Ctrl+S can sign in cleanly.
      if (file?.provider === 'drive' && providerOf('drive')?.available()) warmDrive()
    },
    setViewport: (viewport) => useDiagrams.setState({ viewport }),

    rename: (name, id) => {
      const target = id ?? current().id
      const saved = settled()
      const own = saved.diagrams.find((diagram) => diagram.id === target)
      // Two diagrams of one system do not share a name, whatever the case; the one asked for yields with " (2)".
      const wanted =
        own === undefined
          ? name
          : uniqueNameInSystem(name.trim() || UNTITLED_DIAGRAM, saved.diagrams.filter((diagram) => diagram.systemId === own.systemId && diagram.id !== target).map((diagram) => diagram.name))
      const next = renamed(saved, target, wanted)
      write(next)
      useDiagrams.setState({ name: next.diagrams.find((diagram) => diagram.id === current().id)?.name ?? UNTITLED_DIAGRAM, listing: summariesOf(next) })
    },

    renameSystem: (systemId, name) => {
      const saved = settled()
      const system = saved.systems[systemId]
      if (system === undefined) return
      // Two systems do not share a name, whatever the case; the one asked for yields with " (2)".
      const wanted = uniqueNameInSystem(name.trim() || UNTITLED_SYSTEM, Object.values(saved.systems).filter((one) => one.id !== systemId).map((one) => one.name))
      const next: Saved = { ...saved, systems: { ...saved.systems, [systemId]: { ...system, name: wanted, updatedAt: new Date().toISOString() } } }
      write(next)
      useDiagrams.setState({ listing: summariesOf(next) })
    },

    open: async (id) => {
      // A diagram that is only adopted — its canvas never loaded — is put on screen without settling
      // first: settling would write the empty canvas over what is kept. One that is on show already
      // stays as it is.
      const firstLoad = id === current().id && useDiagram.getState().model.nodes.length === 0
      const saved = firstLoad ? read() : settled()
      const target = saved.diagrams.find((diagram) => diagram.id === id)
      if (!target) return
      if (target.id === current().id && !firstLoad) return
      await show(target.model, target, saved)
    },

    openSystem: async (systemId) => {
      const system = systemsKept().systems[systemId]
      if (system === undefined) return
      // The system remembers where its visitor was: the diagram last on show there, while it is still kept in this system.
      const kept = diagramsKept()
      const last = system.lastOpenedDiagramId === undefined ? undefined : kept.find((diagram) => diagram.id === system.lastOpenedDiagramId && diagram.systemId === systemId)
      // Where that one has moved away or gone, the top of the system takes its place.
      const target = last ?? kept.find((diagram) => diagram.id === system.rootDiagramId && diagram.systemId === systemId)
      if (target === undefined) return
      await current().open(target.id)
    },

    deleteSystem: async (systemId) => {
      const ui = useUi.getState()
      if (ui.viewOnly || ui.presenting !== null) return
      const saved = settled()
      const openId = current().id
      const going = withoutSystem(saved, systemId)
      if (going === null) return
      // What the browser knew of the diagrams' links and files goes with them. So does the recording that lived in one.
      const recorder = useUi.getState()
      if (
        recorder.recording &&
        recorder.recordingContext &&
        going.removed.some((gone) => recorder.recordingContext!.homeId === gone.id || recorder.recordingContext!.stack.some((visit) => visit.diagramId === gone.id))
      ) {
        recorder.setRecording(false)
        recorder.setStep(null)
      }
      let next = going.saved
      let lost = 0
      for (const gone of going.removed) {
        forgetShare(gone.id, storage())
        forgetFile(gone.id, storage())
        const swept = unlinked(next, gone.id)
        next = swept.saved
        lost += swept.lost
      }
      // Another system takes the visitor: the one visited most recently, where its visitor was last. When none survives,
      // an Untitled system is made, so the store is never empty (the change, systems).
      const survivors = [...Object.values(next.systems)].sort((one, other) => (one.updatedAt < other.updatedAt ? 1 : -1))
      let spot: StoredDiagram | undefined
      for (const survivor of survivors) {
        const last = survivor.lastOpenedDiagramId === undefined ? undefined : next.diagrams.find((diagram) => diagram.id === survivor.lastOpenedDiagramId && diagram.systemId === survivor.id)
        spot = last ?? next.diagrams.find((diagram) => diagram.id === survivor.rootDiagramId)
        if (spot !== undefined) break
      }
      let minted: ReturnType<typeof newSystem> | undefined
      if (spot === undefined) {
        minted = newSystem(next, emptyModel().packs)
        spot = minted.diagram
      }
      const firstGoneStop = current().trail.findIndex((stop) => going.removed.some((gone) => gone.id === stop.diagram))
      const trail = firstGoneStop >= 0 ? current().trail.slice(0, firstGoneStop) : current().trail
      // The visitor may stand in the system that goes: its name is given up only once the keeper has
      // taken the save — a refusal leaves everything exactly as it was.
      const finalSaved = minted === undefined ? next : minted.saved
      if (!current().applySaved({ ...finalSaved, trail })) return
      if (going.removed.some((gone) => gone.id === openId)) useDiagrams.setState({ id: '' })
      pushStep({
        label: `delete system: "${going.system.name}"`,
        diagrams: [
          ...going.removed.map((diagram) => ({ id: diagram.id, before: diagram, after: null as StoredDiagram | null })),
          ...sweptChanges(saved, next, new Set(going.removed.map((diagram) => diagram.id))).map((change) => ({ id: change.id, before: change.before, after: change.after as StoredDiagram | null })),
          ...(minted === undefined ? [] : [{ id: minted.diagram.id, before: null as StoredDiagram | null, after: minted.diagram }]),
        ],
        systemsBefore: saved.systems,
        systemsAfter: minted === undefined ? next.systems : minted.saved.systems,
        openBefore: { id: openId, trail: current().trail, viewport: current().viewport },
        openAfter: { id: spot.id, trail: [], viewport: null },
      })
      useDiagrams.setState({ trail, listing: summariesOf(finalSaved) })
      await show(spot.model, spot, { ...finalSaved, trail })
      if (lost > 0) useUi.getState().toast('info', `${count(lost, 'block')} that opened what went no longer do.`)
    },

    showBlockInParent: async (diagramId) => {
      const saved = settled()
      const child = saved.diagrams.find((diagram) => diagram.id === diagramId)
      // A diagram at the top of its system has nothing above it to show.
      const above = child !== undefined ? child.parent : null
      if (above === null) return
      const parent = saved.diagrams.find((diagram) => diagram.id === above.diagramId)
      if (parent === undefined) return
      await show(parent.model, parent, saved, { pick: above.blockId })
    },

    openFrom: async (blockId, options) => {
      // Opened once, however many clicks arrive while it is being read.
      if (switching) return false
      switching = true
      try {
        const { id, name, trail } = current()
        const block = useDiagram.getState().model.nodes.find((node) => node.id === blockId)
        const saved = settled()
        // The diagram a block opens is the one that is the inside of it. A stand-in opens the diagram it stands for.
        const standIn = isRef(block?.standIn) ? block.standIn : undefined
        const target = childOfBlock(id, blockId, saved.diagrams) ?? (standIn ? saved.diagrams.find((diagram) => diagram.id === standIn.diagram) : undefined)
        // The diagram was removed, or was never in this browser: the block opens nothing.
        if (!target || target.id === id) return false

        // One that is already above this diagram is gone back to, not opened again, so the way back never runs in a circle.
        const above = trail.findIndex((stop) => stop.diagram === target.id)
        if (above !== -1) {
          await goBack(saved, above, options?.keepRecording)
          return true
        }
        await show(target.model, target, saved, {
          trail: [...trail, { diagram: id, name, block: blockId }],
          whole: true,
          ...(options?.keepRecording ? { keepRecording: true } : {}),
        })
        return true
      } finally {
        switching = false
      }
    },

    back: async (diagram, options) => {
      if (switching) return
      switching = true
      try {
        const trail = current().trail
        const at = diagram === undefined ? trail.length - 1 : trail.findIndex((stop) => stop.diagram === diagram)
        if (at >= 0) await goBack(settled(), at, options?.keepRecording)
      } finally {
        switching = false
      }
    },

    /** The way up one level, to the diagram this one was opened from. Nothing when it is the top. */
    up: async () => {
      await current().back()
    },

    /** Shows a diagram as the browser's Back or Forward chose it: not written to the history again. */
    historyTo: async (id, trail, pick) => {
      const saved = settled()
      const target = saved.diagrams.find((diagram) => diagram.id === id)
      // An entry whose diagram has been removed is skipped: the person is told, and nothing is shown twice.
      if (!target) {
        useUi.getState().toast('info', 'That diagram is no longer kept in this browser.')
        return
      }
      if (target.id === current().id) return
      beginBrowserMove()
      await show(target.model, target, saved, { trail, pick: pick ?? null })
    },

    /** Asks the browser to go back or forward one diagram, the same as its own buttons. */
    historyStep: (forward: boolean) => {
      if (forward) history.forward()
      else history.back()
    },

    /** Reads a popstate from the browser's Back or Forward and shows the diagram it names. */
    historyPop: async (state: unknown) => {
      const entry = entryOf(state)
      if (!entry) return
      await current().historyTo(entry.id, entry.trail, entry.pick)
    },

    create: async (name) => {
      // Nothing changes in what is only looked at, and nothing in a talk.
      const ui = useUi.getState()
      if (ui.viewOnly || ui.presenting !== null) return
      const made = newSystem(settled(), emptyModel().packs, name)
      await show(made.diagram.model, made.diagram, made.saved)
    },

    setChildBlock: (childId, parentDiagramId, blockId) => {
      // A diagram is never put beneath its own descendant: the way up would run in a circle, and no tree stands in one.
      // Read on what is kept, before anything is written.
      const kept = diagramsKept()
      if (descendantIds(childId, kept).includes(parentDiagramId)) {
        useUi.getState().toast('error', 'That would put a diagram inside itself, so it was not moved.')
        return
      }
      const saved = settled()
      const child = saved.diagrams.find((diagram) => diagram.id === childId)
      const parent = saved.diagrams.find((diagram) => diagram.id === parentDiagramId)
      if (!child || !parent || parent.id === child.id) return
      // Everything beneath goes with it: a tree cannot straddle two systems.
      const moving = [child.id, ...descendantIds(child.id, saved.diagrams)]
      const systems: Record<string, SystemRecord> = { ...saved.systems }
      // What the child stood at the top of alone, with nothing left in it, is no system any more.
      if (child.parent === null && saved.systems[child.systemId]?.rootDiagramId === child.id) {
        const left = saved.diagrams.filter((diagram) => !moving.includes(diagram.id) && diagram.systemId === child.systemId)
        if (left.length === 0) {
          for (const id of Object.keys(systems)) {
            if (id === child.systemId) delete systems[id]
          }
        }
      }
      // The names of the moved tree stand alone in the system they join, as any diagram's must.
      const taken = saved.diagrams.filter((diagram) => !moving.includes(diagram.id) && diagram.systemId === parent.systemId).map((diagram) => diagram.name)
      const names = new Map<string, string>()
      for (const id of moving) {
        const diagram = saved.diagrams.find((own) => own.id === id)
        if (diagram === undefined) continue
        const name = uniqueNameInSystem(diagram.name, taken)
        names.set(id, name)
        taken.push(name)
      }
      const next: Saved = {
        ...saved,
        systems,
        diagrams: saved.diagrams.map((diagram) => {
          if (diagram.id === child.id) return { ...diagram, systemId: parent.systemId, parent: { diagramId: parentDiagramId, blockId }, ...(names.get(diagram.id) !== undefined ? { name: names.get(diagram.id)! } : {}) }
          if (moving.includes(diagram.id)) return { ...diagram, systemId: parent.systemId, ...(names.get(diagram.id) !== undefined ? { name: names.get(diagram.id)! } : {}) }
          return diagram
        }),
      }
      write(next)
      useDiagrams.setState({ listing: summariesOf(next) })
    },

    zoomIn: async (blockId) => {
      // Opened once, however many clicks arrive while the reading and the making are under way.
      if (switching) return false
      switching = true
      try {
        // Nothing changes in what is only looked at, and nothing in a talk.
        const ui = useUi.getState()
        if (ui.viewOnly || ui.presenting !== null) return false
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
          await show(existing.model, existing, saved, { trail: [...from.trail, { diagram: from.id, name: from.name, block: blockId }], whole: true })
          return true
        }
        if (existing !== undefined) return false
        const home = saved.diagrams.find((own) => own.id === from.id)
        const id = newDiagramId()
        // The mark on the block is part of the step, not a change of its own, so the whole zoom is one undo.
        const modelBefore = live.model
        const modelAfter = { ...modelBefore, nodes: modelBefore.nodes.map((node) => (node.id === blockId ? { ...node, opens: id } : node)) }
        // The frame alone, named after the block: the canvas is otherwise empty, and nothing comes along.
        const started = detailStart(modelAfter, blockId, from.id, live.packs, { around: false })
        const made = storedDiagram(started, DEFAULT_VIEWPORT, {
          id,
          name: uniqueDiagramName(saved, insideName(block.name)),
          systemId: home?.systemId ?? '',
          parent: { diagramId: from.id, blockId },
        })
        const before = home ?? storedDiagram(modelBefore, from.viewport ?? DEFAULT_VIEWPORT, { id: from.id, name: from.name, systemId: made.systemId })
        useDiagram.getState().assume(modelAfter)
        const savedWithChild = upsert(settled(), made)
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
        await show(started, made, savedWithChild, { trail, whole: true })
        return true
      } finally {
        switching = false
      }
    },

    move: async (nodeIds, name) => {
      const diagram = useDiagram.getState()
      const from = current()
      // With no name given, the group left behind and the new diagram take the name of the first block, as the dialog suggested.
      const wanted = name.trim() || diagram.model.nodes.find((node) => nodeIds.includes(node.id))?.name || UNTITLED_DIAGRAM
      const id = newDiagramId()
      const moved = extract(diagram.model, nodeIds, { id, name: wanted }, { id: from.id }, diagram.packs)
      if (!moved) return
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
      await show(moved.detail, made, upsert(saved, made), { trail: [...from.trail, { diagram: from.id, name: from.name, block: group }], whole: true })
    },

    duplicateSystem: async () => {
      // Nothing changes in what is only looked at, and nothing in a talk.
      const ui = useUi.getState()
      if (ui.viewOnly || ui.presenting !== null) return
      const { id } = current()
      // Only a system's top is copied, and with it everything beneath: a child alone is never duplicated (the change,
      // edge cases). Read on what is kept, before anything is written.
      if (diagramsKept().find((diagram) => diagram.id === id)?.parent !== null) return
      const saved = settled()
      const open = saved.diagrams.find((diagram) => diagram.id === id)
      if (open === undefined) return
      const made = systemCopy(saved, open.systemId)
      if (made === null) return
      const copyRoot = made.diagrams.find((diagram) => diagram.parent === null)!
      // Kept first: a browser that cannot keep anything is told so, and nothing is made.
      if (!write({ ...made.saved, open: copyRoot.id })) return
      pushStep({
        label: `duplicate system: "${made.system.name}"`,
        diagrams: made.diagrams.map((diagram) => ({ id: diagram.id, before: null, after: diagram })),
        systemsBefore: saved.systems,
        systemsAfter: made.saved.systems,
        openBefore: { id, trail: current().trail, viewport: current().viewport },
        openAfter: { id: copyRoot.id, trail: [], viewport: null },
      })
      await show(copyRoot.model, copyRoot, made.saved)
    },

    remove: async (id = current().id) => {
      // A root is its system's overview, and it is never removed on its own: the system is, whole (the change,
      // deleting). The word is said on what is kept, before anything is written.
      const kept = diagramsKept()
      const ownSystem = kept.find((diagram) => diagram.id === id)?.systemId
      if (ownSystem !== undefined && ownSystem !== '' && systemsKept().systems[ownSystem]?.rootDiagramId === id) {
        useUi.getState().toast('info', `Delete the system instead — its overview is never removed on its own.`)
        return
      }
      await takeAway([id])
    },

    deleteDiagrams: async (ids) => {
      const ui = useUi.getState()
      if (ui.viewOnly || ui.presenting !== null) return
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
      if (ui.viewOnly || ui.presenting !== null) return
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
      // Every block taken that has an inside: the inside, and everything beneath it, goes with the block.
      const going: string[] = []
      for (const blockId of named) {
        const child = childOfBlock(id, blockId, saved.diagrams)
        if (child !== undefined) going.push(child.id, ...descendantIds(child.id, saved.diagrams))
      }
      const unique = [...new Set(going)]
      const snapshots = unique.map((gone) => saved.diagrams.find((diagram) => diagram.id === gone)!).filter((found) => found !== undefined)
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
        forgetShare(gone, storage())
        forgetFile(gone, storage())
      }
      for (const gone of unique) next = without(next, gone).saved
      const firstGoneStop = current().trail.findIndex((stop) => unique.includes(stop.diagram))
      const trail = firstGoneStop >= 0 ? current().trail.slice(0, firstGoneStop) : current().trail
      // A diagram going away ends a recording that lives in one of them or runs through one. Said only
      // once the keeper has taken the save: a refusal leaves the recording running.
      const recorder = useUi.getState()
      if (
        recorder.recording &&
        recorder.recordingContext &&
        unique.some((gone) => recorder.recordingContext!.homeId === gone || recorder.recordingContext!.stack.some((visit) => visit.diagramId === gone))
      ) {
        recorder.setRecording(false)
        recorder.setStep(null)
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
      current().applySaved({ ...next, trail })
      useDiagrams.setState({ trail, listing: summariesOf(next) })
      if (lost > 0) useUi.getState().toast('info', `${count(lost, 'block')} that opened what went no longer do.`)
    },

    updateStoredModel: (id, model) => {
      const saved = read()
      const existing = saved.diagrams.find((diagram) => diagram.id === id)
      if (!existing) return
      const next = upsert(saved, storedDiagram(model, existing.viewport, { id: existing.id, name: existing.name, systemId: existing.systemId, parent: existing.parent }))
      write(next)
      useDiagrams.setState({ listing: summariesOf(next) })
    },

    importModel: async (model, name) => {
      // A model that comes in alone becomes a system of its own, so nothing is ever kept outside one (the change,
      // systems). It keeps the name it came with, the way a bundle's diagrams do; the system takes that name too.
      const made = newSystem(settled(), model.packs, name)
      const diagram = { ...made.diagram, model, ...(name.trim() === '' ? {} : { name }) }
      await show(model, diagram, upsert(made.saved, diagram))
    },

    openBundle: async (entries, options) => {
      if (entries.length === 0) return
      const asSaved = entries.map((entry) => storedDiagram(entry.model, DEFAULT_VIEWPORT, { id: entry.id, name: entry.name, systemId: entry.systemId, parent: entry.parent }))
      const ids = new Map(entries.map((entry, index) => [entry.id, index === 0 && options?.replaceId ? options.replaceId : newDiagramId()] as const))
      const carries = entries.some((entry) => entry.systemId !== undefined)
      const arranged = carries
        ? {
            diagrams: reidentified(asSaved, ids).map((diagram) => ({ ...diagram, systemId: ids.get(diagram.systemId) ?? diagram.systemId })),
            systems: Object.fromEntries(
              (options?.systems ?? [])
                .map((system) => ({ ...system, id: ids.get(system.id) ?? system.id, rootDiagramId: ids.get(system.rootDiagramId) ?? system.rootDiagramId }))
                .map((system) => [system.id, system]),
            ),
          }
        : intoSystems(reidentified(asSaved, ids))
      const linked = followedDiagrams(arranged.diagrams)
      let saved = options?.replaceId ? without(settled(), options.replaceId).saved : settled()
      saved = { ...saved, systems: { ...saved.systems, ...arranged.systems } }
      const made: StoredDiagram[] = []
      for (const [index, diagram] of linked.entries()) {
        const name = index === 0 && options?.replaceId ? diagram.name : uniqueDiagramName(saved, diagram.name)
        const named = { ...diagram, name }
        saved = upsert(saved, named)
        made.push(named)
      }
      const byFile = new Map<string, string>()
      for (const [fileId, newId] of ids) byFile.set(fileId, newId)
      saved = withFileIds(saved, new Map([...fileIds, ...byFile]))
      const [main] = made
      if (!main) return
      await show(main.model, main, saved)
    },

    importFile: async (file) => {
      let text: string
      try {
        text = await file.text()
      } catch {
        useUi.getState().toast('error', `"${file.name}" could not be read.`, { detail: 'The file could not be opened in this browser.' })
        return false
      }
      return (await importText(text, file.name)) !== null
    },

    saveAs: () => {
      const saved = settled()
      const linked = linkedDiagrams(saved, current().id)
      downloadDiagrams(followedDiagrams(linked), current().name, systemsCovering(linked, Object.values(saved.systems)))
    },

    openRemote: async (providerId) => {
      const provider = providerOf(providerId)
      if (!provider) return false
      const opened = await provider.open()
      if (!opened.ok) {
        tellProblem(opened.problem, provider, 'open')
        return false
      }
      const mainId = await importText(opened.text, opened.ref.name)
      if (mainId === null) return false
      noteFile(mainId, opened.ref, storage())
      if (current().id === mainId) useDiagrams.setState({ file: opened.ref })
      return true
    },

    saveRemoteAs: async (providerId, options) => {
      const provider = providerOf(providerId)
      if (!provider) return false
      const { id, name } = current()
      const saved = settled()
      const linked = linkedDiagrams(saved, id)
      const text = bundleText(followedDiagrams(linked), systemsCovering(linked, Object.values(saved.systems)))
      const suggested = options?.filename?.trim() || fileStem(name)
      const saveOptions: SaveAsOptions = {}
      if (options?.pickFolder !== undefined) saveOptions.pickFolder = options.pickFolder
      if (options?.newFolder?.trim()) saveOptions.newFolder = options.newFolder.trim()
      const written =
        Object.keys(saveOptions).length > 0 ? await provider.saveAs(suggested, text, saveOptions) : await provider.saveAs(suggested, text)
      if (!written.ok) {
        tellProblem(written.problem, provider, 'save')
        return false
      }
      noteFile(id, written.ref, storage())
      if (current().id === id) useDiagrams.setState({ file: written.ref })
      useUi.getState().toast('success', `Saved to "${written.ref.name}" on ${provider.label}.`)
      return true
    },

    save: async (force = false) => {
      if (saving) {
        again = true
        againForce = againForce || force
        return false
      }
      saving = true
      let nextForce = force
      try {
        while (true) {
          const { id } = current()
          const saved = settled()
          const linked = linkedFileFor(saved, id, storage())
          if (!linked) {
            current().saveAs()
            return true
          }
          const provider = providerOf(linked.ref.provider)
          if (!provider || !provider.available()) {
            const label = provider?.label ?? (linked.ref.provider === 'drive' ? 'Google Drive' : 'this computer')
            current().saveAs()
            useUi.getState().toast('info', `${label} is not set up on this page, so the diagram was downloaded instead.`)
            return true
          }
          const ownerLinked = linkedDiagrams(saved, linked.owner)
          const text = bundleText(followedDiagrams(ownerLinked), systemsCovering(ownerLinked, Object.values(saved.systems)))
          const written = await provider.save(linked.ref, text, nextForce)
          if (!written.ok) {
            if (written.problem === 'gone') {
              forgetFile(linked.owner, storage())
              if (current().id === id) useDiagrams.setState({ file: null })
            }
            tellProblem(written.problem, provider, 'save', linked.ref)
            return false
          }
          noteFile(linked.owner, written.ref, storage())
          if (current().id === id) useDiagrams.setState({ file: written.ref })
          if (again) {
            again = false
            nextForce = againForce
            againForce = false
            continue
          }
          useUi.getState().toast('success', `Saved to "${written.ref.name}" on ${provider.label}.`)
          return true
        }
      } finally {
        saving = false
        again = false
        againForce = false
      }
    },

    toShare: () => {
      const text = sharedText()
      return { of: mark(text), size: new TextEncoder().encode(text).byteLength }
    },

    share: async (proof, page) => {
      const { id } = current()
      const text = sharedText()
      const plain = new TextEncoder().encode(text)
      // Said here, with the reason, rather than by the service after sending half a megabyte for nothing.
      if (plain.byteLength > SHARE_MAX_BYTES) return { ok: false, reason: 'size' }
      // A diagram that was shared before keeps its share, and so its link.
      const had = shareOf(id, storage())
      const name = had?.id ?? newShareId()
      const word = had?.word ?? newShareWord()
      const sealed = await seal(plain, had?.key)
      const sent = await sendShare({ id: name, bytes: sealed.bytes, word }, proof)
      if (!sent.ok) return sent

      const record: ShareRecord = { id: name, key: sealed.key, word, expiresAt: sent.value.expiresAt, of: mark(text) }
      return { ok: true, link: linkTo(page, record), expiresAt: record.expiresAt, remembered: noteShare(id, record, storage()) }
    },

    stopSharing: async () => {
      const { id } = current()
      const had = shareOf(id, storage())
      if (!had) return { ok: true }
      const ended = await endShare(had.id, had.word)
      if (!ended.ok) return ended
      forgetShare(id, storage())
      return { ok: true }
    },

    // The same packing as an anonymous link: one or more diagrams in a bundle with their ids, so deep links always find the main diagram.
    toTeamJson: () => sharedText(),

    openShared: async (link, clear) => {
      // Each is said here, where the person is waiting for a diagram: nothing else can say why none came.
      if (link.key === null) {
        const token = await firebaseAuth().idToken()
        if (!token) {
          // The link stays in the address: sign in, then the same open is tried again.
          useUi.getState().toast('error', 'Sign in to open this team link.', {
            stays: true,
            action: {
              label: 'Sign in',
              run: () => {
                void firebaseAuth().signInWithGoogle().then(async (who) => {
                  if (!who) return
                  await useDiagrams.getState().openShared(link, clear)
                })
              },
            },
          })
          return
        }
        const fetched = await fetchTeamShare(link.id, token)
        if (!fetched.ok) {
          useUi.getState().toast(
            'error',
            fetched.reason === 'word'
              ? 'Your sign-in is too old for this team link. Sign in again to open it.'
              : whyNot(fetched.reason, 'open'),
          )
          return
        }
        const result = await importDiagram(JSON.stringify(fetched.value.diagram))
        if (!result.ok) {
          useUi.getState().toast('error', 'What was shared is not a diagram this app can open. Nothing was changed.', { detail: result.errors.slice(0, 4).join('\n') })
          return
        }
        const title = result.name || UNTITLED_DIAGRAM
        tellOpened(title, await importMany(result, title, ' from a shared link'), result)
        // A copy from a team link remembers where it came from, and how far it had come, so a later publish can be told
        // apart from what this browser has.
        setOrigin(current().id, { share: link.id, version: fetched.value.version ?? 1 }, storage())
        clear()
        return
      }
      const fetched = await fetchShare(link.id)
      if (!fetched.ok) {
        useUi.getState().toast('error', whyNot(fetched.reason, 'open'))
        return
      }
      const opened = await unseal(fetched.value, link.key)
      if (!opened.ok) {
        useUi.getState().toast('error', 'The link is not whole: its key does not open what was shared. Ask for the link again.')
        return
      }
      const result = await importDiagram(new TextDecoder().decode(opened.plain))
      if (!result.ok) {
        useUi.getState().toast('error', 'What was shared is not a diagram this app can open. Nothing was changed.', { detail: result.errors.slice(0, 4).join('\n') })
        return
      }
      // What was shared names its diagram. What does not is opened as "Untitled diagram", as an empty app is.
      const title = result.name || UNTITLED_DIAGRAM
      tellOpened(title, await importMany(result, title, ' from a shared link'), result)
      clear()
    },

    openTeamVersion: async (share, n, text) => {
      const result = await importDiagram(text)
      if (!result.ok) {
        useUi.getState().toast('error', 'That version is not a diagram this app can open. Nothing was changed.', { detail: result.errors.slice(0, 4).join('\n') })
        return false
      }
      // The copy takes the version's name beside what it holds, so it is not mistaken for the diagram it was opened from.
      // A version that carries no name of its own (a link of one diagram has none) is named after the copy it stands beside.
      const title = result.name || current().name || UNTITLED_DIAGRAM
      const named = `${title} (version ${n})`
      tellOpened(named, await importMany({ ...result, name: named }, named, ' from a shared link'), result)
      // A version opened is a copy too: it remembers how far it had come, so its own bar stays quiet until a newer publish.
      setOrigin(current().id, { share, version: n }, storage())
      return true
    },
  }
}

export const useDiagrams = create<DiagramsState>(createDiagramsState)

// The order of every change is kept against this store's diagram: the watcher is told when the
// diagram's own history moves, so "take that back" can answer to the newer of it and a step.
watchHistory({
  recorded: () => noteContentChange(useDiagrams.getState().id),
  takenBack: () => contentWentBack(useDiagrams.getState().id),
  doneAgain: () => contentWentForward(useDiagrams.getState().id),
})

const count = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`
