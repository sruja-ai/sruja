import { plural } from '../model/summary.ts'
import { useMemo } from 'react'
import { create } from 'zustand'
import type { Viewport } from '@xyflow/react'
import { downloadDiagram, tellLeftOut } from '../io/importExport.ts'
import type { ImportResult } from '../io/importExport.ts'

import { warmDrive } from '../io/files/driveProvider.ts'
import { fileOf, forgetFile } from '../io/files/links.ts'
import { forgetFileWrite } from './fileWrites.ts'
import { providerOf } from '../io/files/providers.ts'
import type { FileRef, ProviderId, SaveAsOptions } from '../io/files/types.ts'
import { MAX_RESOURCE_FILE_BYTES } from '../io/fileSize.ts'
import type { SharedLink } from '../io/share.ts'
import type { Refusal } from '../io/share.ts'
import { forgetShare } from '../io/shareRecords.ts'
import {
  withoutSystem,
  systemCopy,
  duplicateDiagram,
  linkedDiagrams,
  renameDiagram,
  newSystem,
  storedDiagram,
  summariesOf,
  unlinked,
  UNTITLED_SYSTEM,
  upsertDiagram,
  viewToShow,
  rebasedBundle,
  systemsCovering,
} from '../io/diagrams.ts'
import { childOfBlock, descendantIds, stopsTo, treeProblems, uniqueNameInSystem } from '../io/systems.ts'
import { nameForUntitledSystem } from '../io/untouchedSystem.ts'
import { DEFAULT_VIEWPORT, NOT_KEPT, TREE_NOT_KEPT, UNTITLED_DIAGRAM, loadSaved, pageStorage, saveSaved } from '../io/storage.ts'
import type { DiagramSummary, Saved, StorageLike, StoredDiagram, SystemRecord } from '../io/storage.ts'
import type { Stop } from '../io/storage.ts'
import { existingSelection, journeyOf, restoreJourney, restoredTab, screenOf, remember } from './navHistory.ts'
import type { OverviewTab } from '../io/navLink.ts'
import type { HistoryPolicy } from './navHistory.ts'
import type { Tab } from './uiTabs.ts'
import { playMove } from './navMove.ts'
import { isStandIn, originalOf, standInRef, followingAll } from '../model/standIn.ts'
import { retainDiagramMarks } from '../model/flows.ts'
import { emptyModel } from '../model/defaults.ts'
import { withNormalizedEvidenceKeys } from '../model/evidence.ts'
import { withReadableBlockShapes } from '../model/blockShapes.ts'
import { withReadableResourceMatches } from '../model/resourceMatches.ts'
import { withReadablePolicies } from '../model/appliedPolicies.ts'
import { tellPoliciesLeftOut } from './policyWarnings.ts'
import type { Model } from '../model/types.ts'
import { sameDiagram } from './history.ts'
import { registerDraftChildren } from './draftStructure.ts'
import { useDiagram, watchHistory } from './store.ts'
import { keptUndo } from './undoKeeper.ts'
import { contentWentBack, contentWentForward, restoreContentSeqs, noteContentChange } from './editClock.ts'
import { pushStep } from './structural.ts'
import { isStale, keptEquals, markStale, noteLoaded, takenOverBy } from './staleTab.ts'
import { navActions } from './diagramNav.ts'
import { shareActions } from './diagramShare.ts'
import { fileActions } from './diagramFiles.ts'
import { editingLocked, viewOnlyChrome } from './editingLock.ts'
import { useUi } from './ui.ts'
import { withInputWatched } from './watchForInput.ts'
import { stepActions } from './diagramSteps.ts'
import { adoptFileIds, importPlumbing } from './diagramImport.ts'

