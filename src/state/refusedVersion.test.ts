import { beforeEach, expect, it, vi } from 'vitest'
import * as files from '../io/importExport.ts'
import type { StorageLike } from '../io/storage.ts'
import { model, node, savedWith, stored } from '../testing/fixtures.ts'
import { createDiagramsState, useDiagrams } from './diagrams.ts'
import { REFUSED_VERSION_KEY, holdRefusedVersion, offerRefusedVersion } from './refusedVersion.ts'
import { noteLoaded, resetForTests } from './staleTab.ts'
import { createInitialState, useDiagram } from './store.ts'
import { useUi } from './ui.ts'

/** The tab's storage, which refuses what would take it past `room` characters. */
function tab(room = Infinity): StorageLike {
  const entries = new Map<string, string>()
  return {
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => {
      const others = [...entries].reduce((sum, [name, text]) => (name === key ? sum : sum + text.length), 0)
      if (others + value.length > room) throw new Error('The storage is full.')
      entries.set(key, value)
    },
    removeItem: (key) => void entries.delete(key),
  }
}
const offers = () => useUi.getState().toasts
const typed = (name: string) => useDiagram.getState().updateBlock('svc1', { name })
const heldBlock = (where: StorageLike): string | undefined => JSON.parse(where.getItem(REFUSED_VERSION_KEY) ?? '{}').model?.nodes[0].name

beforeEach(() => {
  vi.restoreAllMocks()
  resetForTests()
  useUi.setState({ toasts: [] })
  useDiagrams.setState(createDiagramsState(), true)
  useDiagram.setState(createInitialState(), true)
  const opened = stored('d1', 'Orders', [node('svc1', 'service')])
  useDiagrams.getState().adopt({ id: 'd1', name: 'Orders', viewport: null, listing: [{ id: 'd1', name: 'Orders', savedAt: 1 }] })
  useDiagram.getState().open(opened.model)
  noteLoaded(savedWith([opened]))
})

it('offers the version again at each load until the message is answered', () => {
  const download = vi.spyOn(files, 'downloadDiagram').mockImplementation(() => undefined)
  const where = tab()
  typed('Typed here')
  holdRefusedVersion(false, where)
  useDiagram.getState().open(model([node('theirs', 'service')]))

  offerRefusedVersion(where)
  useUi.setState({ toasts: [] })
  offerRefusedVersion(where)

  expect(offers().map((toast) => toast.message)).toEqual(['Your change to "Orders" was not kept, because the diagram was saved in another tab.'])
  offers()[0]?.action?.run()
  expect(download).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ nodes: [expect.objectContaining({ name: 'Typed here' })] }), 'Orders')
  offers()[0]?.onDismiss?.()
  expect(where.getItem(REFUSED_VERSION_KEY)).toBeNull()
})

it('holds nothing for a tab that changed nothing', () => {
  const where = tab()
  holdRefusedVersion(false, where)
  expect(where.getItem(REFUSED_VERSION_KEY)).toBeNull()
})

it('keeps a newer version when an older offer is answered', () => {
  const where = tab()
  typed('First')
  holdRefusedVersion(false, where)
  offerRefusedVersion(where)
  typed('Second')
  holdRefusedVersion(false, where)

  offers()[0]?.onDismiss?.()

  expect(heldBlock(where)).toBe('Second')
})

it('says a change was lost when the version does not fit, and removes nothing else to make room', () => {
  const where = tab(400)
  where.setItem('sruja:undo', 'x'.repeat(300))
  typed('A name')
  useDiagram.getState().updateBlock('svc1', { props: { note: 'y'.repeat(500) } })

  holdRefusedVersion(true, where)
  offerRefusedVersion(where)

  expect(where.getItem('sruja:undo')).toHaveLength(300)
  expect(offers()[0]).toMatchObject({ message: 'Your change to "Orders" was not kept, because the diagram was deleted in another tab.', detail: expect.stringContaining('too large') })
  expect(offers()[0]?.action).toBeUndefined()
})

it('keeps an earlier version when the latest one is over the limit', () => {
  const where = tab()
  typed('Fits')
  holdRefusedVersion(false, where)
  useDiagram.getState().updateBlock('svc1', { props: { note: 'y'.repeat(2_000_000) } })

  holdRefusedVersion(false, where)

  expect(heldBlock(where)).toBe('Fits')
})

it('offers nothing when what is held does not read, or the tab has no storage', () => {
  const where = tab()
  where.setItem(REFUSED_VERSION_KEY, '{not json')
  offerRefusedVersion(where)
  offerRefusedVersion(null)
  expect(() => holdRefusedVersion(false, null)).not.toThrow()
  expect(offers()).toEqual([])
})
