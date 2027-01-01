import { describe, expect, it } from 'vitest'
import { frameOf } from '../model/playback.ts'
import type { Flow, ModelEdge } from '../model/types.ts'
import { edge, model, node } from '../testing/fixtures.ts'
import { usePresentFocus, focusedViewOf } from './presentFocus.ts'

/*
 * A step of a talk asks for part of the diagram: what it lights, what it shows out of action, and the
 * groups that hold them. The focused view is the part the canvas keeps on show while a step plays,
 * with the rest of the architecture off the canvas until the talk asks for it back.
 */

/** A talk on one step that lights the API alone. */
const talk: Flow = {
  id: 'f1',
  name: 'Place an order',
  steps: [{ id: 's1', type: 'process', caption: 'The customer places an order.', nodes: ['api'] }],
}

describe('what a step of a talk keeps on the canvas', () => {
  it('keeps what the step lights and the group that holds it, and nothing else', () => {
    const inside = { ...node('api', 'service'), parent: 'frame' }
    const group = node('frame', 'group')
    const elsewhere = node('mail', 'worker')
    const drawing = model([group, inside, elsewhere])

    expect(focusedViewOf(drawing, frameOf(drawing, talk, 0))?.blocks).toEqual(new Set(['api', 'frame']))
  })

  it('keeps a block the step shows out of action, and its groups', () => {
    const outage: Flow = { ...talk, steps: [{ id: 's1', type: 'process', caption: 'The database is down.', failedNodes: ['db'] }] }
    const drawing = model([node('api', 'service'), node('db', 'database')])

    expect(focusedViewOf(drawing, frameOf(drawing, outage, 0))?.blocks).toEqual(new Set(['db']))
  })

  it('walks every group up to the outermost, so no block is drawn without its frames', () => {
    const inner = { ...node('api', 'service'), parent: 'zone' }
    const zone = { ...node('zone', 'group'), parent: 'region' }
    const region = node('region', 'group')
    const drawing = model([region, zone, inner])

    expect(focusedViewOf(drawing, frameOf(drawing, talk, 0))?.blocks).toEqual(new Set(['api', 'zone', 'region']))
  })

  it('keeps the connections between kept blocks, and drops the rest', () => {
    const pair: Flow = { ...talk, steps: [{ ...talk.steps[0]!, nodes: ['api', 'gateway'] }] }
    const links: ModelEdge[] = [edge('api', 'gateway'), edge('api', 'mail')]
    const drawing = model([node('api', 'service'), node('gateway', 'service'), node('mail', 'worker')], links)

    expect(focusedViewOf(drawing, frameOf(drawing, pair, 0))?.links).toEqual(new Set(['api->gateway']))
  })

  it('keeps the connection the dot travels along, whose ends the step lights anyway', () => {
    const save: Flow = { ...talk, steps: [{ id: 's1', type: 'message', caption: 'Save the order', edge: 'api->db' }] }
    const drawing = model([node('api', 'service'), node('db', 'database')], [edge('api', 'db')])

    expect(focusedViewOf(drawing, frameOf(drawing, save, 0))).toEqual({ blocks: new Set(['api', 'db']), links: new Set(['api->db']) })
  })

  it('keeps nothing, so the whole diagram is shown, when a step lights nothing here', () => {
    const quiet: Flow = { ...talk, steps: [{ id: 's1', type: 'note', caption: 'A word said over the drawing.' }] }
    const drawing = model([node('api', 'service')])

    expect(focusedViewOf(drawing, frameOf(drawing, quiet, 0))).toBeNull()
  })

  it('keeps nothing for a frame that shows the whole diagram, so nothing is taken off the canvas', () => {
    const drawing = model([node('api', 'service'), node('mail', 'worker')])

    // Past the last step the whole diagram is shown, and so at the talk's end.
    expect(focusedViewOf(drawing, frameOf(drawing, talk, 5))).toBeNull()
  })
})

describe('the presenter’s way to show the whole architecture', () => {
  it('starts focused, so a talk opens on its steps alone', () => {
    expect(usePresentFocus.getState().full).toBe(false)
  })

  it('keeps the choice the presenter made, and takes it back', () => {
    usePresentFocus.getState().showFull(true)
    expect(usePresentFocus.getState().full).toBe(true)
    usePresentFocus.getState().showFull(false)
    expect(usePresentFocus.getState().full).toBe(false)
  })
})
