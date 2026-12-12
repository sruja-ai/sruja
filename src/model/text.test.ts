import { describe, expect, it } from 'vitest'
import { textWidth, wrapText } from './text.ts'

// At a size of 1, a width is in thousandths of the size: "a" is 575, "b" 635, a space 280 and the separator 300 wide.
const ONE = 1

describe('textWidth', () => {
  it('is wider for more letters, and grows with the size', () => {
    expect(textWidth('aaa', ONE)).toBeCloseTo(1.725, 3)
    expect(textWidth('aaa', 10)).toBeCloseTo(17.25, 2)
    expect(textWidth('aaa', ONE)).toBeLessThan(textWidth('aaa ', ONE))
  })

  it('measures an emoji or a letter from East Asia as a square, and several marks as one', () => {
    expect(textWidth('日', ONE)).toBe(1)
    expect(textWidth('👍', ONE)).toBe(1)
    expect(textWidth('👍🏽', ONE)).toBe(1)
  })
})

describe('wrapText', () => {
  it('keeps a text that fits on one line as it is', () => {
    expect(wrapText('orders', 13, 100)).toEqual(['orders'])
  })

  it('breaks at the spaces, with as many words on a line as fit', () => {
    expect(wrapText('aa bb aa', ONE, 2.8)).toEqual(['aa bb', 'aa'])
  })

  it('breaks a word too long for a line where it stops fitting', () => {
    expect(wrapText('aabb aa', ONE, 1.2)).toEqual(['aa', 'b', 'b', 'aa'])
  })

  it('drops the separator where a line breaks, so that no line ends or starts with a bare dot', () => {
    expect(wrapText('aa · bb', ONE, 4)).toEqual(['aa · bb'])
    expect(wrapText('aa · bb', ONE, 2)).toEqual(['aa', 'bb'])
  })

  it('keeps to a number of lines, the last of them ending with an ellipsis', () => {
    expect(wrapText('aaa bb', ONE, 2, 2)).toEqual(['aaa', 'bb'])
    expect(wrapText('aaa bb', ONE, 2, 1)).toEqual(['aa…'])
  })

  it('gives nothing for a text of spaces', () => {
    expect(wrapText('   ', 13, 100)).toEqual([])
  })
})
