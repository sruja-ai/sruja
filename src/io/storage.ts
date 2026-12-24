import type { Viewport } from '@xyflow/react'
import { isRecord } from '../model/guards.ts'
import type { Model } from '../model/types.ts'
import type { Theme } from '../state/ui.ts'
import { migrateToSystems } from './migrate.ts'
import type { MigrationReport } from './migrate.ts'
import { treeProblems } from './systems.ts'

/**
 * Everything kept in this browser between visits, under one key: the diagrams, which one is open,
 * where each view was left, the way back to it, and a few preferences. The diagram alone is what
 * gets downloaded and uploaded.
 */
export const STORAGE_KEY = 'sruja'

/** Where an earlier release kept everything, under the name it was known by then. */
const EARLIER_KEY = 'architecture-review-companion'

/** Where text is kept if it cannot be read, so a damaged save is never simply erased. */
export const UNREADABLE_KEY = `${STORAGE_KEY}:unreadable`

/** Where the save that went before is kept, so an accidental wipe can be undone. */
export const PREVIOUS_KEY = `${STORAGE_KEY}:previous`

/** Where a migrated save is copied before anything is written, so a migration that goes wrong loses nothing. */
export const BACKUP_PREFIX = `${STORAGE_KEY}.backup.`

/** Says that the diagrams were gathered into systems and the report has not been shown yet, so it is shown once. */
export const MIGRATED_FLAG = 'sruja.migrated-report-pending'

/** How long the save a migration replaced is kept: a month, or until the report is dismissed (the change, migration). */
const BACKUP_KEEP = 30 * 24 * 60 * 60 * 1000

/** One software system: the container the map shows, holding one tree of diagrams. */
export type SystemId = string

/** A system as it is kept: its name, the diagram at its top, and where the visitor was last. */
export type SystemRecord = {
  id: SystemId
  name: string
  rootDiagramId: string
  createdAt: string
  updatedAt: string
  lastOpenedDiagramId?: string
}

/** The block of a parent diagram that a child diagram is the inside of. */
export type DiagramParent = { diagramId: string; blockId: string }

export type Prefs = {
  theme?: Theme
  paletteOpen?: boolean
  panelOpen?: boolean
  paletteCompact?: boolean
  recent?: string[]
  legendInExport?: boolean
  miniMapShown?: boolean
  /** The ids of the challenges that were cleared. */
  cleared?: string[]
  /** The name the last comment was written under, so it is typed once. */
  author?: string
  /** The last diagrams of this system that were on show, newest first (spec 19, N.2b). */
  recentDiagrams?: string[]
  /** Diagrams of a system that have been opened in this browser, so the map can mark those not yet seen. */
  seenDiagrams?: string[]
  /** Which rows each system's map holds folded away: a system id → the diagram ids folded beneath it. */
  mapFolded?: Record<string, string[]>
  /** Whether the tour has already been offered here, so it is not asked twice. */
  tourOffered?: boolean
  /** Ids a file gave its diagrams when it was last opened, mapped to the ids this browser gave them. */
  fileIds?: Record<string, string>
  /** Each imported local copy's id mapped back to the id it had in its source file, preserved across re-imports. */
  sourceIds?: Record<string, string>
  /** The systems a file named, mapped to the ids this browser gave them, so a link can find theirs here. */
  systemIds?: Record<string, string>
}

/** One diagram as it is kept between visits, with its name, its system, its place in the tree, and where its view was left. */
export type StoredDiagram = {
  id: string
  name: string
  model: Model
  viewport: Viewport
  savedAt: number
  /** The system the diagram belongs to. Every diagram is in exactly one. */
  systemId: SystemId
  /** The block this diagram is the inside of, or null on the system's root diagram. */
  parent: DiagramParent | null
}

/** What a list of diagrams needs to know about each one. */
export type DiagramSummary = Pick<StoredDiagram, 'id' | 'name' | 'savedAt'>

/** A diagram above the open one on the way back: the one that was left, and the block in it that opened the next. */
export type Stop = {
  diagram: string
  name: string
  block: string | null
  /** Opened as a named view: `block` is the block that named it, not the tree's parent (roadmap #199). */
  view?: boolean
}

