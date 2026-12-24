import { describe, expect, it, vi } from 'vitest'
import { model, node, savedWith, stored, systemRecord } from '../testing/fixtures.ts'
import {
  BACKUP_PREFIX,
  DEFAULT_VIEWPORT,
  MIGRATED_FLAG,
  PREVIOUS_KEY,
  STORAGE_KEY,
  UNREADABLE_KEY,
  UNTITLED_DIAGRAM,
  loadSaved,
  pageStorage,
  parseSaved,
  previousSaved,
  saveSaved,
  serializeSaved,
} from './storage.ts'
import type { Saved, StorageLike } from './storage.ts'
import { adoptEarlierSave, stashUnreadable } from './startupStorage.ts'
import { refusePageStorage } from '../testing/pageStorage.ts'

/** A stand-in for the browser's local storage, one that can also say which keys it holds. */
function memory(): StorageLike {
  const entries = new Map<string, string>()
  return {
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => void entries.set(key, value),
    removeItem: (key) => void entries.delete(key),
    keys: () => [...entries.keys()],
  }
}

const orders = stored('d1', 'Orders', [node('svc1', 'service')], { viewport: { x: 120, y: -40, zoom: 0.75 }, savedAt: 10 })
const lake = stored('d2', 'Data lake', [node('db1', 'database')], { viewport: DEFAULT_VIEWPORT, savedAt: 20 })
const saved: Saved = savedWith([orders, lake], { open: 'd2', prefs: { theme: 'light', paletteOpen: false } })

/** What an earlier release kept everything under, before the app was called Sruja. */
const EARLIER = 'architecture-review-companion'

/** The same diagrams with nothing in them, as a page that went wrong once wrote. */
const emptied: Saved = { ...saved, diagrams: saved.diagrams.map((diagram) => ({ ...diagram, model: model() })) }

describe('systems', () => {
  it('round-trips the systems and where each diagram sits in its system', () => {
    const systems = { s1: systemRecord('s1', 'Orders system', 'top') }
    const top = stored('top', 'Orders system', [node('api', 'service')], { systemId: 's1' })
    const inside = stored('leaf', 'Orders API, inside', [node('store', 'database')], {
      systemId: 's1',
      parent: { diagramId: 'top', blockId: 'api' },
    })
    const kept = savedWith([top, inside], { systems, open: 'leaf' })

    const storage = memory()
    saveSaved(kept, storage)
    const read = loadSaved(storage).saved

    expect(read?.version).toBe(3)
    expect(Object.keys(read?.systems ?? {})).toEqual(['s1'])
    expect(read?.diagrams.map((diagram) => diagram.id)).toEqual(['top', 'leaf'])
    expect(read?.diagrams[1]?.parent).toEqual({ diagramId: 'top', blockId: 'api' })
    expect(read).toEqual(kept)
  })
})