// The id-map helpers live in diagramImport.ts beside the import plumbing; the store module stays their import point.
export { adoptFileIds, fileIdOf, localIdOf, localSystemOf } from './diagramImport.ts'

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
  importText(text: string, source: string, isHeard: () => boolean): Promise<string | null>
  importMany(result: ImportOk, filename: string, from?: string, stale?: () => boolean, keepsSheet?: boolean, onKept?: (id: string) => void): Promise<string | null>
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
  /** The side panel tab a history entry was left on; a recorded selection restores it exactly. */
  tab?: Tab
  /** What a history entry had selected, including nothing; when recorded it wins over `pick`. */
  selected?: { nodes: string[]; edges: string[] }
  /** Whether the side panel was open in a history entry; when recorded it is restored with the tab. */
  panelOpen?: boolean
  /** The journey a history entry was left previewing; null clears any preview there is. */
  journey?: string | null
  /** Its step; null highlights none, absent shows the journey's first step. */
  journeyStep?: string | null
  /** True when moving between levels while recording a scenario, keeping recording and the Flows tab open. */
  keepRecording?: boolean
  /** A step into a child that belongs in the home diagram only if this landing succeeds. */
  recordedStep?: { homeId: string; before: Model; after: Model }
  /**
   * What the browser's history is to do about this landing: write a new entry (a person's own move),
   * stand in the place of the current one (a landing that took the place of one that went — an
   * import, a deletion, a restore the undo made), or leave the history alone (a move the browser
   * chose, and the camera of a talk or a recording). The person's own move is the default.
   */
  history?: HistoryPolicy
  overview?: OverviewTab
  /** The view to land with, exact. Left out: the view the diagram was left at, or the whole of it. */
  viewport?: Viewport | null
  /** True when a newer navigation ask has already superseded this landing before it commits. */
  stale?: () => boolean
  /** True when an open Share or Publish sheet asked for this diagram, and stays open over it. */
  keepsSheet?: boolean
  /** Called once the save is written, before the diagram becomes the open one, for what has to be recorded by then. */
  onKept?: () => void
}

/** What a history landing restores besides the diagram: the tab, selection and journey it was left with, and the overview tab when that is on show. */
export type HistoryLanding = {
  history?: HistoryPolicy
  viewport?: Viewport | null
  tab?: Tab
  selected?: { nodes: string[]; edges: string[] }
  panelOpen?: boolean
  journey?: string | null
  journeyStep?: string | null
  overview?: OverviewTab
}

/** A new name the browser had no room for, still typed in an open name box. `keptName` is the name stored when it was refused. */
export type RefusedRename = { id: string; name: string; keptName: string | undefined }

