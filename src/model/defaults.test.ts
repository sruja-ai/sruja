import { describe, expect, it } from 'vitest'
import { edge, model, node } from '../testing/fixtures.ts'
import { emptyModel, isBlank } from './defaults.ts'

describe('a canvas with nothing drawn in it', () => {
  it('says nothing for the empty model', () => {
    expect(isBlank(emptyModel())).toBe(true)
  })

  it('says nothing while only groups stand, for the frame of a new inside', () => {
    expect(isBlank(model([node('frame', 'group')]))).toBe(true)
    expect(isBlank(model([node('frame', 'group'), node('api', 'service')]))).toBe(false)
  })

  it('says something once anything is drawn: a block, a connection, a flow, a comment', () => {
    expect(isBlank(model([node('api', 'service')]))).toBe(false)
    expect(isBlank(model([node('a', 'group'), node('b', 'group')], [edge('a', 'b')]))).toBe(false)
    const withFlow = model([node('a', 'group'), node('b', 'group')])
    withFlow.flows = [{ id: 'f1', name: 'The way', steps: [] }]
    expect(isBlank(withFlow)).toBe(false)
    const withComment = model([node('a', 'group')])
    withComment.comments = [{ id: 'c1', target: 'a', author: 'Someone', text: 'Why here?', at: '2026-12-16T09:00:00.000Z' }]
    expect(isBlank(withComment)).toBe(false)
  })
})
