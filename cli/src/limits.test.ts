import { describe, expect, it } from 'vitest'
import { MAX_BLOCKS, MAX_CONNECTIONS, MAX_DEPTH, MAX_OPERATIONS, MAX_STRING_CHARS, shapeProblems } from './limits.ts'

/** A value nested `depth` objects deep, with a string at the bottom. */
const nested = (depth: number): unknown => (depth === 0 ? 'leaf' : { next: nested(depth - 1) })

const filled = (count: number) => Array.from({ length: count }, () => ({}))

describe('the shape limits of headless input', () => {
  it('says nothing about an ordinary diagram', () => {
    expect(shapeProblems({ version: 1, nodes: [{ id: 'a', type: 'service', name: 'A', props: { instances: 2 } }], edges: [] })).toEqual([])
  })

  it('keeps a multiline note, with its tabs and line breaks', () => {
    expect(shapeProblems({ nodes: [{ id: 'a', notes: 'First line\n\tSecond line\r\nThird' }] })).toEqual([])
  })

  it('refuses a control character, naming the field', () => {
    expect(shapeProblems({ nodes: [{ id: 'a', name: 'bell\u0007' }] })).toEqual(['nodes[0].name: holds a control character a diagram may not have'])
    expect(shapeProblems({ nodes: [{ id: 'a', name: 'del\u007f' }] })).toHaveLength(1)
  })

  it('refuses a lone surrogate, which is not text', () => {
    expect(shapeProblems({ name: 'half \ud800 a pair' })).toEqual(['name: holds a lone surrogate, which is not text'])
    expect(shapeProblems({ name: 'a pair \ud83d\ude00' })).toEqual([])
  })

  it('allows a string at the length limit and refuses one character more', () => {
    expect(shapeProblems({ notes: 'x'.repeat(MAX_STRING_CHARS) })).toEqual([])
    expect(shapeProblems({ notes: 'x'.repeat(MAX_STRING_CHARS + 1) })).toEqual([`notes: is ${MAX_STRING_CHARS + 1} characters, over the ${MAX_STRING_CHARS}-character limit`])
  })

  it('allows a value at the depth limit and refuses one level more', () => {
    expect(shapeProblems(nested(MAX_DEPTH))).toEqual([])
    const tooDeep = shapeProblems(nested(MAX_DEPTH + 1))
    expect(tooDeep).toHaveLength(1)
    expect(tooDeep[0]).toMatch(new RegExp(`: is nested deeper than ${MAX_DEPTH} levels$`))
  })

  it('bounds the entities of one diagram', () => {
    expect(shapeProblems({ nodes: filled(MAX_BLOCKS), edges: filled(MAX_CONNECTIONS) })).toEqual([])
    expect(shapeProblems({ nodes: filled(MAX_BLOCKS + 1) })).toEqual([`nodes: ${MAX_BLOCKS + 1} blocks, over the ${MAX_BLOCKS}-block limit`])
    expect(shapeProblems({ edges: filled(MAX_CONNECTIONS + 1) })).toEqual([`edges: ${MAX_CONNECTIONS + 1} connections, over the ${MAX_CONNECTIONS}-connection limit`])
  })

  it('bounds the operations of one patch', () => {
    expect(shapeProblems({ patchVersion: 1, operations: filled(MAX_OPERATIONS + 1) })).toEqual([
      `operations: ${MAX_OPERATIONS + 1} operations, over the ${MAX_OPERATIONS}-operation limit`,
    ])
  })

  it('says at most ten reasons, however much is wrong', () => {
    const bad = Array.from({ length: 30 }, () => ({ name: '\u0000' }))
    expect(shapeProblems({ nodes: bad })).toHaveLength(10)
  })
})