/** A save as it is kept now: the systems, each diagram's place in its system's tree, and the rest. */
export type Saved = {
  version: 3
  open: string | null
  prefs: Prefs
  diagrams: StoredDiagram[]
  systems: Record<SystemId, SystemRecord>
  lastOpenedSystemId?: SystemId
  trail?: Stop[]
}

/** A save as it was kept before diagrams knew their system, handed to the migration. */
export type SavedV2 = { version: 2; open: string | null; prefs: Prefs; diagrams: StoredDiagram[]; trail?: Stop[] }

export const DEFAULT_VIEWPORT: Viewport = { x: 0, y: 0, zoom: 1 }

export const UNTITLED_DIAGRAM = 'Untitled diagram'

export type Unpacked = {
  saved?: Saved
  /** The text that could not be used, kept so nothing is written over it: what could not be read, or a tree that does not stand. */
  unreadable?: string
  /** Why the text was refused, where there is more to say than that it could not be read. */
  error?: string
}

/** Just the part of the browser's storage that is used, so it can be swapped for a stand-in. */
export type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> & {
  /** Every key the storage holds, where it can say so; backups are let go of through this. */
  keys?: () => string[]
}

/** What is said when the diagrams could not be gathered into systems, so they stay as they were. */
const NOT_MOVED = 'The diagrams could not be gathered into systems, so they are kept as they were. Nothing is lost.'

/**
 * Brings across what an earlier release kept, under the names this one uses. Each key is moved
 * once, and only where this release has nothing of its own, so nothing kept here is ever written
 * over. A key that cannot be written stays where it is, to be brought across the next time.
 */
export function adoptEarlierSave(storage: StorageLike = pageStorage()): void {
  const keys: readonly (readonly [earlier: string, now: string])[] = [
    [EARLIER_KEY, STORAGE_KEY],
    [`${EARLIER_KEY}:previous`, PREVIOUS_KEY],
    [`${EARLIER_KEY}:unreadable`, UNREADABLE_KEY],
  ]
  for (const [earlier, now] of keys) {
    safely(() => {
      const kept = storage.getItem(earlier)
      if (kept === null || storage.getItem(now) !== null) return
      storage.setItem(now, kept)
      storage.removeItem(earlier)
    })
  }
}

/** An id for a new diagram that no other one made before or after it will have. */
export function newDiagramId(): string {
  return `d${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`
}

/** Reads the stored text. Anything it cannot make sense of is handed back as `unreadable`; a tree that does not stand, as `error`. */
export function parseSaved(raw: string | null, storage?: StorageLike): Unpacked {
  return unpackSaved(raw, storage)
}