describe('the move into systems, at load', () => {
  /** A save as it was kept before systems, as the browser holds it: plain text, no system and no parent anywhere. */
  const beforeText = (diagrams: unknown[], open: string | null = 'a'): string =>
    JSON.stringify({ version: 2, open, prefs: { theme: 'dark' }, diagrams })
  const chain = (): unknown[] => [
    { id: 'a', name: 'A', model: model([{ ...node('x', 'service'), opens: 'b' }]), viewport: DEFAULT_VIEWPORT, savedAt: 1 },
    { id: 'b', name: 'B', model: model([node('y', 'service')]), viewport: DEFAULT_VIEWPORT, savedAt: 2 },
  ]
  const savedText = (saved: Saved): string => serializeSaved(saved)

  it('moves a save from before systems into systems the first time it is read, keeping the original under a backup key', () => {
    const storage = memory()
    const before = beforeText(chain())
    storage.setItem(STORAGE_KEY, before)

    const read = loadSaved(storage)

    expect(read.saved?.version).toBe(3)
    expect(read.saved?.diagrams).toHaveLength(2)
    expect(Object.keys(read.saved?.systems ?? {})).toEqual(['a'])
    const backupKey = storage.keys!().find((key) => key.startsWith(BACKUP_PREFIX))
    expect(backupKey).toBeTruthy()
    expect(storage.getItem(backupKey!)).toBe(before)
    expect(storage.getItem(MIGRATED_FLAG)).toBeTruthy()
  })

  it('leaves the save as it was and says so when the move cannot make a tree that stands', () => {
    const storage = memory()
    // Two diagrams that claim one id cannot become a tree: each would be a root of the same system.
    const twin = beforeText([
      { id: 'x', name: 'First', model: model([node('x1', 'service')]), viewport: DEFAULT_VIEWPORT, savedAt: 1 },
      { id: 'x', name: 'Second', model: model([node('x2', 'service')]), viewport: DEFAULT_VIEWPORT, savedAt: 2 },
    ])
    storage.setItem(STORAGE_KEY, twin)
    const told = vi.spyOn(console, 'error').mockImplementation(() => undefined)

    const read = loadSaved(storage)

    expect(read.saved).toBeUndefined()
    expect(read.error).toBeTruthy()
    expect(storage.getItem(STORAGE_KEY)).toBe(twin)
    expect(told).toHaveBeenCalled()
    told.mockRestore()
  })

  it('keeps the save and says the browser is full when the backup cannot be written', () => {
    const entries = new Map<string, string>([[STORAGE_KEY, beforeText(chain())]])
    const full: StorageLike = {
      getItem: (key) => entries.get(key) ?? null,
      setItem: (key, value) => {
        if (key.startsWith(BACKUP_PREFIX)) throw Object.assign(new Error('The storage is full.'), { name: 'QuotaExceededError' })
        entries.set(key, value)
      },
      removeItem: (key) => void entries.delete(key),
    }

    const read = loadSaved(full)

    expect(read.saved).toBeUndefined()
    expect(read.error).toBeTruthy()
    expect(full.getItem(STORAGE_KEY)).toBe(beforeText(chain()))
  })

  it('gives the same tree when a page that lagged behind writes the older save over the newer one', () => {
    const storage = memory()
    const before = beforeText(chain())
    storage.setItem(STORAGE_KEY, before)
    const first = loadSaved(storage).saved

    storage.setItem(STORAGE_KEY, before)
    const second = loadSaved(storage).saved

    expect(second).toEqual(first)
  })

  it('refuses a save of today whose tree does not stand, and keeps the save from before within reach', () => {
    const system = systemRecord('s1', 'Orders system', 'top')
    const top = stored('top', 'Orders system', [node('api', 'service')], { systemId: 's1' })
    const both = (blockId: string): ReturnType<typeof stored> =>
      stored(`under-${blockId}`, `Under ${blockId}`, [node('db', 'database')], { systemId: 's1', parent: { diagramId: 'top', blockId } })
    // Two diagrams hang from the same block, and a block has one inside.
    const broken = savedWith([top, both('api'), both('api')], { systems: { s1: system } })
    const good = savedWith([top, both('api')], { systems: { s1: system } })

    const storage = memory()
    storage.setItem(PREVIOUS_KEY, savedText(good))
    storage.setItem(STORAGE_KEY, savedText(broken))

    const read = loadSaved(storage)

    expect(read.saved).toBeUndefined()
    expect(read.error).toBeTruthy()
    expect(previousSaved(storage).saved).toEqual(good)
  })

  it('reads the same save once, however often it is asked for: the move into systems happens on the first read alone', () => {
    const entries = new Map<string, string>()
    let backups = 0
    const counting: StorageLike = {
      getItem: (key) => entries.get(key) ?? null,
      setItem: (key, value) => {
        if (key.startsWith(BACKUP_PREFIX)) backups++
        entries.set(key, value)
      },
      removeItem: (key) => void entries.delete(key),
      keys: () => [...entries.keys()],
    }
    entries.set(STORAGE_KEY, beforeText(chain()))

    loadSaved(counting)
    loadSaved(counting)
    loadSaved(counting)

    expect(backups).toBe(1)
    expect(counting.getItem(MIGRATED_FLAG)).toBeTruthy()
    // A save of new text is read afresh, and read again from the cache with nothing done twice.
    saveSaved(savedWith([stored('d9', 'Nine', [node('n', 'service')])]), counting)
    const again = loadSaved(counting)
    expect(again.saved?.diagrams.map((diagram) => diagram.id)).toEqual(['d9'])
    expect(loadSaved(counting)).toEqual(again)
  })

  it('answers every ask that names no storage with the one keeper of the browser, so the reads between saves make one backup', () => {
    // The browser's own storage, stood in for: the asks that name none read it through the keeper.
    const entries = new Map<string, string>()
    const browser = {
      getItem: (key: string) => entries.get(key) ?? null,
      setItem: (key: string, value: string) => void entries.set(key, value),
      removeItem: (key: string) => void entries.delete(key),
    }
    const was = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: browser })
    try {
      // The keeper is the browser's own, made once: the same one comes back for every ask, so a reading
      // can recognise the reading before it by the keeper it came from.
      const keeper = pageStorage()
      expect(pageStorage()).toBe(keeper)

      entries.set(STORAGE_KEY, beforeText(chain()))
      loadSaved()
      loadSaved()
      loadSaved()

      const backups = [...entries.keys()].filter((key) => key.startsWith(BACKUP_PREFIX))
      expect(backups.length).toBe(1)
    } finally {
      if (was) Object.defineProperty(globalThis, 'localStorage', was)
      else Reflect.deleteProperty(globalThis, 'localStorage')
    }
  })

  it('lets go of a backup older than a month, and keeps a fresh one', () => {
    const day = 24 * 60 * 60 * 1000
    const now = Date.now()
    const system = systemRecord('s1', 'Orders system', 'top')
    const top = stored('top', 'Orders system', [node('api', 'service')], { systemId: 's1' })
    const storage = memory()
    storage.setItem(`${BACKUP_PREFIX}2.${now - 31 * day}`, beforeText(chain()))
    storage.setItem(`${BACKUP_PREFIX}2.${now - 2 * day}`, beforeText([]))
    storage.setItem(STORAGE_KEY, savedText(savedWith([top], { systems: { s1: system } })))

    loadSaved(storage)

    expect(storage.getItem(`${BACKUP_PREFIX}2.${now - 31 * day}`)).toBeNull()
    expect(storage.getItem(`${BACKUP_PREFIX}2.${now - 2 * day}`)).toBe(beforeText([]))
  })
})

