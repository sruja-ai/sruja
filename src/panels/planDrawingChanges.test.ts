import { describe, expect, it } from 'vitest'
import { emptyModel } from '../model/defaults.ts'
import { draftRevision } from '../io/proposedChange.ts'
import { encodePlan } from '../io/planBundle.ts'
import { appendPlanBlock, connectPlanBlocks } from './planDrawingChanges.ts'

describe('account diagram edits', () => {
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
