import { useMemo } from 'react'
import { create } from 'zustand'
import type { Viewport } from '@xyflow/react'
import { downloadDiagram, importDiagram, tellLeftOut } from '../io/importExport.ts'
import type { ImportResult } from '../io/importExport.ts'

import { warmDrive } from '../io/files/driveProvider.ts'
import { fileOf, forgetFile } from '../io/files/links.ts'
import { forgetFileWrite } from './fileWrites.ts'
import { providerOf } from '../io/files/providers.ts'
import type { FileRef, ProviderId, SaveAsOptions } from '../io/files/types.ts'
import type { SharedLink } from '../io/share.ts'
import type { Refusal } from '../io/share.ts'
import { forgetShare } from '../io/shareRecords.ts'
import {
  insideName,
  withoutSystem,
  systemCopy,
  duplicateDiagram,
  linkedDiagrams,
  renameDiagram,
  reidentified,
  newSystem,
  storedDiagram,
  summariesOf,
  uniqueDiagramName,
  unlinked,
  UNTITLED_SYSTEM,
  upsertDiagram,
  viewToShow,
  removeDiagram,
  rebasedBundle,
  systemsCovering,
} from '../io/diagrams.ts'
import { childOfBlock, descendantIds, pathOf, stopsTo, treeProblems, uniqueNameInSystem } from '../io/systems.ts'
import { resolveOpens } from '../io/migrate.ts'
import { DEFAULT_VIEWPORT, NOT_KEPT, UNTITLED_DIAGRAM, loadSaved, newDiagramId, pageStorage, saveSaved } from '../io/storage.ts'
import type { DiagramSummary, Saved, StorageLike, StoredDiagram, SystemRecord } from '../io/storage.ts'
import type { Stop } from '../io/storage.ts'
import { describeLeftOut } from '../packs/registry.ts'
import { detailStart, extract } from '../model/detail.ts'
import * as ops from '../model/ops.ts'
import { remember } from './navHistory.ts'
import type { HistoryPolicy } from './navHistory.ts'
import { playMove } from './navMove.ts'
import { isStandIn, originalOf, standInRef, followingAll } from '../model/standIn.ts'
import { retainDiagramMarks } from '../model/flows.ts'
import { emptyModel } from '../model/defaults.ts'
import type { Model } from '../model/types.ts'
import { useDiagram, watchHistory } from './store.ts'
import { descendants } from '../model/groups.ts'
import { tellOverlapping } from './overlaps.ts'
import { keptUndo } from './undoKeeper.ts'
import { contentWentBack, contentWentForward, restoreContentSeqs, noteContentChange } from './editClock.ts'
import { pushStep } from './structural.ts'
import { isStale, keptEquals, markStale, noteLoaded, takenOverBy } from './staleTab.ts'
import { navActions } from './diagramNav.ts'
import { shareActions } from './diagramShare.ts'
import { fileActions } from './diagramFiles.ts'
import { useUi } from './ui.ts'

/** A read of diagram text that opened: the main model, and every one its blocks open. */
export type ImportOk = Extract<ImportResult, { ok: true }>

/**
 * What the store's action groups share: the reads and writes of the kept diagrams, and the putting of a
 * diagram on screen. The groups (diagramNav, diagramShare, diagramFiles) hold the actions of one concern
 * each; this store owns the shared machinery and the rest of the public API.
 */
export type DiagramsContext = {
  current(): DiagramsState
  read(): Saved
  storage(): StorageLike
  settled(): Saved
  write(saved: Saved): boolean
  show(model: Model, diagram: StoredDiagram, saved: Saved, arrival?: Arrival): Promise<boolean>
  goBack(saved: Saved, at: number, keepRecording?: boolean, history?: HistoryPolicy, stale?: () => boolean): Promise<boolean>
  followedDiagrams(diagrams: readonly StoredDiagram[]): StoredDiagram[]
  importText(text: string, source: string): Promise<string | null>
  importMany(result: ImportOk, filename: string, from?: string): Promise<string | null>
  tellOpened(source: string, opened: string, result: ImportOk): void
}

/*
 * The diagrams kept in this browser, which one is open, and how it was reached. The open one's
 * content lives in the diagram store; the others are only in the browser's storage, and are read and
 * written whole each time one is added, renamed, copied or removed.
 *
 * A block can open another diagram. The diagrams gone through to reach the open one are the trail,
 * with the block that opened each next one, so going back lands where the presenter left off.
 */

/**
 * The state the app starts with, after the saved diagrams are read. `trail` holds the diagrams above
 * the open one as they were left, so a reload or a new tab restores the way back.
 */
export type Start = { id: string; name: string; viewport: Viewport | null; listing: DiagramSummary[]; trail?: Stop[] }

export type { Stop }

/** The result of creating a share: the URL and its expiry, or the service's refusal reason. */
export type ShareOutcome = { ok: true; link: string; expiresAt: string; /** Whether this browser will know the link again. */ remembered: boolean } | { ok: false; reason: Refusal }

