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
