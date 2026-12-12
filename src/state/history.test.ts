import { describe, expect, it } from 'vitest'
import { model, node } from '../testing/fixtures.ts'
import { HISTORY_LIMIT, emptyHistory, record, redo, undo } from './history.ts'

const first = model([node('a', 'service')])
const second = model([node('a', 'service'), node('b', 'service')])
const third = model([node('a', 'service'), node('b', 'service'), node('c', 'service')])

describe('history', () => {
  it('starts with nothing to undo or redo', () => {
    expect(emptyHistory()).toEqual({ past: [], future: [] })
    expect(undo(emptyHistory(), first)).toBeUndefined()
    expect(redo(emptyHistory(), first)).toBeUndefined()
  })

  it('undoes to the model that came before, and redoes back', () => {
    const history = record(emptyHistory(), first)

    const undone = undo(history, second)
    expect(undone?.model).toBe(first)
    expect(undone?.history).toEqual({ past: [], future: [second] })

    const redone = redo(undone!.history, undone!.model)
    expect(redone?.model).toBe(second)
    expect(redone?.history).toEqual({ past: [first], future: [] })
  })

  it('walks back several steps in order', () => {
    const history = record(record(record(emptyHistory(), first), second), third)

    const one = undo(history, model([node('d', 'service')]))!
    const two = undo(one.history, one.model)!

    expect([one.model, two.model]).toEqual([third, second])
    expect(two.history.past).toEqual([first])
  })

  it('forgets the redo path once something new changes', () => {
    const undone = undo(record(emptyHistory(), first), second)!

    // `first` is back on screen; replacing it with anything else ends the chance to redo `second`.
    expect(record(undone.history, undone.model)).toEqual({ past: [first], future: [] })
  })

  it('keeps only the most recent 100 steps', () => {
    expect(HISTORY_LIMIT).toBe(100)

    let history = emptyHistory()
    for (let i = 0; i < HISTORY_LIMIT + 50; i++) history = record(history, first)

    expect(history.past).toHaveLength(HISTORY_LIMIT)
  })
})