function unpackSaved(raw: string | null, storage?: StorageLike, deferMigration?: (commit: () => boolean) => void): Unpacked {
  if (raw === null || raw.trim() === '') return {}

  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return { unreadable: raw }
  }
  if (!isRecord(parsed)) return { unreadable: raw }

  // Saved before diagrams were kept several at a time: one diagram at the top level.
  if (isRecord(parsed.model) && Array.isArray(parsed.model.nodes)) {
    const id = newDiagramId()
    const view: SavedV2 = {
      version: 2,
      open: id,
      prefs: prefsOf(parsed.prefs),
      diagrams: [
        {
          id,
          name: UNTITLED_DIAGRAM,
          model: parsed.model as Model,
          viewport: viewportOf(parsed.viewport),
          savedAt: Date.now(),
          systemId: '',
          parent: null,
        },
      ],
    }
    return movedIntoSystems(view, raw, storage, deferMigration)
  }

  if (!Array.isArray(parsed.diagrams)) return { unreadable: raw }

  // Saved before diagrams knew their system (or by a page that lagged behind the change): gathered into systems here.
  if (parsed.version !== 3) {
    const diagrams = parsed.diagrams.flatMap(asStored)
    // Nothing in the list was a diagram, so the text says nothing that can be shown.
    if (parsed.diagrams.length > 0 && diagrams.length === 0) return { unreadable: raw }
    const marked = typeof parsed.open === 'string' && diagrams.some((diagram) => diagram.id === parsed.open) ? parsed.open : null
    const trail = trailOf(parsed.trail)
    const view: SavedV2 = {
      version: 2,
      // The one marked open, or else the first.
      open: marked ?? diagrams[0]?.id ?? null,
      prefs: prefsOf(parsed.prefs),
      diagrams,
      ...(trail === undefined ? {} : { trail }),
    }
    return movedIntoSystems(view, raw, storage, deferMigration)
  }

  const diagrams = parsed.diagrams.flatMap(asStored)
  // Nothing in the list was a diagram, so the text says nothing that can be shown.
  if (parsed.diagrams.length > 0 && diagrams.length === 0) return { unreadable: raw }

  const marked = typeof parsed.open === 'string' && diagrams.some((diagram) => diagram.id === parsed.open) ? parsed.open : null
  // A stop that names no diagram is left out; the rest of the way back is kept as it was.
  const trail = trailOf(parsed.trail)
  const lastOpenedSystemId = typeof parsed.lastOpenedSystemId === 'string' && parsed.lastOpenedSystemId !== '' ? parsed.lastOpenedSystemId : undefined
  const saved: Saved = {
    version: 3,
    // The one marked open, or else the first.
    open: marked ?? diagrams[0]?.id ?? null,
    prefs: prefsOf(parsed.prefs),
    diagrams,
    systems: systemsOf(parsed.systems),
    ...(lastOpenedSystemId === undefined ? {} : { lastOpenedSystemId }),
    ...(trail === undefined ? {} : { trail }),
  }
  const problems = treeProblems(saved)
  if (problems.length > 0) {
    return { unreadable: raw, error: `The tree of diagrams does not stand: ${problems.map((problem) => problem.detail).join(' ')}` }
  }
  return { saved }
}

/**
 * Gathers a save from before systems into systems: the original text is kept under a backup key first, so a move that
 * goes wrong leaves the save as it was (the change, migration). Says the report has not been shown yet, so it is shown
 * once. Nothing here runs where no storage is handed in — reading the way back, or a test.
 */
function movedIntoSystems(
  view: SavedV2, raw: string, storage?: StorageLike, deferMigration?: (commit: () => boolean) => void,
): Unpacked {
  try {
    const { saved, report } = migrateToSystems(view)
    if (storage !== undefined) {
      const commit = () => keepMigrationBackup(storage, raw, report)
      if (deferMigration) deferMigration(commit)
      else if (!commit()) return { unreadable: raw, error: NOT_MOVED }
    }
    return { saved }
  } catch (error) {
    console.error('The move of the diagrams into systems did not go through, so the save stays as it was.', error)
    return { unreadable: raw, error: NOT_MOVED }
  }
}

function keepMigrationBackup(storage: StorageLike, raw: string, report: MigrationReport): boolean {
  const at = Date.now()
  if (!safely(() => {
    storage.setItem(`${BACKUP_PREFIX}2.${at}`, raw)
    return true
  })) return false
  safely(() => storage.setItem(MIGRATED_FLAG, JSON.stringify({ at, report })))
  return true
}

/** The systems as they were kept. One that cannot be read is left out; the rest stand as they were. */
function systemsOf(value: unknown): Record<string, SystemRecord> {
  if (!isRecord(value)) return {}
  const systems: Record<string, SystemRecord> = {}
  for (const [id, one] of Object.entries(value)) {
    if (!isRecord(one) || typeof one.name !== 'string' || typeof one.rootDiagramId !== 'string') continue
    systems[id] = {
      id,
      name: one.name,
      rootDiagramId: one.rootDiagramId,
      createdAt: typeof one.createdAt === 'string' ? one.createdAt : '',
      updatedAt: typeof one.updatedAt === 'string' ? one.updatedAt : '',
      ...(typeof one.lastOpenedDiagramId === 'string' ? { lastOpenedDiagramId: one.lastOpenedDiagramId } : {}),
    }
  }
  return systems
}

