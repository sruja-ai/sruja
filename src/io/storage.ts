import type { Viewport } from '@xyflow/react'
import { isBag as isRecord } from '../model/guards.ts'
import type { Model } from '../model/types.ts'
import type { Theme } from '../state/ui.ts'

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
  legendShown?: boolean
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
  /** Whether the tour has already been offered here, so it is not asked twice. */
  tourOffered?: boolean
  /** Ids a file gave its diagrams when it was last opened, mapped to the ids this browser gave them. */
  fileIds?: Record<string, string>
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
export type Stop = { diagram: string; name: string; block: string | null }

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

export type Unpacked = { saved?: Saved; unreadable?: string }

/** Just the part of the browser's storage that is used, so it can be swapped for a stand-in. */
export type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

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

/** Reads the stored text. Anything it cannot make sense of is handed back as `unreadable`. */
export function parseSaved(raw: string | null): Unpacked {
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
    return {
      saved: {
        version: 3,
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
        systems: {},
      },
    }
  }

  if (!Array.isArray(parsed.diagrams)) return { unreadable: raw }
  const diagrams = parsed.diagrams.flatMap(asStored)
  // Nothing in the list was a diagram, so the text says nothing that can be shown.
  if (parsed.diagrams.length > 0 && diagrams.length === 0) return { unreadable: raw }

  const marked = typeof parsed.open === 'string' && diagrams.some((diagram) => diagram.id === parsed.open) ? parsed.open : null
  // A stop that names no diagram is left out; the rest of the way back is kept as it was.
  const trail = trailOf(parsed.trail)
  const lastOpenedSystemId = typeof parsed.lastOpenedSystemId === 'string' && parsed.lastOpenedSystemId !== '' ? parsed.lastOpenedSystemId : undefined
  return {
    saved: {
      version: 3,
      // The one marked open, or else the first.
      open: marked ?? diagrams[0]?.id ?? null,
      prefs: prefsOf(parsed.prefs),
      diagrams,
      systems: systemsOf(parsed.systems),
      ...(lastOpenedSystemId === undefined ? {} : { lastOpenedSystemId }),
      ...(trail === undefined ? {} : { trail }),
    },
  }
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
      ? [{ diagram: stop.diagram, name: typeof stop.name === 'string' ? stop.name : '', block: typeof stop.block === 'string' ? stop.block : null }]
      : [],
  )
}

export function serializeSaved(saved: Saved): string {
  // Compact, because the browser keeps only so much: the file that is downloaded is the readable one.
  return JSON.stringify(saved)
}

export function loadSaved(storage: StorageLike = pageStorage()): Unpacked {
  return parseSaved(safely(() => storage.getItem(STORAGE_KEY)))
}

export function saveSaved(saved: Saved, storage: StorageLike = pageStorage()): boolean {
  return (
    safely(() => {
      const before = storage.getItem(STORAGE_KEY)
      const next = serializeSaved(saved)
      // The last save that held anything is kept one step back, so a page that goes wrong cannot
      // quietly erase a diagram: a save with no blocks anywhere never takes that place.
      if (before !== null && blockCount(parseSaved(before)) > 0) storage.setItem(PREVIOUS_KEY, before)
      storage.setItem(STORAGE_KEY, next)
      return true
    }) ?? false
  )
}

/** The save that went before the last one, if there was one worth keeping. */
export function previousSaved(storage: StorageLike = pageStorage()): Unpacked {
  return parseSaved(safely(() => storage.getItem(PREVIOUS_KEY)))
}

/** How many blocks a saved state holds, over every diagram. */
export function blockCount(unpacked: Unpacked): number {
  return unpacked.saved?.diagrams.reduce((total, diagram) => total + diagram.model.nodes.length, 0) ?? 0
}

export function stashUnreadable(raw: string, storage: StorageLike = pageStorage()): void {
  safely(() => storage.setItem(UNREADABLE_KEY, raw))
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
 */
export function pageStorage(): StorageLike {
  return readStorage(() => localStorage) ?? NO_STORAGE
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
