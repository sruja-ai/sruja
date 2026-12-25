import { beforeEach, expect, it, vi } from 'vitest'
import type { MockInstance } from 'vitest'
import * as files from '../io/importExport.ts'
import type { StorageLike } from '../io/storage.ts'
import { node, savedWith, stored } from '../testing/fixtures.ts'
import { createDiagramsState, useDiagrams } from './diagrams.ts'
import { REFUSED_VERSION_KEY, holdRefusedVersion, offerRefusedVersion, resetForTests as resetRefused } from './refusedVersion.ts'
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
type Held = { model?: { nodes: { name: string }[] } }
/** The block's name in each version held, or "lost" for a note without a drawing. */
const held = (where: StorageLike) => (JSON.parse(where.getItem(REFUSED_VERSION_KEY) ?? '[]') as Held[]).map((one) => one.model?.nodes[0]?.name ?? 'lost')
/** Another load of the page in the same tab: what was typed is gone, and what is held is offered. */
function reload(where: StorageLike): void {
  resetRefused()
  useUi.setState({ toasts: [] })
  useDiagram.getState().open(opened.model)
  offerRefusedVersion(where)
}
/** Presses the message's action, if it has one, and closes it. */
function answer(): void {
  const [message] = offers()
  useUi.setState({ toasts: [] })
  message?.action?.run()
  message?.onDismiss?.()
}
const opened = stored('d1', 'Orders', [node('svc1', 'service')])
const theirs = { ...opened, name: 'Their name' }

let download: MockInstance<typeof files.downloadDiagram>

beforeEach(() => {
  vi.restoreAllMocks()
  download = vi.spyOn(files, 'downloadDiagram').mockImplementation(() => undefined)
  resetForTests()
  resetRefused()
  useUi.setState({ toasts: [] })
  useDiagrams.setState(createDiagramsState(), true)
  useDiagram.setState(createInitialState(), true)
  useDiagrams.getState().adopt({ id: 'd1', name: 'Orders', viewport: null, listing: [{ id: 'd1', name: 'Orders', savedAt: 1 }] })
  useDiagram.getState().open(opened.model)
  noteLoaded(savedWith([opened]))
})

it('offers the version at each load until the message is answered, and says when it was refused', () => {
  vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-25T10:00:00Z'))
  const where = tab()
  typed('Typed here')
  holdRefusedVersion(false, theirs, where)

  reload(where)
  reload(where)

  const when = new Date('2026-12-25T10:00:00Z').toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
  expect(offers().map((toast) => toast.message)).toEqual([`Your change to "Orders" from ${when} was not kept, because the diagram was saved in another tab.`])
  answer()
  expect(download).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ nodes: [expect.objectContaining({ name: 'Typed here' })] }), 'Orders')
  reload(where)
  expect(offers()).toEqual([])
})

it('keeps a version nobody answered when a later one is refused, and offers both, the newest first', () => {
  const where = tab()
  typed('First')
  holdRefusedVersion(false, theirs, where)
  reload(where)
  typed('Second')
  holdRefusedVersion(false, theirs, where)
  typed('Second, longer')
  holdRefusedVersion(false, theirs, where)
  // One page load holds one version: the later is the same work, further on.
  expect(held(where)).toEqual(['First', 'Second, longer'])

  reload(where)
  expect(offers()[0]?.detail).toContain('There is 1 more change like this.')
  answer()
  expect(offers()[0]?.detail).not.toContain('more change')
  answer()
  expect(offers()).toEqual([])
  expect(download.mock.calls.map(([drawn]) => drawn.nodes[0]?.name)).toEqual(['Second, longer', 'First'])
  expect(held(where)).toEqual([])
})

it('does not offer the version still on screen when an older message is answered', () => {
  const where = tab()
  typed('First')
  holdRefusedVersion(false, theirs, where)
  reload(where)
  typed('Second')
  holdRefusedVersion(false, theirs, where)

  answer()

  expect(offers()).toEqual([])
  expect(held(where)).toEqual(['Second'])
})

it('holds nothing when this tab changed nothing, or both tabs made the same change', () => {
  const where = tab()
  holdRefusedVersion(false, theirs, where)
  expect(held(where)).toEqual([])

  typed('Same')
  holdRefusedVersion(false, theirs, where)
  expect(held(where)).toEqual(['Same'])
  holdRefusedVersion(false, { ...opened, model: useDiagram.getState().model }, where)
  expect(held(where)).toEqual([])
})

it('says that the latest version was lost when it does not fit, and still offers the earlier ones', () => {
  const where = tab()
  typed('Fits')
  holdRefusedVersion(false, theirs, where)
  useDiagram.getState().updateBlock('svc1', { props: { note: 'y'.repeat(2_000_000) } })
  holdRefusedVersion(false, theirs, where)
  holdRefusedVersion(false, theirs, where)
  expect(held(where)).toEqual(['Fits', 'lost'])

  reload(where)
  expect(offers()[0]).toMatchObject({ detail: expect.stringContaining('did not fit') })
  expect(offers()[0]?.action).toBeUndefined()
  answer()
  expect(offers()[0]?.action?.label).toBe('Download it')
})

it.each([0, 1])('notes the loss when the tab\u2019s storage filled up after the page loaded, with %i held before, and removes nothing else', (before) => {
  const room = 4000
  const where = tab(room)
  if (before === 1) {
    typed('First')
    holdRefusedVersion(true, undefined, where)
  }
  reload(where)
  where.setItem('sruja:undo', 'x'.repeat(room - (where.getItem(REFUSED_VERSION_KEY)?.length ?? 0)))
  const undo = where.getItem('sruja:undo')
  useDiagrams.setState({ name: 'A long name '.repeat(20) })
  typed('Second')

  holdRefusedVersion(true, undefined, where)

  expect(where.getItem('sruja:undo')).toBe(undo)
  expect(held(where)).toEqual([...(before === 1 ? ['First'] : []), 'lost'])
})

it('reads the one version an older release held', () => {
  const where = tab()
  where.setItem(REFUSED_VERSION_KEY, JSON.stringify({ name: 'Orders', deleted: false, model: opened.model }))
  offerRefusedVersion(where)
  expect(offers()[0]?.message).toBe('Your change to "Orders" was not kept, because the diagram was saved in another tab.')
  answer()
  expect(held(where)).toEqual([])
})

it('offers nothing when what is held does not read, or the tab has no storage', () => {
  const where = tab()
  where.setItem(REFUSED_VERSION_KEY, '{not json')
  offerRefusedVersion(where)
  offerRefusedVersion(null)
  expect(() => holdRefusedVersion(false, theirs, null)).not.toThrow()
  expect(offers()).toEqual([])
})