/** The way back as it was kept. Nothing when none was; a stop that names no diagram is left out. */
function trailOf(value: unknown): Stop[] | undefined {
  if (!Array.isArray(value)) return undefined
  return value.flatMap((stop) =>
    isRecord(stop) && typeof stop.diagram === 'string' && stop.diagram !== ''
      ? [{ diagram: stop.diagram, name: typeof stop.name === 'string' ? stop.name : '', block: typeof stop.block === 'string' ? stop.block : null, ...(stop.view === true ? { view: true } : {}) }]
      : [],
  )
}

export function serializeSaved(saved: Saved): string {
  // Compact, because the browser keeps only so much: the file that is downloaded is the readable one.
  return JSON.stringify(saved)
}

/**
 * The last text read, and what it came to. A save is read many times between changes — for the map,
 * for the markers, for the list — and reading it means making sense of it again each time: since
 * systems are kept, that is a walk of the whole tree. The text of a save only changes when it is
 * written, so the same text answers from here until then.
 */
let lastRead: { text: string; storage: StorageLike; unpacked: Unpacked } | null = null

/** Reads either generation of saved data without moving keys, pruning backups or saving a migration. */
export function readStartupSave(storage: StorageLike) {
  const read = () => safely(() => storage.getItem(STORAGE_KEY) ?? storage.getItem(EARLIER_KEY))
  const raw = read()
  let commitMigration: (() => boolean) | undefined
  const unpacked = unpackSaved(raw, storage, (commit) => { commitMigration = commit })

  return {
    raw,
    unpacked,
    confirm() {
      if (read() !== raw) throw new Error('The saved diagrams changed while the page was starting.')
    },
    finish() {
      if (commitMigration && !commitMigration()) throw new Error(NOT_MOVED)
      adoptEarlierSave(storage)
      // Reuse the same migrated ids when the diagram store first reads this save.
      if (raw !== null && unpacked.saved && safely(() => storage.getItem(STORAGE_KEY)) === raw) {
        lastRead = { text: raw, storage, unpacked }
      }
    },
  }
}

export function loadSaved(storage: StorageLike = pageStorage()): Unpacked {
  pruneBackups(storage)
  const raw = safely(() => storage.getItem(STORAGE_KEY))
  if (raw !== null && lastRead !== null && lastRead.storage === storage && lastRead.text === raw) return lastRead.unpacked
  const unpacked = parseSaved(raw, storage)
  // What could be read is worth keeping: what could not (unreadable, or refused) may have been
  // mended by the page that holds the storage, so only a save that stands is remembered here.
  if (raw !== null && unpacked.saved !== undefined) lastRead = { text: raw, storage, unpacked }
  return unpacked
}

/**
 * The report a migration left to be shown once, with the moment it happened. Nothing when there is
 * none, or when what the flag holds is not a report.
 */
export function pendingMigrationReport(store: StorageLike): { at: number; report: MigrationReport } | null {
  let raw: string | null
  try {
    raw = store.getItem(MIGRATED_FLAG)
  } catch {
    return null
  }
  if (raw === null) return null
  try {
    const read = JSON.parse(raw) as { at?: unknown; report?: MigrationReport }
    if (typeof read.at !== 'number' || !Array.isArray(read.report?.systems) || !Array.isArray(read.report.dropped)) return null
    return { at: read.at, report: read.report }
  } catch {
    return null
  }
}

/**
 * Done with the report: the flag goes, and so does the backup the migration kept at that very
 * moment — the one that can be named as belonging to it. Every other backup keeps its own thirty
 * days (the change, migration).
 */
export function dismissMigrationReport(store: StorageLike): void {
  const pending = pendingMigrationReport(store)
  try {
    store.removeItem(MIGRATED_FLAG)
    if (pending !== null) store.removeItem(`${BACKUP_PREFIX}2.${pending.at}`)
  } catch {
    // A storage that refuses the letting-go keeps the flag: the report may be shown again, which is
    // the honest outcome next to a backup that cannot be lifted.
  }
}