describe('saved diagrams', () => {
  it('round-trips every diagram with its view, which one is open, and the preferences', () => {
    expect(parseSaved(serializeSaved(saved))).toEqual({ saved })
  })

  it('treats nothing stored as a fresh start', () => {
    expect(parseSaved(null)).toEqual({})
  })

  it('hands back text it cannot read instead of throwing, so nothing is lost silently', () => {
    expect(parseSaved('{oops')).toEqual({ unreadable: '{oops' })
    expect(parseSaved('null')).toEqual({ unreadable: 'null' })
    expect(parseSaved('{"diagrams": "none"}')).toEqual({ unreadable: '{"diagrams": "none"}' })
  })

  it('reads what was saved before diagrams were kept several at a time as one untitled diagram', () => {
    const older = JSON.stringify({ model: orders.model, viewport: orders.viewport, prefs: { theme: 'dark' } })

    const { saved: read } = parseSaved(older)

    expect(read?.prefs).toEqual({ theme: 'dark' })
    expect(read?.diagrams).toHaveLength(1)
    const [only] = read?.diagrams ?? []
    expect(only).toMatchObject({ name: UNTITLED_DIAGRAM, model: orders.model, viewport: orders.viewport })
    expect(typeof only?.id).toBe('string')
    expect(read?.open).toBe(only?.id)
  })

  it('keeps the way back to the open diagram as it was saved, leaving out a stop that names no diagram', () => {
    const trail = [{ diagram: 'd1', name: 'Orders', block: 'svc1', view: true }, { name: 'no diagram' }, 'junk', { diagram: 'd9', name: 7, block: 4 }]
    const { saved: read } = parseSaved(JSON.stringify({ ...saved, trail }))

    expect(read?.trail).toEqual([{ diagram: 'd1', name: 'Orders', block: 'svc1', view: true }, { diagram: 'd9', name: '', block: null }])
    // The view record survives a write and a read, so Up still knows the opener after a reload.
    expect(parseSaved(serializeSaved({ ...saved, trail: read?.trail })).saved?.trail).toEqual(read?.trail)
    // Nothing kept is nothing to find.
    expect(parseSaved(serializeSaved(saved)).saved?.trail).toBeUndefined()
    expect(parseSaved(JSON.stringify({ ...saved, trail: 'nope' })).saved?.trail).toBeUndefined()
  })

  it('opens the first diagram when the one marked open is gone', () => {
    expect(parseSaved(serializeSaved({ ...saved, open: 'nope' })).saved?.open).toBe('d1')
    expect(parseSaved(serializeSaved({ ...saved, open: null })).saved?.open).toBe('d1')
  })

  it('leaves out an entry that is not a diagram, and keeps the rest', () => {
    const text = JSON.stringify({ version: 2, open: 'd1', prefs: {}, diagrams: [orders, { id: 7 }, 'junk', lake] })

    const { saved: read } = parseSaved(text)

    expect(read?.diagrams.map((diagram) => diagram.id)).toEqual(['d1', 'd2'])
    expect(read?.open).toBe('d1')
  })

  it('gives a diagram with no view the default one', () => {
    const { saved: read } = parseSaved(JSON.stringify({ diagrams: [{ id: 'd1', name: 'Orders', model: orders.model }] }))

    expect(read?.diagrams[0]?.viewport).toEqual(DEFAULT_VIEWPORT)
    expect(read?.diagrams[0]?.name).toBe('Orders')
  })

  it('leaves out an entry with no id of its own, and so never opens one', () => {
    const { saved: read } = parseSaved(JSON.stringify({ diagrams: [{ ...orders, id: '' }, lake] }))

    expect(read?.diagrams.map((diagram) => diagram.id)).toEqual(['d2'])
    expect(read?.open).toBe('d2')
  })

  it('keeps what it writes compact, since the browser holds only so much', () => {
    const text = serializeSaved(saved)
    expect(text).toContain('"version":3')
    expect(text).toContain('"name":"Orders"')
  })
})

