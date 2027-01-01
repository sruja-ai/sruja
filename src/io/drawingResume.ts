import { firebaseAuth, onSignInChange, ownerOf } from './firebaseAuth.ts'
import { tabStorage, type StorageLike } from './storage.ts'

// Only panel position and lightweight owner cleanup belong on the startup path. Chat content loads lazily.
const panelKey = 'sruja.drawing.panel.v1'
export const CHAT_KEY_PREFIX = 'sruja.drawing.v1.'
export type Panel = 'visible' | 'minimized'

type StoredKeys = StorageLike & Partial<Pick<Storage, 'length' | 'key'>>
type RegisteredWriter = { owner: string; end: () => boolean }
type ClearIncompleteListener = () => void

const activeWriters = new Set<RegisteredWriter>()
const clearIncompleteListeners = new Set<ClearIncompleteListener>()
let activeOwner: string | null = ownerOf(firebaseAuth().current())
let clearIncomplete = false

/** Extracts the owner string (or null for guest) from a drawing chat storage key, or undefined if unrelated/invalid. */
export function ownerOfChatKey(name: string): string | null | undefined {
  if (!name.startsWith(CHAT_KEY_PREFIX)) return undefined
  try {
    const parsed: unknown = JSON.parse(name.slice(CHAT_KEY_PREFIX.length))
    if (!Array.isArray(parsed) || parsed.length !== 2 || typeof parsed[0] !== 'string') return undefined
    return typeof parsed[1] === 'string' || parsed[1] === null ? parsed[1] : undefined
  } catch {
    return undefined
  }
}

function storageKeys(storage: StoredKeys): string[] {
  if (typeof storage.keys === 'function') return storage.keys()
  if (typeof storage.length === 'number' && typeof storage.key === 'function') {
    const names: string[] = []
    for (let index = 0; index < storage.length; index++) {
      const name = storage.key(index)
      if (name !== null) names.push(name)
    }
    return names
  }
  return Object.keys(storage)
}

/** Removes every saved drawing chat entry belonging to one signed-in owner across all diagrams. Returns false if storage is unavailable or prevented removal. */
export function clearDrawingChats(owner: string, storage: StorageLike | null = tabStorage()): boolean {
  if (!owner) return true
  if (!storage) return false
  let ok = true
  let names: string[]
  try {
    names = storageKeys(storage as StoredKeys)
  } catch {
    return false
  }
  for (const name of names) {
    if (ownerOfChatKey(name) !== owner) continue
    try {
      storage.removeItem(name)
    } catch {
      ok = false
    }
  }
  return ok
}

/** Registers a mounted signed-in writer so sign-out or account switch invalidates it before cleanup or timers run. */
export function registerDrawingWriter(owner: string, end: () => boolean): () => void {
  const entry: RegisteredWriter = { owner, end }
  activeWriters.add(entry)
  return () => {
    activeWriters.delete(entry)
  }
}

/** Records the current auth owner and clears the departing signed-in account's drawing chats and pending writes. */
export function noteDrawingAccount(next: string | null): void {
  if (next === activeOwner) return
  const departing = activeOwner
  activeOwner = next
  if (departing === null) return
  let ok = true
  for (const writer of [...activeWriters]) {
    if (writer.owner !== departing) continue
    activeWriters.delete(writer)
    if (!writer.end()) ok = false
  }
  if (!clearDrawingChats(departing)) ok = false
  if (!ok) {
    if (clearIncompleteListeners.size > 0) {
      for (const listen of [...clearIncompleteListeners]) listen()
    } else {
      clearIncomplete = true
    }
  }
}

/** Subscribes to incomplete departing-account cleanup notifications and replays any pending one immediately. */
export function onDrawingClearIncomplete(listen: ClearIncompleteListener): () => void {
  clearIncompleteListeners.add(listen)
  if (clearIncomplete) {
    clearIncomplete = false
    listen()
  }
  return () => {
    clearIncompleteListeners.delete(listen)
  }
}

/** Returns whether a departing account's chat storage could not be cleared, and resets the flag. */
export function takeDrawingClearIncomplete(): boolean {
  const incomplete = clearIncomplete
  clearIncomplete = false
  return incomplete
}

// Watch even when the drawing panel is closed or minimized.
onSignInChange((who) => {
  noteDrawingAccount(ownerOf(who))
})

export function resumePanel(id: string, search: string): Panel | undefined {
  try {
    // Embedded browsers can reload by navigating to the editor again.
    // Only a plain editor address or the same local diagram may resume chat.
    const params = new URLSearchParams(search)
    if (search && (params.get('diagram') !== id || [...params.keys()].some(k => k !== 'diagram' && k !== 'system'))) return
    const saved = JSON.parse(tabStorage()?.getItem(panelKey) ?? 'null')
    if (saved?.id === id && (saved.panel === 'visible' || saved.panel === 'minimized')) return saved.panel
  } catch { /* Browsers can block tab storage. */ }
}

export function rememberPanel(id: string, panel?: Panel) {
  try {
    if (panel) tabStorage()?.setItem(panelKey, JSON.stringify({ id, panel }))
    else tabStorage()?.removeItem(panelKey)
  } catch { /* Keep the conversation usable in memory. */ }
}
