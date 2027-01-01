import { describe, expect, it } from 'vitest'
import { emptyModel } from '../model/defaults.ts'
import { draftRevision } from '../io/proposedChange.ts'
import { encodePlan } from '../io/planBundle.ts'
import { appendPlanBlock, connectPlanBlocks } from './planDrawingChanges.ts'

describe('account diagram edits', () => {
  it('reserves the other diagram’s block ids so separate additions do not look like a rename', () => {
    const target = appendPlanBlock(emptyModel(), 'service')
    const current = appendPlanBlock(emptyModel(), 'service', target.model)
    expect(current.id).not.toBe(target.id)
    expect(current.model.nodes[0]!.id).toBe(current.id)
    expect(Object.keys(current.model.layout)).toEqual([current.id])
  })

  it('adds blocks and connections without inventing settings or changing the saved drawing', async () => {
    const first = appendPlanBlock(emptyModel(), 'service')
    const next = appendPlanBlock(first.model, 'database')
    expect(first.model.nodes).toHaveLength(1)
    expect(next.model.layout[next.id]!.y).toBeGreaterThan(first.model.layout[first.id]!.y)
    const model = connectPlanBlocks(next.model, first.id, next.id)
    expect(model.nodes.every(node => Object.keys(node.props).length === 0)).toBe(true)
    expect(model.edges).toMatchObject([{ from: first.id, to: next.id, props: {} }])
    expect(connectPlanBlocks(model, first.id, next.id)).toBe(model)
    expect(connectPlanBlocks(model, next.id, next.id)).toBe(model)
    await expect(encodePlan({
      current: { name: 'Current', model: first.model }, target: { name: 'Target', model },
      history: [{ id: 'edit', at: 1000, items: [], current: await draftRevision(first.model), target: await draftRevision(model) }],
    })).resolves.toBeTruthy()
  })
})

it('reserves orphan comment targets for new account blocks and connections', () => {
  const first = appendPlanBlock(emptyModel(), 'service')
  const orphan = { id: 'c', author: 'Reviewer', target: first.id, text: 'Wait', at: 'today' }
  expect(appendPlanBlock({ ...emptyModel(), comments: [orphan] }, 'service').id).not.toBe(first.id)
  const next = appendPlanBlock(first.model, 'database')
  const original = connectPlanBlocks(next.model, first.id, next.id).edges[0]!
  const comments = [{ ...orphan, target: 'question:' + original.id }]
  const changed = connectPlanBlocks({ ...next.model, comments }, next.id, first.id)
  expect(changed.edges[0]!.id).not.toBe(original.id)
  expect(changed.comments).toEqual(comments)
})