describe('what an earlier release kept', () => {
  it('is brought across the first time this release starts, each key to the name this release uses', () => {
    const storage = memory()
    storage.setItem(EARLIER, serializeSaved(saved))
    storage.setItem(`${EARLIER}:previous`, 'the one before')
    storage.setItem(`${EARLIER}:unreadable`, '{damaged')

    adoptEarlierSave(storage)

    expect(loadSaved(storage).saved).toEqual(saved)
    expect(storage.getItem(PREVIOUS_KEY)).toBe('the one before')
    expect(storage.getItem(UNREADABLE_KEY)).toBe('{damaged')
    expect([EARLIER, `${EARLIER}:previous`, `${EARLIER}:unreadable`].map((key) => storage.getItem(key))).toEqual([null, null, null])
  })

  it('never writes over what this release already keeps, key by key', () => {
    const storage = memory()
    saveSaved(saved, storage)
    saveSaved({ ...saved, prefs: {} }, storage)
    storage.setItem(EARLIER, serializeSaved(emptied))
    storage.setItem(`${EARLIER}:unreadable`, '{damaged')

    adoptEarlierSave(storage)

    expect(loadSaved(storage).saved?.prefs).toEqual({})
    // Nothing of this release's own is there, so that one is brought across.
    expect(storage.getItem(UNREADABLE_KEY)).toBe('{damaged')
  })

  it('stays where it is when it cannot be written, so that it is there to be brought across next time', () => {
    const storage = memory()
    const text = serializeSaved(saved)
    storage.setItem(EARLIER, text)

    adoptEarlierSave({ ...storage, setItem: () => { throw new Error('The storage is full.') } })

    expect(storage.getItem(EARLIER)).toBe(text)
    expect(storage.getItem(STORAGE_KEY)).toBeNull()
  })
})

describe('the save kept one step back', () => {
  it('is the save that went before the last one', () => {
    const storage = memory()
    saveSaved(saved, storage)
    saveSaved({ ...saved, prefs: {} }, storage)

    expect(previousSaved(storage).saved).toEqual(saved)
    expect(loadSaved(storage).saved?.prefs).toEqual({})
  })

  it('stays the last one that held anything when the new save is empty everywhere', () => {
    const storage = memory()
    saveSaved(saved, storage)
    saveSaved({ ...saved, prefs: { theme: 'dark' } }, storage)
    saveSaved(emptied, storage)
    saveSaved({ ...saved, diagrams: [] }, storage)

    // The last save that held blocks, not the one that emptied everything.
    expect(previousSaved(storage).saved).toEqual({ ...saved, prefs: { theme: 'dark' } })
    expect(loadSaved(storage).saved?.diagrams).toEqual([])
  })

  it('is not made when nothing was there', () => {
    const storage = memory()
    saveSaved(saved, storage)

    expect(storage.getItem(PREVIOUS_KEY)).toBeNull()
    expect(previousSaved(storage)).toEqual({})
  })
})

describe('a browser that gives a page no storage', () => {
  it('is read as empty and takes nothing, wherever no other storage is handed in', () => {
    // As Chrome and Firefox do when set to block what sites keep: the reading of the storage itself throws.
    const giveBack = refusePageStorage()
    try {
      expect(pageStorage().getItem(STORAGE_KEY)).toBeNull()
      expect(() => pageStorage().setItem(STORAGE_KEY, '{}')).toThrow()
      expect(() => pageStorage().removeItem(STORAGE_KEY)).not.toThrow()

      expect(loadSaved()).toEqual({})
      expect(previousSaved()).toEqual({})
      expect(() => adoptEarlierSave()).not.toThrow()
      expect(() => stashUnreadable('{}')).not.toThrow()
      expect(saveSaved(saved)).toBe(false)
    } finally {
      giveBack()
    }
  })

  it('is read as empty when localStorage exists but holds nothing, as Node does without its storage file', () => {
    // On Node 22 and up the binding is there and answers undefined rather than throwing, so the reading
    // comes back undefined: the stand-in must be reached the same way as for a blocked browser.
    const was = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: undefined })
    try {
      const storage = pageStorage()
      expect(storage.getItem(STORAGE_KEY)).toBeNull()
      expect(() => storage.setItem(STORAGE_KEY, '{}')).toThrow()
      expect(() => storage.removeItem(STORAGE_KEY)).not.toThrow()

      expect(loadSaved()).toEqual({})
    } finally {
      if (was) Object.defineProperty(globalThis, 'localStorage', was)
      else Reflect.deleteProperty(globalThis, 'localStorage')
    }
  })
})