/** Lets go of the backups a migration kept longer than a month. Where the storage cannot say what it holds, nothing is let go. */
function pruneBackups(storage: StorageLike): void {
  if (storage.keys === undefined) return
  const cutoff = Date.now() - BACKUP_KEEP
  for (const key of storage.keys()) {
    if (!key.startsWith(BACKUP_PREFIX)) continue
    const savedAt = Number(key.slice(BACKUP_PREFIX.length + 2))
    if (Number.isFinite(savedAt) && savedAt < cutoff) safely(() => storage.removeItem(key))
  }
}

/**
 * What is told of every save this page writes, once it is written. A save this page writes is what
 * this page knows of what is kept; a save another tab writes never comes through here, and arrives
 * only as the browser's own event. The watcher is set once, where what is known is kept (the change,
 * cross-tab): the save stands before the telling, so nothing the watcher does can stop it.
 */
let watch: ((saved: Saved) => void) | null = null

export function watchSaved(told: (saved: Saved) => void): void {
  watch = told
}

export function saveSaved(saved: Saved, storage: StorageLike = pageStorage()): boolean {
  return (
    safely(() => {
      // What is written is not what was read: the next reading starts afresh.
      lastRead = null
      const before = storage.getItem(STORAGE_KEY)
      const next = serializeSaved(saved)
      // The last save that held anything is kept one step back, so a page that goes wrong cannot
      // quietly erase a diagram: a save with no blocks anywhere never takes that place.
      if (before !== null && blocksInText(before) > 0) storage.setItem(PREVIOUS_KEY, before)
      storage.setItem(STORAGE_KEY, next)
      watch?.(saved)
      return true
    }) ?? false
  )
}

/** Reverts completed recovery writes if any of the keys cannot be saved. */
export function saveRecovered(saved: Saved, raw: string, storage: StorageLike): boolean {
  const written: { key: string; value: string; before: string | null }[] = []
  const recovery: StorageLike = {
    getItem: (key) => storage.getItem(key),
    removeItem: (key) => storage.removeItem(key),
    setItem: (key, value) => {
      const before = storage.getItem(key)
      storage.setItem(key, value)
      written.push({ key, value, before })
    },
  }

  if (stashUnreadable(raw, recovery) && saveSaved(saved, recovery)) return true

  // Reversing the writes retraces the storage sizes that already fit.
  for (const { key, value, before } of written.reverse()) {
    safely(() => {
      if (storage.getItem(key) !== value) return
      if (before === null) storage.removeItem(key)
      else storage.setItem(key, before)
    })
  }
  return false
}

/** How many blocks a save's text holds, read plainly: counting them must never set a migration in motion. */
function blocksInText(raw: string): number {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return 0
  }
  if (!isRecord(parsed)) return 0
  if (isRecord(parsed.model) && Array.isArray(parsed.model.nodes)) return parsed.model.nodes.length
  if (!Array.isArray(parsed.diagrams)) return 0
  return parsed.diagrams.reduce((total, one) => (isRecord(one) && isRecord(one.model) && Array.isArray(one.model.nodes) ? total + one.model.nodes.length : total), 0)
}

/** The save that went before the last one, if there was one worth keeping. Read alone: nothing is written, nothing moved. */
export function previousSaved(storage: StorageLike = pageStorage()): Unpacked {
  return parseSaved(safely(() => storage.getItem(PREVIOUS_KEY)))
}

/** How many blocks a saved state holds, over every diagram. */
export function blockCount(unpacked: Unpacked): number {
  return unpacked.saved?.diagrams.reduce((total, diagram) => total + diagram.model.nodes.length, 0) ?? 0
}

export function stashUnreadable(raw: string, storage: StorageLike = pageStorage()): boolean {
  return safely(() => {
    const earlier = storage.getItem(UNREADABLE_KEY)
    if (earlier === raw) return true
    if (earlier !== null && blocksInText(earlier) > 0 && blocksInText(raw) === 0) return false
    storage.setItem(UNREADABLE_KEY, raw)
    return true
  }) ?? false
}

/** A storage that holds nothing and takes nothing: what stands in when the browser gives a page none. */
const NO_STORAGE: StorageLike = {
  getItem: () => null,
  setItem: () => {
    throw new Error('This browser gives the page no storage.')
  },
  removeItem: () => undefined,
}