export type DiagramsState = Start & {
  /** The diagrams above the open one, the outermost first. */
  trail: Stop[]
  /** Blocks that stand for one that is no longer drawn where they say it is. */
  missingOriginals: string[]
  /** The message that a change was not kept stays on show while this is set. */
  refusedRename: RefusedRename | null
  /** Saves what is on screen now. The saving hook puts the real one in place. */
  flush: () => void
  /** Writes a whole save as a structural step left it, and puts the open diagram's model on screen when the step changed it. Says whether the keeper took it. */
  applySaved: (saved: Saved) => boolean
  adopt: (start: Start) => void
  setViewport: (viewport: Viewport) => void
  /**
   * Names a diagram — the open one by default, or another by id. An empty name goes back to "Untitled diagram".
   * Returns false when the name was dropped because it could not be stored. The open diagram's name is never
   * dropped: it stays on the page and goes out with the next save.
   */
  rename: (name: string, id?: string) => boolean
  /** Names a system. An empty name goes back to "Untitled system"; the name stands alone among the systems. */
  renameSystem: (systemId: string, name: string) => void
  /** Opens a system where its visitor was: the diagram last on show there, or its top when that one is no longer kept in it. */
  openSystem: (systemId: string, options?: { history?: HistoryPolicy }) => Promise<void>
  /** Takes a system, its diagrams and everything drawn in them away, as one step that can be taken back whole. Another system opens; when none survives, an Untitled one is made. */
  deleteSystem: (systemId: string) => Promise<void>
  /** Opens the diagram this one is the inside of, with the block it hangs from picked. Nothing for a diagram at the top. */
  showBlockInParent: (diagramId: string) => Promise<void>
  open: (id: string, options?: { pick?: string | null; history?: HistoryPolicy; trail?: Stop[]; tab?: Tab; selected?: { nodes: string[]; edges: string[] }; panelOpen?: boolean; journey?: string | null; journeyStep?: string | null }) => Promise<void>
  /** Opens the diagram a block opens, and remembers the way back. Says whether it did: the diagram may not be kept here. */
  openFrom: (blockId: string, options?: Pick<Arrival, 'keepRecording' | 'history' | 'recordedStep'> & { view?: string }) => Promise<boolean>
  /** Goes back to a diagram above: the nearest one, or one named. The block that opened the next diagram is picked. */
  back: (diagram?: string, options?: { keepRecording?: boolean; history?: HistoryPolicy }) => Promise<void>
  /** Goes up one level, to the diagram the tree names as this one's parent, with the block it hangs from picked. */
  up: () => Promise<void>
  /** Shows a diagram as the browser's Back or Forward chose it, or as a structural step puts its visitor back. Nothing is written to the history unless the caller says to stand in its place. */
  historyTo: (id: string, trail: Stop[], pick?: string | null, options?: HistoryLanding) => Promise<void>
  /** Asks the browser to go back or forward one diagram. */
  historyStep: (forward: boolean) => void
  /** Reads a popstate from the browser's Back or Forward. */
  historyPop: (state: unknown) => Promise<void>
  /** Starts a new, empty diagram with core alone, or, when asked, with the packs of the one open. It opens ready to be drawn in, even while the open one is only looked at. */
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
  updateStoredModel: (id: string, model: Model) => boolean
  /** Opens a diagram as a new one among the saved ones. Nothing is saved or shown where `stale` returns true just before the save. */
  importModel: (model: Model, name: string, stale?: () => boolean) => Promise<boolean>
  /** Opens a multi-diagram bundle (such as a multi-level example), optionally replacing an empty untitled diagram in place. A bundle written with systems carries them and each diagram's place. */
  openBundle: (
    entries: readonly { id: string; name: string; model: Model; systemId?: string; parent?: { diagramId: string; blockId: string } | null }[],
    options?: { replaceId?: string; systems?: readonly SystemRecord[]; stale?: () => boolean },
  ) => Promise<boolean>
  /** Reads a .json file as a diagram, or as several when blocks in one open another. Says whether they could be opened. */
  importFile: (file: File) => Promise<boolean>
  /** Offers the open diagram as a file to download, with every diagram its blocks open. */
  saveAs: () => boolean
  /** Shows the provider's chooser and opens what was chosen as new diagrams, as a file is opened. Says whether one was opened. */
  openRemote: (provider: ProviderId) => Promise<boolean>
  /** Writes the open diagram, with every diagram its blocks open, to a new file there, and links it. */
  saveRemoteAs: (provider: ProviderId, options?: SaveAsOptions & { filename?: string }) => Promise<boolean>
  /** Ctrl+S: to the linked file when there is one, and otherwise a download as before. `force` writes over a file changed elsewhere. */
  save: (force?: boolean) => Promise<boolean>
  /**
   * Puts the open diagram on the share service, sealed in this browser: as a new share, or in place of the one this
   * diagram already has, so that its link stays the same. `proof` is what the service asked for, where it asks.
   * `page` is the address of this page, which the link is built on. Evidence is left out unless `includeEvidence` is true.
   */
  share: (proof: string | null, page: string, includeEvidence?: boolean) => Promise<ShareOutcome>
  /** Takes away the share the open diagram was given, on the word kept for it. */
  stopSharing: () => Promise<StopOutcome>
  /** What would be shared now: a mark of it, which changes with the diagram, and how large it is in bytes. Evidence is left out unless asked for. */
  toShare: (includeEvidence?: boolean) => { of: string; size: number }
  /** Offers the copy a link would carry as a file, with evidence only when asked for. */
  downloadShared: (includeEvidence?: boolean, fileLinks?: ReadonlySet<string>) => void
  /** Whether the copy that would be sent records where any value came from, in this diagram or one it carries. */
  shareHasEvidence: () => boolean
  /** Distinct outside addresses left out of the shared copy. */
  omittedExternalUrls: () => string[]
  /** Whether a block in those diagrams stands for another team's published system. */
  shareHasLinkedSystems: () => boolean
  /** Whether a diagram in the copy that would be sent names an owner, for itself or for a block. */
  shareNamesOwners: () => boolean
  /** Whether a diagram in the copy that would be sent names who is responsible for an aspect. */
  shareNamesResponsible: () => boolean
  /** Whether a diagram a copy is made from has evidence or decisions about policy checks, which name people. They go only when evidence is asked for. */
  shareNamesInPolicyRecords: () => boolean
  /** Opens what a shared link holds, as new diagrams, and then calls `clear` with the ids the diagrams have in the link, so it can be taken out of the page's address. */
  openShared: (link: SharedLink | { id: string; key: null; version?: number; linkMadeAt?: string }, clear: (diagramIds: readonly string[]) => void) => Promise<void>
  /**
   * Opens one version of a team link, the way a shared link opens: as new diagrams beside what is here, nothing of
   * what is here written over, the main one named for the version. The copy remembers the link and the version it
   * holds. Says whether it did. Once `isWanted` returns false nothing is opened. `keepsSheet`
   * leaves an open Share or Publish sheet open over the version, which is the default where `isWanted` is given.
   */
  openTeamVersion: (share: string, n: number, text: string, isWanted?: () => boolean, keepsSheet?: boolean, linkMadeAt?: string) => Promise<boolean>
  /** The open diagram and what it opens, as JSON — the same thing an anonymous link seals. Evidence is left out unless asked for. */
  toTeamJson: (includeEvidence?: boolean) => string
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

export const read = (): Saved => loadSaved(storage()).saved ?? NOTHING_SAVED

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
      delete systems[child.systemId]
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

/** Updates the history entry for the diagram on screen with its exact screen and journey before leaving it. */
export function rememberCurrentVisit(): void {
  const here = useDiagrams.getState()
  if (here.id === '') return
  const ui = useUi.getState()
  const model = useDiagram.getState().model
  const pick = ui.selected.nodes.length === 1 ? ui.selected.nodes[0] : null
  remember(
    {
      id: here.id,
      trail: here.trail,
      pick,
      systemId: read().diagrams.find((diagram) => diagram.id === here.id)?.systemId,
      ...(ui.overview ? { overview: ui.overviewTab } : {}),
      ...journeyOf(ui, model),
      ...screenOf(ui),
    },
    true,
  )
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
  const bundle = rebasedBundle(followedSetOf(linked), systemsCovering(linked, Object.values(live.systems)), live.diagrams)
  return bundle.diagrams
}

/** The last diagrams of this system that were on show, newest first. */
export function recentDiagrams(): string[] {
  return recentOf(read())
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
export function guardTree(saved: Saved, storedName?: string): Saved | null {
  const problems = treeProblems(saved)
  if (problems.length === 0) return saved
  console.error('A change would have left the diagrams in a state that cannot be kept, so it was refused.', problems.map((problem) => problem.detail).join(' '))
  if (storedName !== undefined) {
    useUi.getState().toast('error', TREE_NOT_KEPT, { detail: `The change to “${storedName}” was not applied.` })
    return null
  }
  useUi.getState().toast('error', TREE_NOT_KEPT, {
    detail: 'Use Undo to return to the last saved state, or download a copy first.',
    action: { label: 'Download it', run: () => downloadDiagram(useDiagram.getState().model, useDiagrams.getState().name) },
    stays: true,
  })
  return null
}

/** The kept views read again. A save from another tab does not change the list on the page, so the cache is let go by hand. */
export function refreshKeptViews(): void {
  storageEpoch++
}

export function write(saved: Saved, storedName?: string): boolean {
  // A tab that has fallen behind writes nothing, so what another tab kept stands; its card is already on show.
  if (isStale()) return false
  // A tree that does not stand is never kept; the change that made it is refused with a word in the console.
  const guarded = guardTree(saved, storedName)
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
    // A change made to another diagram is not in the open drawing a download would capture.
    if (storedName !== undefined) {
      useUi.getState().toast('error', `Could not save the change to “${storedName}”.`, { detail: 'Check browser storage and try again.' })
      return false
    }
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

  // The diagrams that stayed but lost a mark in the sweep: their whole before and after stand in the
  // step, so taking it back brings their marks back too.
  const sweptChanges = (before: Saved, after: Saved, already: ReadonlySet<string>): { id: string; before: StoredDiagram; after: StoredDiagram }[] =>
    after.diagrams.flatMap((diagram) => {
      if (already.has(diagram.id)) return []
      const was = before.diagrams.find((own) => own.id === diagram.id)
      return was !== undefined && was.model !== diagram.model ? [{ id: diagram.id, before: was, after: diagram }] : []
    })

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
    // A diagram kept in this browser is put on screen without being read through the schema again,
    // so its saved question keys are brought to their stable form here, at the boundary every
    // stored diagram goes through on its way to the canvas.
    const policyWarnings: string[] = []
    const leftOutWarnings: string[] = []
    model = withReadableBlockShapes(withReadableResourceMatches(withReadablePolicies(withNormalizedEvidenceKeys(model), policyWarnings), leftOutWarnings), leftOutWarnings)
    // Load any packs listed by the diagram first, before writing or changing the screen, so a newer
    // navigation ask that arrives in the meantime can step in without leaving a stale write behind.
    const beforePrepare = read()
    const screenBefore = { id: current().id, name: current().name, model: useDiagram.getState().model }
    await useDiagram.getState().prepare(model)
    if (arrival.stale?.()) return false
    // The pending write contains every diagram. A change to even a different diagram
    // during pack loading invalidates that snapshot. Retry from a fresh read.
    const afterPrepare = read()
    if (beforePrepare !== afterPrepare && JSON.stringify(beforePrepare) !== JSON.stringify(afterPrepare)) {
      useUi.getState().toast('info', 'The saved diagrams changed while opening. Please try again.')
      return false
    }
    // An edit made during the wait may not have been saved yet, so it is in neither read above. The
    // pending write was built before it and would drop it, or remove its diagram altogether.
    if (screenBefore.id !== current().id || screenBefore.name !== current().name || !sameDiagram(screenBefore.model, useDiagram.getState().model)) {
      useUi.getState().toast('info', 'The diagram on screen changed while another was opening. Please try again.')
      return false
    }
    // Save the step and the landing together, so retrying a failed visit records it only once.
    const step = arrival.recordedStep
    const home = step && saved.diagrams.find((d) => d.id === step.homeId)
    if (step) {
      if (!home || !sameDiagram(home.model, step.before)) {
        useUi.getState().toast('info', 'The saved diagrams changed while opening. Please try again.')
        return false
      }
      saved = upsertDiagram(saved, { ...home, model: step.after, savedAt: Date.now() })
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
    if (!write(kept, home?.name)) return false
    arrival.onKept?.()
    // A person's own move leaves a new entry for the destination; the entry being left keeps the
    // screen and journey the person actually had when they moved on, so Back returns to them.
    if ((arrival.history === undefined || arrival.history === 'push') && useDiagrams.getState().id !== diagram.id) rememberCurrentVisit()
    if (useDiagrams.getState().id !== diagram.id) playMove(afterTrail > beforeTrail ? 'down' : 'up')
    // Share and Publish are about the diagram being left. Kept open, they would stop or update its link with this one.
    if (useDiagrams.getState().id !== diagram.id && !arrival.keepsSheet) useUi.setState({ sharing: false, publishing: false })
    useUi.getState().markSeen(diagram.id)
    // Another diagram goes on screen: what was said about the one leaving goes with it, and so are the review lists left open
    // in it, since its blocks are not this one's. What is said from here on is about the new one. The words of answers being
    // written and the word of where the review left from are the leaving diagram's too, and go with it.
    useUi.getState().clearToasts()
    tellPoliciesLeftOut(policyWarnings)
    tellLeftOut(diagram.name, leftOutWarnings)
    useUi.getState().setReviewOpen([])
    useUi.getState().clearReviewDrafts()
    useUi.getState().setReviewReturn(null)
    // So are the step chosen in the Flows tab and a recording on. Both name steps by their id, and a copy of the drawing has the
    // same ids: it would open with blocks lit that nobody chose there, and clicks would go into its scenario.
    if (!arrival.keepRecording) {
      useUi.getState().setStep(null)
      useUi.getState().setRecording(false)
    }
    useUi.getState().setFocusRequest(null)
    useUi.getState().setComparisonShown(null)
    const keptSteps = keptUndo(diagram.id, diagram.model, model)
    useDiagram.getState().openReady(model, keptSteps)
    // The steps the tab kept come back as the newest things in the order, so "take that back"
    // answers to them before anything older — and never before a step of the tree that happened
    // after they were made.
    restoreContentSeqs(diagram.id, keptSteps.past.length)
    const ui = useUi.getState()
    // A tour belongs to one system. Never offer the previous system's scenario here.
    if (ui.tour && !ui.tour.steps.some((step) => step.id === diagram.id)) useUi.setState({ tour: null })
    // Going back to the block that opened another diagram lands on it, chosen, so its properties open as they do for any block chosen.
    if (arrival.keepRecording) {
      ui.select({}, { keepTab: true })
    } else if (arrival.selected) {
      const selected = existingSelection(arrival.selected, model)
      ui.select(selected)
      ui.setTab(restoredTab(selected, arrival.tab, Boolean(model.challenge)))
    } else if (arrival.pick && model.nodes.some((node) => node.id === arrival.pick)) {
      ui.select({ nodes: [arrival.pick] })
      if (arrival.tab) ui.setTab(arrival.tab)
    } else {
      ui.select({})
      if (arrival.tab) ui.setTab(arrival.tab)
      else ui.setDefaultTab(Boolean(model.challenge))
    }
    if (arrival.panelOpen !== undefined) useUi.setState({ panelOpen: arrival.panelOpen })
    // A history landing puts back the journey preview its entry kept — or clears the one the
    // diagram being left had picked, so no step is highlighted here that this visit never chose.
    // It stands behind the overview too: resuming from there reopens the step as it was left.
    if (arrival.journey !== undefined) {
      const restored = restoreJourney(ui, model, arrival.journey, arrival.journeyStep)
      // An older entry kept the journey but not the tab; the journey was read in the Flows tab.
      if (restored && arrival.tab === undefined) ui.setTab('flows')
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
    if (arrival.history !== 'none') {
      ui.setOverview(Boolean(arrival.overview), arrival.overview)
      const settled = useUi.getState()
      const recorded = settled.selected.nodes.length === 1 ? settled.selected.nodes[0] : null
      remember(
        {
          id: diagram.id,
          trail,
          pick: recorded,
          systemId: diagram.systemId,
          overview: arrival.overview,
          ...(typeof arrival.journey === 'string' ? { journey: arrival.journey, journeyStep: settled.stepId } : {}),
          ...screenOf(settled),
        },
        arrival.history === 'replace',
      )
    }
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

  const { importText, importMany, tellOpened, importBundle } = importPlumbing({ current, settled, show, followedDiagrams })
  const { takeAway, ...steps } = stepActions({ current, settled, read, write, show, goBack, storage, sweptChanges })

  const ctx: DiagramsContext = { current, read, storage, settled, write, show, goBack, followedDiagrams, importText, importMany, tellOpened }

  return {
    id: '',
    name: UNTITLED_DIAGRAM,
    viewport: null,
    listing: [],
    trail: [],
    missingOriginals: [],
    refusedRename: null,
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
        const policyWarnings: string[] = []
        const leftOutWarnings: string[] = []
        const model = withReadablePolicies(withNormalizedEvidenceKeys(open.model), policyWarnings)
        useDiagram.getState().assume(withReadableBlockShapes(withReadableResourceMatches(model, leftOutWarnings), leftOutWarnings))
        tellPoliciesLeftOut(policyWarnings)
        tellLeftOut(open.name, leftOutWarnings)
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
      const startUi = useUi.getState()
      remember(
        {
          id: start.id,
          trail: start.trail ?? [],
          pick: startUi.selected.nodes.length === 1 ? startUi.selected.nodes[0] : null,
          systemId: read().diagrams.find((diagram) => diagram.id === start.id)?.systemId,
          ...journeyOf(startUi, useDiagram.getState().model),
          ...screenOf(startUi),
        },
        true,
      )
      // Preload Google's scripts once at start-up when the open diagram is on Drive so Ctrl+S can sign in cleanly.
      if (file?.provider === 'drive' && providerOf('drive')?.available()) warmDrive()
    },
    setViewport: (viewport) => useDiagrams.setState({ viewport }),

    rename: (name, id) => {
      const target = id ?? current().id
      const refused = current().refusedRename
      // Cleared before the save in `settled`, so that save takes the message away when there is room again.
      useDiagrams.setState({ refusedRename: null })
      const saved = settled()
      const own = saved.diagrams.find((diagram) => diagram.id === target)
      // Another tab renamed the diagram after this name was refused, so the newer name stands.
      if (refused?.id === target && refused.name === name && refused.keptName !== own?.name) {
        useDiagrams.setState({ listing: summariesOf(saved) })
        return true
      }
      // Two diagrams of one system do not share a name, whatever the case; the one asked for yields with " (2)".
      const wanted =
        own === undefined
          ? name
          : uniqueNameInSystem(name.trim() || UNTITLED_DIAGRAM, saved.diagrams.filter((diagram) => diagram.systemId === own.systemId && diagram.id !== target).map((diagram) => diagram.name))
      const next = renameDiagram(saved, target, wanted)
      if (!write(next) && target !== current().id) {
        useDiagrams.setState({ listing: summariesOf(saved), refusedRename: { id: target, name, keptName: own?.name } })
        return false
      }
      useDiagrams.setState({ name: next.diagrams.find((diagram) => diagram.id === current().id)?.name ?? UNTITLED_DIAGRAM, listing: summariesOf(next) })
      // Someone who names the main diagram has named the system, unless they gave it a name of its own.
      const systemName = nameForUntitledSystem(next, target, name)
      if (systemName !== undefined) current().renameSystem(systemName.systemId, systemName.name)
      return true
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
      if (editingLocked(ui) || ui.presenting !== null) return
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
      if (lost > 0) useUi.getState().toast('info', `${plural(lost, 'block')} that opened what went no longer do.`)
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

    create: async (name, samePacks = false) => {
      // Nothing is made in a talk. While a diagram is only looked at, as on a phone, one can be: the new one stands beside it.
      if (useUi.getState().presenting !== null) return
      const made = newSystem(settled(), samePacks ? useDiagram.getState().model.packs : emptyModel().packs, name)
      // Kept first: a browser that cannot keep anything is told so, and the visitor stays where they were.
      if (!write(made.saved)) return
      if (!(await show(made.diagram.model, made.diagram, made.saved, { history: 'push' }))) return
      // An empty diagram is made to be drawn in. Only once it is on screen, so the one looked at is never open to a change.
      if (viewOnlyChrome(useUi.getState())) useUi.getState().toggleViewOnly()
    },

    ...steps,

    duplicate: async (id = current().id) => {
      const { saved, copy } = duplicateDiagram(settled(), id)
      await show(copy.model, copy, saved)
    },

    duplicateSystem: async (at = current().id) => {
      // Nothing is made in a talk. While a diagram is only looked at, one can be: the copy leaves it alone.
      if (useUi.getState().presenting !== null) return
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

    updateStoredModel: (id, model) => {
      const saved = read()
      const existing = saved.diagrams.find((diagram) => diagram.id === id)
      if (!existing) return false
      const next = upsertDiagram(saved, storedDiagram(model, existing.viewport, { id: existing.id, name: existing.name, systemId: existing.systemId, parent: existing.parent }))
      if (!write(next, existing.name)) return false
      useDiagrams.setState({ listing: summariesOf(next) })
      return true
    },

    ...shareActions(ctx),

    importModel: async (model, name, stale) => {
      // A model that comes in alone becomes a system of its own, so nothing is ever kept outside one (the change,
      // systems). It keeps the name it came with, the way a bundle's diagrams do; the system takes that name too.
      const made = newSystem(settled(), model.packs, name)
      const diagram = { ...made.diagram, model, ...(name.trim() === '' ? {} : { name }) }
      return await show(model, diagram, upsertDiagram(made.saved, diagram), { history: 'replace', stale })
    },

    openBundle: async (entries, options) => (await importBundle(entries, options)) !== null,

    ...fileActions(ctx),

    importFile: (file) => withInputWatched(async (isHeard) => {
      // Refused before its text is read, on the same bound the folder import uses.
      if (file.size > MAX_RESOURCE_FILE_BYTES) {
        useUi.getState().toast('error', `"${file.name}" is larger than 5 MiB.`, { detail: 'Open a smaller diagram.' })
        return false
      }
      let text: string
      try {
        text = await file.text()
      } catch {
        useUi.getState().toast('error', `"${file.name}" could not be read.`, { detail: 'The file could not be opened in this browser.' })
        return false
      }
      return (await importText(text, file.name, isHeard)) !== null
    }),

    // The same packing as an anonymous link: one or more diagrams in a bundle with their ids, so deep links always find the main diagram.
  }
}

export const useDiagrams = create<DiagramsState>(createDiagramsState)

registerDraftChildren(() => {
  const { id } = useDiagrams.getState()
  return keptSave().diagrams.filter(d => d.parent?.diagramId === id)
})

// The order of every change is kept against this store's diagram: the watcher is told when the
// diagram's own history moves, so "take that back" can answer to the newer of it and a step.
watchHistory({
  recorded: () => noteContentChange(useDiagrams.getState().id),
  takenBack: () => contentWentBack(useDiagrams.getState().id),
  doneAgain: () => contentWentForward(useDiagrams.getState().id),
})


