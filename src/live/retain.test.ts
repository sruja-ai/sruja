import { expect, it } from 'vitest'
import { emptyModel } from '../model/defaults.ts'
import { liveDrawing } from './drawing.ts'
import { retain } from './retain.ts'

it('retains a rename without replacing private links, child diagrams or the original draft', () => {
  const base = {
    ...emptyModel(), nodes: [{ id: 'a', type: 'service', name: 'Local', opens: 'child', props: {},
      externalLinks: [{ url: 'https://private.example/', label: 'Private' }] }],
    layout: { a: { x: 0, y: 0, w: 200, h: 80 } },
  }
  const live = liveDrawing(base)
  expect(JSON.stringify(live)).not.toContain('private.example')
  const result = retain(base, { ...live, nodes: [{ ...live.nodes[0]!, name: 'Shared' }] })
  expect(result.nodes[0]).toEqual({ ...base.nodes[0], name: 'Shared' })
  expect(base.nodes[0]!.name).toBe('Local')
})
