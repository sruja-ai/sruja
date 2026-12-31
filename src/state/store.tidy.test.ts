import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createInitialState, useDiagram } from './store.ts'
import { useUi } from './ui.ts'
import { edge, model, node } from '../testing/fixtures.ts'
import type { Model } from '../model/types.ts'

// The layout library is stood in for, so the test can hold it mid-run and make an edit while it runs.
const mockTidyCalls: { model: Model; resolve: (tidied: Model) => void }[] = []
vi.mock('../model/tidy.ts', () => ({
  tidyDiagram: (given: Model) =>
    new Promise<Model>((resolve) => {
      mockTidyCalls.push({ model: given, resolve })
    }),
}))

/**
 * The tidy is one undo step, and nothing edited while the layout library runs is lost (spec 09):
 * the places it worked out are laid over the drawing as it is by then, not over the drawing as it
 * was when Tidy was pressed.
 */

describe('tidying while the drawing is being edited', () => {
  beforeEach(() => {
    mockTidyCalls.length = 0
    vi.restoreAllMocks()
    useDiagram.setState(createInitialState(), true)
    useDiagram.setState({ model: model([node('web', 'client'), node('api', 'service'), node('db', 'database')], [edge('web', 'api'), edge('api', 'db')]) })
    useUi.setState({ toasts: [] })
  })

  it('ignores an old layout after opening a drawing with the same block id', async () => {
    const orders = model([{ ...node('svc1', 'service'), name: 'Orders' }])
    const ledger = model([{ ...node('svc1', 'service'), name: 'Ledger' }])
    useDiagram.getState().openReady(orders)
    const running = useDiagram.getState().tidy('right')
    useDiagram.getState().openReady(ledger)
    const history = useDiagram.getState().history

    mockTidyCalls[0]!.resolve({ ...orders, layout: { svc1: { x: 80, y: 120, w: 200, h: 64 } } })
    await running

    expect(useDiagram.getState().model).toBe(ledger)
    expect(useDiagram.getState().history).toBe(history)
  })

  it('preserves a selected resize and an unselected move while applying the other positions in one step', async () => {
    const running = useDiagram.getState().tidy('down', ['web', 'api'])
    useDiagram.getState().gestureResize('web', { w: 300, h: 140 })
    useDiagram.getState().gestureMove([{ id: 'db', x: 720, y: 160 }])
    useDiagram.getState().endGesture()
    const edited = useDiagram.getState().model

    const tidied = structuredClone(mockTidyCalls[0]!.model)
    tidied.layout.web!.x = 120
    tidied.layout.api!.y = 300
    mockTidyCalls[0]!.resolve(tidied)
    await running

    expect(useDiagram.getState().model.layout).toEqual({ ...edited.layout, api: tidied.layout.api })
    useDiagram.getState().undo()
    expect(useDiagram.getState().model).toBe(edited)
  })

  function nestedDrawing() {
    const drawing = model([
      node('outer', 'group'),
      { ...node('inner', 'group'), parent: 'outer' },
      { ...node('a', 'service'), parent: 'inner' },
      { ...node('b', 'service'), parent: 'inner' },
      { ...node('c', 'database'), parent: 'outer' },
    ], [edge('a', 'b'), edge('a', 'c')])
    drawing.layout = {
      outer: { x: 0, y: 0, w: 700, h: 500 },
      inner: { x: 40, y: 60, w: 400, h: 300 },
      a: { x: 24, y: 60, w: 200, h: 64 },
      b: { x: 24, y: 200, w: 200, h: 64 },
      c: { x: 80, y: 380, w: 200, h: 64 },
    }
    return drawing
  }

  it.each(['move', 'resize', 'lock', 'ungroup'])('keeps nested groups together after a %s during layout', async edit => {
    const drawing = nestedDrawing()
    useDiagram.getState().openReady(drawing)
    const running = useDiagram.getState().tidy('right')
    const state = useDiagram.getState()
    if (edit === 'move') state.gestureMove([{ id: 'b', x: 40, y: 200 }])
    if (edit === 'resize') state.gestureResize('b', { w: 240, h: 80 })
    if (edit === 'lock') state.setLocked(['outer'], true)
    if (edit === 'ungroup') state.ungroup(['inner'])
    state.endGesture()
    const { model: edited, history } = useDiagram.getState()
    const { tidyDiagram } = await vi.importActual<typeof import('../model/tidy.ts')>('../model/tidy.ts')
    mockTidyCalls[0]!.resolve(await tidyDiagram(drawing, 'right'))
    await running

    expect(useDiagram.getState().model).toBe(edited)
    expect(useDiagram.getState().history).toBe(history)
  })

  it('still lays out a nested group after a member is renamed', async () => {
    const drawing = nestedDrawing()
    useDiagram.getState().openReady(drawing)
    const running = useDiagram.getState().tidy('right')
    useDiagram.getState().updateBlock('b', { name: 'Orders' })
    const { tidyDiagram } = await vi.importActual<typeof import('../model/tidy.ts')>('../model/tidy.ts')
    const tidied = await tidyDiagram(drawing, 'right')
    mockTidyCalls[0]!.resolve(tidied)
    await running

    expect(useDiagram.getState().model.layout).toEqual(tidied.layout)
    expect(useDiagram.getState().model.nodes.find(n => n.id === 'b')?.name).toBe('Orders')
  })

  it('ignores an older request when Tidy is run again on the same drawing', async () => {
    const first = useDiagram.getState().tidy('right')
    const second = useDiagram.getState().tidy('down')
    const original = useDiagram.getState().model
    const previous = structuredClone(original)
    previous.layout.api!.x = 30
    mockTidyCalls[0]!.resolve(previous)
    await first
    expect(useDiagram.getState().model).toBe(original)

    const latest = structuredClone(original)
    latest.layout.api!.y = 80
    mockTidyCalls[1]!.resolve(latest)
    await second
    expect(useDiagram.getState().model).toEqual(latest)
    expect(useDiagram.getState().history.past).toHaveLength(1)
  })

  it('lays the places it worked out over the drawing as it is now, keeping what was edited meanwhile', async () => {
    const running = useDiagram.getState().tidy('right')
    expect(mockTidyCalls).toHaveLength(1)

    // While the library runs, someone renames a block and adds another one.
    useDiagram.getState().updateBlock('api', { name: 'Orders API' })
    useDiagram.getState().addBlock('cache', { x: 640, y: 320 })

    // The layout comes back, laid out from the drawing as it was — the new block was never in it.
    const tidied = structuredClone(mockTidyCalls[0]!.model)
    tidied.layout = { ...tidied.layout, api: { x: 0, y: 0, w: 200, h: 64 } }
    mockTidyCalls[0]!.resolve(tidied)
    await running

    const after = useDiagram.getState().model
    expect(after.nodes.find((n) => n.id === 'api')?.name).toBe('Orders API')
    // The block added while the library ran is still there, where it was dropped.
    const added = after.nodes.find((n) => n.type === 'cache')
    expect(added, 'the added block').toBeDefined()
    expect(after.layout[added!.id]).toEqual({ x: 640, y: 320, w: expect.any(Number), h: expect.any(Number) })
    // The places the tidy worked out are still laid in.
    expect(after.layout.api).toEqual({ x: 0, y: 0, w: 200, h: 64 })
  })

  it('leaves no position behind for a block taken away while the library ran', async () => {
    const running = useDiagram.getState().tidy('right')
    expect(mockTidyCalls).toHaveLength(1)

    // While the library runs, someone takes the database away.
    useDiagram.getState().removeElements(['db'], [])

    const tidied = structuredClone(mockTidyCalls[0]!.model)
    mockTidyCalls[0]!.resolve(tidied)
    await running

    const after = useDiagram.getState().model
    expect(after.nodes.find((n) => n.id === 'db')).toBeUndefined()
    expect('db' in after.layout).toBe(false)
  })

  it('says so when the layout could not be made, and leaves the drawing alone', async () => {
    const before = useDiagram.getState().model
    const running = useDiagram.getState().tidy('right')
    // The layout answers by settling into a rejection: awaiting it then throws, as a real failure would.
    mockTidyCalls[0]!.resolve(Promise.reject(new Error('the library did not come')) as unknown as Model)
    await running

    expect(useDiagram.getState().model).toBe(before)
    expect(useUi.getState().toasts.some((toast) => toast.tone === 'error')).toBe(true)
  })
})
