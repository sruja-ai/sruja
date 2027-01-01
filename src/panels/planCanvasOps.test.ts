import { describe, expect, it } from 'vitest'
import { decodePlan, encodePlan } from '../io/planBundle.ts'
import { draftRevision } from '../io/proposedChange.ts'
import { emptyModel } from '../model/defaults.ts'
import { absoluteOf } from '../model/groups.ts'
import { updateBlock } from '../model/ops.ts'
import { canvasAdd, canvasConnect, canvasMove, canvasRemove, canvasResize } from './planCanvasOps.ts'

function grouped() {
  const other = emptyModel()
  const group = canvasAdd(emptyModel(), other, 'group', { x: -300, y: 250 })
  const large = canvasResize(group.model, group.id, 700, 600)
  const child = canvasAdd(large, other, 'service', { x: -210, y: 300 })
  return { model: child.model, child: child.id, group: group.id }
}

describe('account plan canvas operations', () => {
  it('converts world positions to group offsets and keeps drag previews separate from drop', () => {
    const { model, child, group } = grouped()
    expect(model.layout[child]).toMatchObject({ x: 90, y: 50 })
    const point = { id: child, x: 600, y: 800 }
    const preview = canvasMove(model, [point], false)
    expect(preview.nodes.find(n => n.id === child)?.parent).toBe(group)
    const moved = canvasMove(preview, [point])
    expect(moved.nodes.find(n => n.id === child)?.parent).toBeUndefined()
    expect(moved.layout[child]).toMatchObject({ x: 600, y: 800 })
    const restored = canvasMove(moved, [{ id: child, x: -200, y: 310 }])
    expect(restored.nodes.find(n => n.id === child)?.parent).toBe(group)
    expect(restored.layout[child]).toMatchObject({ x: 100, y: 60 })
  })

  it('applies one movement to a selected group and its children, releasing contents on group deletion', () => {
    const { model, child, group } = grouped()
    const moved = canvasMove(model, [{ id: child, x: 490, y: 500 }, { id: group, x: 400, y: 450 }])
    expect(moved.layout[child]).toEqual(model.layout[child])
    expect(absoluteOf(moved, child)).toEqual({ x: 490, y: 500 })
    const released = canvasRemove(moved, [group], [])
    expect(released.nodes.map(n => n.id)).toEqual([child])
    expect(released.nodes[0]?.parent).toBeUndefined()
    expect(absoluteOf(released, child)).toEqual({ x: 490, y: 500 })
  })

  it('round-trips groups with fractional canvas positions without supplying missing settings', async () => {
    const { model, group } = grouped()
    const target = canvasMove(model, [{ id: group, x: -17.375, y: 29.125 }])
    expect(target.nodes.every(node => !Object.keys(node.props).length)).toBe(true)
    await expect(encodePlan({
      current: { name: 'Current', model }, target: { name: 'Target', model: target },
      history: [{ id: 'revision', at: 10, items: [], current: await draftRevision(model), target: await draftRevision(target) }],
    })).resolves.toBeTruthy()
  })

  it('ignores locked, nonexistent and invalid changes', () => {
    const { model, child } = grouped()
    const locked = updateBlock(model, child, { locked: true })
    expect(canvasMove(locked, [{ id: child, x: 1, y: 2 }])).toBe(locked)
    expect(canvasResize(locked, child, 200, 100)).toBe(locked)
    expect(canvasRemove(locked, [child], [])).toBe(locked)
    expect(canvasResize(model, child, 150, -1)).toBe(model)
    expect(canvasMove(model, [{ id: child, x: NaN, y: 4 }])).toBe(model)
    expect(canvasResize(model, 'absent', 200, 100)).toBe(model)
  })

  it('reserves ids on both sides and preserves evidence and manual routing through the account format', async () => {
    const first = canvasAdd(emptyModel(), emptyModel(), 'service', { x: 0, y: 0 })
    const second = canvasAdd(first.model, emptyModel(), 'database', { x: 500, y: 0 })
    const other = canvasConnect(second.model, emptyModel(), first.id, second.id)
    const linked = canvasConnect(second.model, other, first.id, second.id)
    const edge = linked.edges[0]!
    expect(edge.id).not.toBe(other.edges[0]!.id)
    expect(edge.props).toEqual({})
    expect(canvasConnect(linked, other, first.id, second.id)).toBe(linked)
    expect(canvasConnect(linked, other, first.id, first.id)).toBe(linked)
    const evidence = { '': { origin: 'inferred' as const, confirmedBy: 'Reviewer' } }
    const routed = {
      ...linked,
      nodes: linked.nodes.map(node => ({ ...node, evidence })),
      edgeLayout: { [edge.id]: { waypoints: [{ x: 250, y: 40 }] } },
    }
    const moved = canvasMove(routed, [{ id: first.id, x: 20, y: 10 }, { id: second.id, x: 520, y: 10 }])
    expect(moved.edgeLayout?.[edge.id]?.waypoints).toEqual([{ x: 270, y: 50 }])
    const edited = canvasAdd(moved, other, 'service', { x: 500, y: 500 })
    expect(edited.id).not.toBe(first.id)
    const target = canvasResize(edited.model, first.id, 300, 150)
    const text = await encodePlan({
      current: { name: 'Current', model: other }, target: { name: 'Target', model: target },
      history: [{ id: 'revision', at: 10, items: [], current: await draftRevision(other), target: await draftRevision(target) }],
    })
    const restored = (await decodePlan(text)).target.model
    expect(restored).toEqual(target)
    expect(restored.nodes[0]?.evidence).toEqual(evidence)
    expect(restored.layout[first.id]).toEqual({ x: 20, y: 10, w: 300, h: 150 })
    expect(canvasRemove(restored, [], [edge.id]).edges).toEqual([])
    const removed = canvasRemove(restored, [first.id], [])
    expect(removed.edges).toEqual([])
    expect(removed.edgeLayout).toBeUndefined()
  })
})