/**
 * Reads one of the browser's storages, or says that there is none. A browser set to block what sites keep throws at
 * the reading of `localStorage` itself, and of `sessionStorage`, before any method of either is reached, and so past the
 * care taken around each. Outside a browser there is nothing to read. Until 12 December that reading stood as the
 * default of every function that saves and inside the one that starts the app, so in such a browser the app stayed on
 * "Restoring your diagram…" for good.
 */
export function readStorage(storage: () => StorageLike): StorageLike | null {
  try {
    return storage()
  } catch {
    return null
  }
}

/**
 * The storage the browser keeps for this page, wherever none is handed in. Where there is none, one that reads as
 * empty and takes nothing: the app starts fresh, and says that it cannot save.
 *
 * The same browser storage answers with the same keeper each time it is asked for, so the readings between saves
 * recognise one another by the keeper they came from: the move into systems runs once per save, and its backup is
 * made once, however many readings come between.
 */
let pageKeeper: { for: StorageLike; keeper: StorageLike } | null = null

export function pageStorage(): StorageLike {
  const browser = readStorage(() => localStorage)
  // Loose null: on Node 22 and up the localStorage binding exists and answers undefined when no
  // storage file is given, and only a blocked browser's reading throws its way to null here.
  if (browser == null) return NO_STORAGE
  if (pageKeeper !== null && pageKeeper.for === browser) return pageKeeper.keeper
  pageKeeper = { for: browser, keeper: keeperOf(browser) }
  return pageKeeper.keeper
}

/** A storage wrapped round the browser's own, so the reading and the keeping go through one place. */
function keeperOf(browser: StorageLike): StorageLike {
  return {
    getItem: (key) => browser.getItem(key),
    setItem: (key, value) => browser.setItem(key, value),
    removeItem: (key) => browser.removeItem(key),
    // The browser's own storage can say what it holds, though not by a method named keys: the stored
    // items are its own enumerable properties, so they are enumerated for the letting-go of backups.
    keys: () => Object.keys(browser),
  }
}

/**
 * What is said when the browser could not keep what is on screen: by the save after a change, and by the diagrams when
 * they write their list. One message for one cause, in the same words, so that the second saying takes the first one's
 * place instead of standing beside it.
 */
export const NOT_KEPT = 'This browser could not save the diagram. It may be full, or in a private mode that keeps nothing.'

/** Storage can be full, or refuse a write, as a private mode may. The app still works; it just does not remember. */
function safely<T>(attempt: () => T): T | null {
  try {
    return attempt()
  } catch {
    return null
  }
}

function asStored(value: unknown): StoredDiagram[] {
  // An entry needs an id of its own, or it could never be opened, renamed or removed by.
  if (!isRecord(value) || typeof value.id !== 'string' || value.id === '' || !isRecord(value.model) || !Array.isArray(value.model.nodes)) return []
  return [
    {
      id: value.id,
      name: typeof value.name === 'string' && value.name.trim() !== '' ? value.name : UNTITLED_DIAGRAM,
      model: value.model as Model,
      viewport: viewportOf(value.viewport),
      savedAt: typeof value.savedAt === 'number' ? value.savedAt : 0,
      // A diagram saved before systems were kept reads as belonging to none yet; the migration gives it one.
      systemId: typeof value.systemId === 'string' ? value.systemId : '',
      parent: parentOf(value.parent),
    },
  ]
}

/** The block a diagram is the inside of, as it was kept. Anything else reads as a root. */
function parentOf(value: unknown): DiagramParent | null {
  if (!isRecord(value) || typeof value.diagramId !== 'string' || typeof value.blockId !== 'string') return null
  return { diagramId: value.diagramId, blockId: value.blockId }
}

function viewportOf(value: unknown): Viewport {
  if (!isRecord(value)) return DEFAULT_VIEWPORT
  const zoom = Number(value.zoom)
  return { x: Number(value.x) || 0, y: Number(value.y) || 0, zoom: zoom > 0 ? zoom : DEFAULT_VIEWPORT.zoom }
}

function prefsOf(value: unknown): Prefs {
  return isRecord(value) ? (value as Prefs) : {}
}
