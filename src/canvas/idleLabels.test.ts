import { describe, expect, it } from 'vitest'
import { connectionBoxes, placeIdleLabels } from './idleLabels.ts'
import type { FloatingLabelTarget, ScreenRect } from './floatingLabels.ts'

describe('automatic names at low zoom', () => {
  const frame = { x: 6, y: 6, w: 378, h: 588 }
  const service: FloatingLabelTarget = {
    id: 'api', text: 'Orders API', rect: { x: 180, y: 200, w: 40, h: 12 },
    labelW: 90, labelH: 20, primary: false,
  }
  const above = { x: 155, y: 174, w: 90, h: 20 }
  const below = { ...above, y: 218 }
  const place = (obstacles: ScreenRect[], groups: ScreenRect[] = []) =>
    placeIdleLabels([service], [service.rect, ...obstacles], groups, frame).map((label) => label.placed)

  it('leaves room inside a bend and avoids the actual stroke after a pan and zoom', () => {
    expect(place(connectionBoxes('M0 0L0 800L900 800', 0.25, 90, 100))).toEqual([above])
    expect(place(connectionBoxes('M0 0L0 800L900 800', 0.25, 200, 0))).toEqual([below])
    expect(place(connectionBoxes('M800 800L0 0', 0.25, 100, 50))).toEqual([below])
  })

  it('keeps names clear of badges and connections, including a vertical path of zero width', () => {
    expect(place([])).toEqual([above])
    expect(place([{ x: 208, y: 187, w: 12, h: 12 }])).toEqual([below])
    expect(place([{ x: 200, y: 100, w: 0, h: 100 }])).toEqual([below])
  })

  it('leaves a crowded block unnamed instead of covering a neighbour or jumping to a distant row', () => {
    const left = { x: 100, y: 200, w: 40, h: 20 }
    const right = { ...left, x: 260 }
    expect(place([above, below, left, right])).toEqual([])
  })

  it('keeps a name inside its own group and out of neighbouring groups', () => {
    expect(place([], [{ x: 100, y: 198, w: 200, h: 100 }])).toEqual([below])
    expect(place([], [{ x: 100, y: 100, w: 200, h: 90 }])).toEqual([below])
  })

  it('gives adjacent names distinct space without moving either block', () => {
    const next = { ...service, id: 'db', text: 'Orders DB', rect: { ...service.rect, x: 240 } }
    const labels = placeIdleLabels([service, next], [service.rect, next.rect], [], frame)
    expect(labels.map((label) => label.placed)).toEqual([above, { ...below, x: 215 }])
  })

  it('skips names wider than the view and avoids an ambiguous offset at its edge', () => {
    const edge = { ...service, rect: { ...service.rect, x: 6, w: 20 } }
    const long = { ...service, labelW: 400 }
    const labels = placeIdleLabels([long, edge], [edge.rect], [], frame)
    expect(labels.map((label) => label.placed)).toEqual([{ x: 32, y: 196, w: 90, h: 20 }])
  })
})