/** The result of ending a share: success, or the service's refusal reason. */
export type StopOutcome = { ok: true } | { ok: false; reason: Refusal }

/** How a diagram is put on screen when it is opened or gone back to. */
export type Arrival = {
  /** The diagrams above it. Left out: the way is read from the tree the diagrams make. */
  trail?: Stop[]
  /** Shown whole, as one arrived at through a block is, rather than where its view was left. */
  whole?: boolean
  /** A block to pick, so going back lands on the one that opened the other diagram. */
  pick?: string | null
  /** True when moving between levels while recording a scenario, keeping recording and the Flows tab open. */
  keepRecording?: boolean
  /**
   * What the browser's history is to do about this landing: write a new entry (a person's own move),
   * stand in the place of the current one (a landing that took the place of one that went — an
   * import, a deletion, a restore the undo made), or leave the history alone (a move the browser
   * chose, and the camera of a talk or a recording). The person's own move is the default.
   */
  history?: HistoryPolicy
  /** The view to land with, exact. Left out: the view the diagram was left at, or the whole of it. */
  viewport?: Viewport | null
  /** True when a newer navigation ask has already superseded this landing before it commits. */
  stale?: () => boolean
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
  openSystem: (systemId: string, options?: { history?: HistoryPolicy }) => Promise<void>
  /** Takes a system, its diagrams and everything drawn in them away, as one step that can be taken back whole. Another system opens; when none survives, an Untitled one is made. */
  deleteSystem: (systemId: string) => Promise<void>
  /** Opens the diagram this one is the inside of, with the block it hangs from picked. Nothing for a diagram at the top. */
  showBlockInParent: (diagramId: string) => Promise<void>
  open: (id: string, options?: { pick?: string | null; history?: HistoryPolicy }) => Promise<void>
  /** Opens the diagram a block opens, and remembers the way back. Says whether it did: the diagram may not be kept here. */
  openFrom: (blockId: string, options?: { keepRecording?: boolean; history?: HistoryPolicy }) => Promise<boolean>
  /** Goes back to a diagram above: the nearest one, or one named. The block that opened the next diagram is picked. */
  back: (diagram?: string, options?: { keepRecording?: boolean; history?: HistoryPolicy }) => Promise<void>
  /** Goes up one level, to the diagram the tree names as this one's parent, with the block it hangs from picked. */
  up: () => Promise<void>
  /** Shows a diagram as the browser's Back or Forward chose it, or as a structural step puts its visitor back. Nothing is written to the history unless the caller says to stand in its place. */
  historyTo: (id: string, trail: Stop[], pick?: string | null, options?: { history?: HistoryPolicy; viewport?: Viewport | null }) => Promise<void>
  /** Asks the browser to go back or forward one diagram. */
  historyStep: (forward: boolean) => void
  /** Reads a popstate from the browser's Back or Forward. */
  historyPop: (state: unknown) => Promise<void>
  /** Starts a new, empty diagram with core alone, or, when asked, with the packs of the one open. */
  create: (name?: string, samePacks?: boolean) => Promise<void>
  /**
   * Makes a diagram the inside of a block: it, with everything beneath it, joins the block's system,
   * and the system it stood at the top of alone, if it was one, goes. The change is refused if it
   * would leave a tree that does not stand.
   */
  /** Says whether the keeper took the move; a refusal keeps the diagram where it stood. */
  setChildBlock: (childId: string, parentDiagramId: string, blockId: string) => Promise<boolean>
  /**
   * The one way in: opens the diagram that is the inside of the block, and makes it when there is
   * none yet — named after the block, the frame alone on the canvas. The making, the mark on the
   * block and the move are one step, so one undo takes them back together.
   */
  zoomIn: (blockId: string) => Promise<boolean>
  /** Takes the diagrams named and everything beneath each, as one step that can be taken back whole. */
  deleteDiagrams: (ids: readonly string[]) => Promise<void>
  /** Removes the blocks named and everything that hangs beneath any of them, as one step that can be taken back whole. */
  removeBlocksCascade: (nodeIds: readonly string[], edgeIds: readonly string[]) => Promise<void>
  /** Moves blocks to a diagram of their own. A group that opens it takes their place, and the new diagram is opened. */
  move: (nodeIds: readonly string[], name: string) => Promise<void>
  /** Copies a diagram — the open one by default, or one named by id — and opens the copy. The copy belongs to no system and no block yet. */
  duplicate: (id?: string) => Promise<void>
  /** Copies the whole system the named diagram (the open one by default) stands at the top of, new ids throughout, and opens the copy's top. Nothing for a diagram that hangs from a block. */
  duplicateSystem: (at?: string) => Promise<void>
  /** Takes a diagram away, and with it every block's link to it. Removing the open one opens its neighbour, or a fresh one if it was the last. */
  remove: (id?: string) => Promise<void>
  /** The file the open diagram is linked to, if any. Set by `show`, `openRemote`, `saveRemoteAs`, and cleared when the file is gone. */
  file: FileRef | null
  /** Updates the stored model of a diagram kept in this browser (such as the home diagram while recording inside a child). */
  updateStoredModel: (id: string, model: Model) => void
  /** Opens a diagram as a new one among the saved ones. */
  importModel: (model: Model, name: string) => Promise<boolean>
  /** Opens a multi-diagram bundle (such as a multi-level example), optionally replacing an empty untitled diagram in place. A bundle written with systems carries them and each diagram's place. */
  openBundle: (
    entries: readonly { id: string; name: string; model: Model; systemId?: string; parent?: { diagramId: string; blockId: string } | null }[],
    options?: { replaceId?: string; systems?: readonly SystemRecord[] },
  ) => Promise<boolean>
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
let storageEpoch = 0
const storage = () => backing ?? pageStorage()
export function useDiagramStorage(where: StorageLike): void {
  backing = where
  storageEpoch++
  // What is kept is known from the storage it is kept in now: a stand-in holds what no other one wrote.
  noteLoaded(loadSaved(where).saved ?? null)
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

/** Why a move could not stand, in one word. */
export type MoveRefusal = 'missing-diagram' | 'missing-block' | 'occupied' | 'descendant'

/**
 * Decides the move of a diagram, with everything beneath it, into a block of another diagram, before
 * anything is written. The moved tree keeps its ids, its models, its views and its own parents; it
 * lands in the system of the block it hangs from, with names made to stand alone there; a system
 * that held only the moved tree is no system any more. A move that would tear the tree, land on an
 * occupied block, or name a diagram or a block that is not here, is refused.
 */
export function moveIntoSystem(
  saved: Saved,
  childId: string,
  parentDiagramId: string,
  blockId: string,
): { saved: Saved; movedIds: string[]; removedSystemId: string | null } | { refuse: MoveRefusal } {
  const child = saved.diagrams.find((diagram) => diagram.id === childId)
  const parent = saved.diagrams.find((diagram) => diagram.id === parentDiagramId)
  if (child === undefined || parent === undefined || child.id === parent.id) return { refuse: 'missing-diagram' }
  // A diagram is never put beneath its own descendant: the way up would run in a circle, and no tree stands in one.
  if (descendantIds(childId, saved.diagrams).includes(parentDiagramId)) return { refuse: 'descendant' }
  if (!parent.model.nodes.some((node) => node.id === blockId)) return { refuse: 'missing-block' }
  // One block holds one inside: an occupied block takes nobody new.
  if (childOfBlock(parentDiagramId, blockId, saved.diagrams) !== undefined) return { refuse: 'occupied' }

  const moving = [child.id, ...descendantIds(child.id, saved.diagrams)]
  const systems: Record<string, SystemRecord> = { ...saved.systems }
  let removedSystemId: string | null = null
  // What the child stood at the top of alone, with nothing left in it, is no system any more.
  if (child.parent === null && saved.systems[child.systemId]?.rootDiagramId === child.id) {
    const left = saved.diagrams.filter((diagram) => !moving.includes(diagram.id) && diagram.systemId === child.systemId)
    if (left.length === 0) {
      removedSystemId = child.systemId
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
  const diagrams = saved.diagrams.map((diagram) => {
    if (!moving.includes(diagram.id)) return diagram
    if (diagram.id === child.id) return { ...diagram, systemId: parent.systemId, parent: { diagramId: parentDiagramId, blockId }, ...(names.get(diagram.id) !== undefined ? { name: names.get(diagram.id)! } : {}) }
    return { ...diagram, systemId: parent.systemId, ...(names.get(diagram.id) !== undefined ? { name: names.get(diagram.id)! } : {}) }
  })
  const next: Saved = { ...saved, systems, diagrams }
  // A last-opened pointer that named the system the move emptied names nothing now; it goes.
  if (next.lastOpenedSystemId !== undefined && next.systems[next.lastOpenedSystemId] === undefined) delete next.lastOpenedSystemId
  return { saved: next, movedIds: moving, removedSystemId }
}

/** Every diagram kept in this browser, for the map and the diagrams list. */
export function diagramsKept(): StoredDiagram[] {
  return read().diagrams
}

/**
 * The heavy diagrams stay out of the store (only the open one is live in `useDiagram`), so views that
 * need the whole set read the storage. The store's `listing` changes exactly when what is kept does,
 * so these hooks subscribe to it and cache the storage read against it: a re-render for any other
 * reason reuses the last read. The storage stand-in swaps under tests without a listing change, so it
 * is counted in the cache key too.
 */
let readCache: { epoch: number; listing: readonly unknown[]; saved: Saved } | null = null

/** The storage read behind the kept views, taken again when the listing it was read for has changed, or the storage stand-in has been swapped. */
export function keptSaved(listing: readonly unknown[]): Saved {
  if (readCache === null || readCache.epoch !== storageEpoch || readCache.listing !== listing) {
    readCache = { epoch: storageEpoch, listing, saved: read() }
  }
  return readCache.saved
}

/** The whole save as it is kept this moment, for the structural steps to read and change. */
export function keptSave(): Saved {
  return read()
}

/** Every diagram kept in this browser, as a view that follows the diagrams store. */
export function useDiagramsKept(): StoredDiagram[] {
  const listing = useDiagrams((state) => state.listing)
  return keptSaved(listing).diagrams
}

/** The systems kept in this browser, as a view that follows the diagrams store. */
export function useSystemsKept(): Record<string, SystemRecord> {
  const listing = useDiagrams((state) => state.listing)
  return keptSaved(listing).systems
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

/** Every diagram kept in this browser, with the open one's live model in place of what was last kept — for views that compare what is on screen against what went out or was written, where what the browser last kept would answer a step late. */
export function diagramsKeptWithLive(openId: string, open: Model): StoredDiagram[] {
  return diagramsWithLive(openId, open, diagramsKept())
}

/** The same diagrams, with every stand-in and cross-diagram step brought up to date against the others in the set. This is the publishing's own bringing up to date, shared with the store's context. */
function followedSetOf(diagrams: readonly StoredDiagram[]): StoredDiagram[] {
  const around = (id: string) => diagrams.find((own) => own.id === id)?.model
  return diagrams.map((diagram) => {
    let model = followingAll(diagram.model, around)
    for (const other of diagrams) {
      if (other.id !== diagram.id) model = retainDiagramMarks(model, other.id, other.model)
    }
    return model === diagram.model ? diagram : { ...diagram, model }
  })
}

/** What a publish of the named diagram would carry now: the drawings it opens beneath, selected the way a publish selects them, brought up to date against one another, and rebased so the one that goes out stands first — the open one read live, and an empty canvas left to what is kept of it where no diagram has been put on the canvas at all, the way the save before a publish settles it. This is the comparison's one selection: what would go out if it went out now. */
export function publishBundleOf(openId: string, open: Model): StoredDiagram[] {
  const saved = keptSave()
  const known = saved.diagrams.find((one) => one.id === openId)
  // An empty canvas says "emptied" only once a diagram has been put on the canvas at all: before
  // `openReady` it means the page is still bringing one in, and what is kept stands for it.
  const onScreen = useDiagram.getState().putOnScreen === true
  const drawn = !onScreen && open.nodes.length === 0 && (known?.model.nodes.length ?? 0) > 0 ? (known!.model as Model) : open
  const live = { ...saved, diagrams: diagramsWithLive(openId, drawn, saved.diagrams) }
  const linked = linkedDiagrams(live, openId)
  const bundle = rebasedBundle(followedSetOf(linked), systemsCovering(linked, Object.values(live.systems)))
  return bundle.diagrams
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
/** The systems a file named, mapped to the ids this browser gave them, kept with the same preferences. */
let systemIds = new Map<string, string>()
/** The maps as they will be stored with the next save, without changing module state yet. */
function savedWithIds(saved: Saved, files: ReadonlyMap<string, string>, systems: ReadonlyMap<string, string>): Saved {
  return { ...saved, prefs: { ...saved.prefs, fileIds: Object.fromEntries(files), systemIds: Object.fromEntries(systems) } }
}
function rememberFileIds(map: ReadonlyMap<string, string>): void {
  const next = new Map(map)
  if (!write(savedWithIds(read(), next, systemIds))) return
  fileIds = next
}
/** Brings the file-id and system-id maps back after a reload. */
export function adoptFileIds(saved: Saved): void {
  const kept = saved.prefs?.fileIds
  fileIds = new Map(Object.entries(kept ?? {}))
  systemIds = new Map(Object.entries(saved.prefs?.systemIds ?? {}))
}
/** The system here that the file a link came from named, when one is known. */
export function localSystemOf(fileSystemId: string): string | undefined {
  return systemIds.get(fileSystemId)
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
    forgetFileWrite(diagramId, store)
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
  const kept = useDiagramsKept()
  return useMemo(() => childOfBlock(diagramId, blockId, kept) !== undefined, [diagramId, blockId, kept])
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

/** The kept views read again. A save from another tab does not change the list on the page, so the cache is let go by hand. */
export function refreshKeptViews(): void {
  storageEpoch++
}

function write(saved: Saved): boolean {
  // A tab that has fallen behind writes nothing, so what another tab kept stands; its card is already on show.
  if (isStale()) return false
  // A tree that does not stand is never kept; the change that made it is refused with a word in the console.
  const guarded = guardTree(saved)
  if (guarded === null) return false
  // Where another tab has saved the open diagram since this one last saw or kept it, this save would
  // go over the newer version — unless it carries exactly what is kept, as a landing does when it
  // writes back the version it has just read.
  const openId = useDiagrams.getState().id
  if (openId !== '') {
    const fresh = loadSaved(storage()).saved ?? null
    const verdict = takenOverBy(openId, fresh, saved.diagrams.find((entry) => entry.id === openId)?.model)
    if (verdict !== 'clean' && !keptEquals(saved, fresh, openId)) {
      markStale(fresh?.diagrams.find((diagram) => diagram.id === openId)?.name ?? useDiagrams.getState().name, verdict === 'deleted')
      return false
    }
  }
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

export function createDiagramsState(): DiagramsState {
  const current = () => useDiagrams.getState()
  // Whether a zoom-in is being put on screen now: a second ask inside it opens nothing twice (the
  // diagramNav group keeps its own guard for its own moves).
  let zoomSwitching = false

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
      await show(made.diagram.model, made.diagram, made.saved, { history: 'replace' })
      tellOfLost()
      return
    }
    await show(surviving.model, surviving, { ...saved, trail }, { history: 'replace' })
    tellOfLost()
  }
  // Every lasting change saves what is on screen first, so the diagram being left is kept whole.
  // Should that save not have reached the storage yet (it can only start once the app is up),
  // the diagram is written here, so one is never lost by switching away from it.
  const settled = (): Saved => {
    const { flush, id, name, viewport } = current()
    flush()
    if (id === '') return read()
    // An empty canvas means "not loaded", not "emptied", only where no diagram has been put on the
    // canvas at all yet (a first open among them): what is kept must not be written over with that
    // nothing. Once a diagram has been put there, an emptied one is an emptied one, and it is kept.
    const known = read().diagrams.find((diagram) => diagram.id === id)
    const drawn = useDiagram.getState().model
    if (useDiagram.getState().putOnScreen !== true && drawn.nodes.length === 0 && (known?.model.nodes.length ?? 0) > 0) return read()
    // Written here as well, not only by that save, so what is kept is what is on screen right now.
    // Where the diagram sits in its system is carried over from what is kept: only the drawing is written afresh.
    const kept = upsertDiagram(read(), storedDiagram(drawn, viewport, { id, name, systemId: known?.systemId, parent: known?.parent }))
    write(kept)
    return kept
  }

  // Puts a diagram on screen. One arrived at through a block is shown whole; one opened from the list is where its view was left.
  const show = async (model: Model, diagram: StoredDiagram, saved: Saved, arrival: Arrival = {}): Promise<boolean> => {
    // Load any packs listed by the diagram first, before writing or changing the screen, so a newer
    // navigation ask that arrives in the meantime can step in without leaving a stale write behind.
    const beforePrepare = read()
    await useDiagram.getState().prepare(model)
    if (arrival.stale?.()) return false
    // The pending write contains every diagram. A change to even a different diagram
    // during pack loading invalidates that snapshot. Retry from a fresh read.
    const afterPrepare = read()
    if (beforePrepare !== afterPrepare && JSON.stringify(beforePrepare) !== JSON.stringify(afterPrepare)) {
      useUi.getState().toast('info', 'The saved diagrams changed while opening. Please try again.')
      return false
    }
    // A stand-in names the block it stands for and takes its name and type, so every child agrees with
    // the original after a reload, a download and upload, or a share. An old `standIn: true` is
    // upgraded here too, once, when its diagram is opened.
    const around = (id: string) => saved.diagrams.find((own) => own.id === id)?.model
    const followed = followingAll(model, around)
    if (followed !== model) {
      model = followed
      diagram = { ...diagram, model: followed }
      saved = upsertDiagram({ ...saved, open: saved.open }, diagram)
    }
    const missingOriginals = model.nodes.filter((node) => isStandIn(node) && standInRef(node) !== undefined && originalOf(node, around) === undefined).map((node) => node.id)
    // One arrived at through a block keeps the diagrams above it, so the way back is still there after a reload.
    // Left out, the way is the tree's: the root first, then each diagram the open one hangs from.
    const trail = arrival.trail ?? stopsTo(diagram.id, saved.diagrams)
    // Going into a block's diagram zooms the view; coming back does the reverse (spec 19, N.2b).
    const beforeTrail = useDiagrams.getState().trail.length
    const afterTrail = trail.length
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
    // The save is written before anything on the page moves: a keeper that refuses it leaves the
    // visitor, the drawing, the recording and the history exactly as they were, and the landing can
    // be asked for again.
    if (!write(kept)) return false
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
    useDiagram.getState().openReady(model, keptSteps)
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
    useDiagrams.setState({
      id: diagram.id,
      name: diagram.name,
      viewport: arrival.viewport !== undefined ? arrival.viewport : arrival.whole ? null : viewToShow(diagram),
      listing: summariesOf(saved),
      trail,
      missingOriginals,
      file: linkedFileFor(saved, diagram.id, storage())?.ref ?? null,
    })
    // The browser's Back and Forward walk the diagrams the person has been in (spec 19, N.2b) — for the
    // moves the person made. A move the browser chose, a landing that stands in another's place, and the
    // camera of a talk write nothing.
    if (arrival.history !== 'none') remember({ id: diagram.id, trail, pick: arrival.pick ?? null, systemId: diagram.systemId }, arrival.history === 'replace')
    return true
  }

  // Goes back to a diagram above the open one: the one at `at`, keeping the diagrams above that.
  const goBack = async (saved: Saved, at: number, keepRecording = false, history?: HistoryPolicy, stale?: () => boolean): Promise<boolean> => {
    const trail = current().trail
    const stop = trail[at]
    if (!stop) return false
    const target = saved.diagrams.find((diagram) => diagram.id === stop.diagram)
    // It was removed from somewhere else. Its stop goes, and those above it with it, and the person is told why nothing opened.
    if (!target) {
      useDiagrams.setState({ trail: trail.slice(0, at), listing: summariesOf(saved) })
      write({ ...saved, trail: trail.slice(0, at) })
      useUi.getState().toast('info', `The diagram "${stop.name}" is no longer kept in this browser.`)
      return false
    }
    return await show(target.model, target, saved, {
      trail: trail.slice(0, at),
      pick: stop.block,
      ...(keepRecording ? { keepRecording: true } : {}),
      ...(history !== undefined ? { history } : {}),
      ...(stale !== undefined ? { stale } : {}),
    })
  }

  /** The same diagrams, with every stand-in and cross-diagram step brought up to date against the others in the set. */
  function followedDiagrams(diagrams: readonly StoredDiagram[]): StoredDiagram[] {
    return followedSetOf(diagrams)
  }

  // A file of one diagram: it is named after the file, without the file's ending.
  async function importOne(model: Model, source: string, fileId?: string): Promise<string | null> {
    if (!(await current().importModel(model, source.replace(/\.[^.]+$/, '')))) return null
    if (fileId) rememberFileIds(new Map([...fileIds, [fileId, current().id]]))
    return `Opened "${source}": ${count(model.nodes.length, 'block')}, ${count(model.edges.length, 'connection')}.`
  }

  // Imports one or more diagrams (a file bundle, share, or example), giving every diagram and every
  // carried system an independent local id and keeping the id maps only once the save is written.
  async function importBundle(
    entries: readonly { id: string; name: string; model: Model; systemId?: string; parent?: { diagramId: string; blockId: string } | null }[],
    options?: { replaceId?: string; systems?: readonly SystemRecord[] },
  ): Promise<{ main: StoredDiagram; made: StoredDiagram[] } | null> {
    if (entries.length === 0) return null
    const asSaved = entries.map((entry) => storedDiagram(entry.model, DEFAULT_VIEWPORT, { id: entry.id, name: entry.name, systemId: entry.systemId, parent: entry.parent }))
    const ids = new Map(entries.map((entry, index) => [entry.id, index === 0 && options?.replaceId ? options.replaceId : newDiagramId()] as const))
    // An exported nested subtree may carry a parent pointing outside the slice; clear any dangling parent so it stands as a root.
    const normalized = asSaved.map((diagram) => (diagram.parent !== null && !ids.has(diagram.parent.diagramId) ? { ...diagram, parent: null } : diagram))
    const carriedSystems = options?.systems ?? []
    const carries = carriedSystems.length > 0 || entries.some((entry) => entry.systemId !== undefined)
    const fresh = reidentified(normalized, ids)
    let arranged: { diagrams: StoredDiagram[]; systems: Record<string, SystemRecord> }
    const sysIds = new Map<string, string>()
    if (carries) {
      // Systems created via newSystem() have independent ids from their root diagram, so every
      // imported system gets a fresh id map of its own rather than reusing diagram ids.
      for (const system of carriedSystems) sysIds.set(system.id, newDiagramId())
      for (const diagram of normalized) {
        if (diagram.systemId !== '' && !sysIds.has(diagram.systemId)) sysIds.set(diagram.systemId, newDiagramId())
      }
      const diagrams = fresh.map((diagram) => ({ ...diagram, systemId: sysIds.get(diagram.systemId) ?? diagram.systemId }))
      const systems = Object.fromEntries(
        carriedSystems.map((system) => {
          const { lastOpenedDiagramId: oldLast, ...rest } = system
          const id = sysIds.get(system.id)!
          const mappedRoot = ids.get(system.rootDiagramId)
          const rootDiagramId = mappedRoot ?? diagrams.find((diagram) => diagram.systemId === id && diagram.parent === null)?.id ?? diagrams[0]?.id ?? system.rootDiagramId
          const lastOpenedDiagramId = oldLast !== undefined ? ids.get(oldLast) : undefined
          return [id, { ...rest, id, rootDiagramId, ...(lastOpenedDiagramId !== undefined ? { lastOpenedDiagramId } : {}) }]
        }),
      )
      arranged = { diagrams, systems }
    } else {
      arranged = intoSystems(fresh)
    }
    // Stand-ins in the set follow their originals once every diagram has its new id.
    const linked = followedDiagrams(arranged.diagrams)
    let saved = options?.replaceId ? removeDiagram(settled(), options.replaceId).saved : settled()
    saved = { ...saved, systems: { ...saved.systems, ...arranged.systems } }
    const made: StoredDiagram[] = []
    for (const [index, diagram] of linked.entries()) {
      const name = index === 0 && options?.replaceId ? diagram.name : uniqueDiagramName(saved, diagram.name)
      const named = { ...diagram, name }
      saved = upsertDiagram(saved, named)
      made.push(named)
    }
    // A link to here names the diagram by the id it has in the file that was opened, not the new
    // one this browser gave it (spec 19, N.2b). The maps are stamped onto `saved` before `show`
    // writes it, and kept in memory only once the write succeeds.
    const byFile = new Map<string, string>()
    for (const [fileId, newId] of ids) byFile.set(fileId, newId)
    for (const [index, diagram] of made.entries()) {
      const entry = linked[index]
      if (entry) byFile.set(entry.id, diagram.id)
    }
    const nextFileIds = new Map([...fileIds, ...byFile])
    const nextSystemIds = carries ? new Map([...systemIds, ...sysIds]) : systemIds
    saved = savedWithIds(saved, nextFileIds, nextSystemIds)
    const [main] = made
    if (!main) return null
    if (!(await show(main.model, main, saved, { history: 'replace' }))) return null
    fileIds = nextFileIds
    systemIds = nextSystemIds
    return { main, made }
  }

  // A file that holds several diagrams has blocks in one opening another. Every diagram is given a
  // new id, and every link is made to point at the diagram as it is now, so nothing collides with
  // what is kept here and the links still hold. The diagrams keep the names they were saved with.
  // A share is put on the service in this shape, so it is opened the same way, from wherever it came.
  async function importMany(result: Extract<ImportResult, { ok: true }>, filename: string, from = ''): Promise<string | null> {
    const mainSystemId = result.systemId ?? result.systems?.find((system) => system.rootDiagramId === result.id)?.id ?? result.systems?.[0]?.id
    const entries = [{ id: result.id, name: result.name, model: result.model, systemId: mainSystemId, parent: null }, ...result.others]
    const imported = await importBundle(entries, result.systems ? { systems: result.systems } : undefined)
    if (imported === null) return null
    const { made } = imported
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
    // A file that carries a system goes the bundle's way, so the system it named is remembered here
    // under the name a link to it will use, however few diagrams it holds.
    const opened = result.others.length === 0 && !result.systems?.length ? await importOne(result.model, source, result.id) : await importMany(result, source)
    if (opened === null) return null
    tellOpened(source, opened, result)
    return current().id
  }

  const ctx: DiagramsContext = { current, read, storage, settled, write, show, goBack, followedDiagrams, importText, importMany, tellOpened }

  return {
    id: '',
    name: UNTITLED_DIAGRAM,
    viewport: null,
    listing: [],
    trail: [],
    missingOriginals: [],
    flush: () => undefined,
    applySaved: (saved) => {
      const ok = write(saved)
      // The list follows what is kept: a save the browser refused changes nothing on the page.
      if (!ok) return false
      const openId = useDiagrams.getState().id
      const open = saved.diagrams.find((diagram) => diagram.id === openId)
      // What is kept says of the diagram on screen what the page says too — its name as well as its
      // drawing. A step back that restores a name is not to be written over again by the next
      // settling, which reads the name from the page (the change, phase 5B).
      useDiagrams.setState({
        listing: summariesOf(saved),
        ...(open !== undefined && open.name !== useDiagrams.getState().name ? { name: open.name } : {}),
      })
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
      remember({ id: start.id, trail: start.trail ?? [], pick: null, systemId: read().diagrams.find((diagram) => diagram.id === start.id)?.systemId }, true)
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
      const next = renameDiagram(saved, target, wanted)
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

    ...navActions(ctx),

    openSystem: async (systemId, options) => {
      const system = systemsKept().systems[systemId]
      if (system === undefined) return
      // The system remembers where its visitor was: the diagram last on show there, while it is still kept in this system.
      const kept = diagramsKept()
      const last = system.lastOpenedDiagramId === undefined ? undefined : kept.find((diagram) => diagram.id === system.lastOpenedDiagramId && diagram.systemId === systemId)
      // Where that one has moved away or gone, the top of the system takes its place.
      const target = last ?? kept.find((diagram) => diagram.id === system.rootDiagramId && diagram.systemId === systemId)
      if (target === undefined) return
      await current().open(target.id, options)
    },

    deleteSystem: async (systemId) => {
      const ui = useUi.getState()
      if (ui.viewOnly || ui.presenting !== null) return
      const saved = settled()
      const openId = current().id
      const going = withoutSystem(saved, systemId)
      if (going === null) return
      let next = going.saved
      let lost = 0
      for (const gone of going.removed) {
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
      // Kept: only now do the side effects follow — the recording that lived in the system ends, and
      // what this browser knew of the diagrams' links and files goes with them. A refused save left
      // every one of them exactly as it was.
      const recorder = useUi.getState()
      if (
        recorder.recording &&
        recorder.recordingContext &&
        going.removed.some((gone) => recorder.recordingContext!.homeId === gone.id || recorder.recordingContext!.stack.some((visit) => visit.diagramId === gone.id))
      ) {
        recorder.setRecording(false)
        recorder.setStep(null)
      }
      for (const gone of going.removed) {
        forgetShare(gone.id, storage())
        forgetFile(gone.id, storage())
        forgetFileWrite(gone.id, storage())
      }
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
      // A landing a deletion chose stands in the place of the entry that named what went.
      await show(spot.model, spot, { ...finalSaved, trail }, { history: 'replace' })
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

    create: async (name) => {
      // Nothing changes in what is only looked at, and nothing in a talk.
      const ui = useUi.getState()
      if (ui.viewOnly || ui.presenting !== null) return
      const made = newSystem(settled(), emptyModel().packs, name)
      // Kept first: a browser that cannot keep anything is told so, and the visitor stays where they were.
      if (!write(made.saved)) return
      await show(made.diagram.model, made.diagram, made.saved, { history: 'push' })
    },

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
          // A child never seen is fitted anew; one seen before comes back at the view it was left at.
          await show(existing.model, existing, saved, { trail: [...from.trail, { diagram: from.id, name: from.name, block: blockId }], whole: viewToShow(existing) === null })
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
        await show(started, made, savedWithChild, { trail, whole: true })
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
      await show(moved.detail, made, upsertDiagram(saved, made), { trail: [...from.trail, { diagram: from.id, name: from.name, block: group }], whole: true })
    },

    duplicate: async (id = current().id) => {
      const { saved, copy } = duplicateDiagram(settled(), id)
      await show(copy.model, copy, saved)
    },

    duplicateSystem: async (at = current().id) => {
      // Nothing changes in what is only looked at, and nothing in a talk.
      const ui = useUi.getState()
      if (ui.viewOnly || ui.presenting !== null) return
      // Only a system's top is copied, and with it everything beneath: a child alone is never duplicated (the change,
      // edge cases). Read on what is kept, before anything is written.
      const top = diagramsKept().find((diagram) => diagram.id === at)
      if (top?.parent !== null) return
      const saved = settled()
      const made = systemCopy(saved, top.systemId)
      if (made === null) return
      const copyRoot = made.diagrams.find((diagram) => diagram.parent === null)!
      // Kept first: a browser that cannot keep anything is told so, and nothing is made.
      if (!write({ ...made.saved, open: copyRoot.id })) return
      pushStep({
        label: `duplicate system: "${made.system.name}"`,
        diagrams: made.diagrams.map((diagram) => ({ id: diagram.id, before: null, after: diagram })),
        systemsBefore: saved.systems,
        systemsAfter: made.saved.systems,
        openBefore: { id: current().id, trail: current().trail, viewport: current().viewport },
        openAfter: { id: copyRoot.id, trail: [], viewport: null },
      })
      await show(copyRoot.model, copyRoot, made.saved, { history: 'replace' })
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
      if (lost > 0) useUi.getState().toast('info', `${count(lost, 'block')} that opened what went no longer do.`)
    },

    updateStoredModel: (id, model) => {
      const saved = read()
      const existing = saved.diagrams.find((diagram) => diagram.id === id)
      if (!existing) return
      const next = upsertDiagram(saved, storedDiagram(model, existing.viewport, { id: existing.id, name: existing.name, systemId: existing.systemId, parent: existing.parent }))
      write(next)
      useDiagrams.setState({ listing: summariesOf(next) })
    },

    ...shareActions(ctx),

    importModel: async (model, name) => {
      // A model that comes in alone becomes a system of its own, so nothing is ever kept outside one (the change,
      // systems). It keeps the name it came with, the way a bundle's diagrams do; the system takes that name too.
      const made = newSystem(settled(), model.packs, name)
      const diagram = { ...made.diagram, model, ...(name.trim() === '' ? {} : { name }) }
      return await show(model, diagram, upsertDiagram(made.saved, diagram), { history: 'replace' })
    },

    openBundle: async (entries, options) => (await importBundle(entries, options)) !== null,

    ...fileActions(ctx),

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

    // The same packing as an anonymous link: one or more diagrams in a bundle with their ids, so deep links always find the main diagram.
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
