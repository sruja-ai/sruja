import { describe, expect, it } from 'vitest'
import { textWidth, wrapText, wrapWholeWords } from './text.ts'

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

  it('fits lines, broken words and the ellipsis to the measure it is given', () => {
    const wide = (text: string) => [...text].length * 10

    expect(wrapText('ЖЖЖЖЖ', 10, 30, 2, wide)).toEqual(['ЖЖЖ', 'ЖЖ'])
    expect(wrapText('ЖЖЖЖЖЖЖЖ', 10, 30, 2, wide)).toEqual(['ЖЖЖ', 'ЖЖ…'])
    expect(wrapText('Ж Ж Ж', 10, 30, 2, wide)).toEqual(['Ж Ж', 'Ж'])
  })
})

describe('wrapWholeWords', () => {
  it('keeps a text that fits on one line as it is, and breaks at the spaces only, as wrapText does', () => {
    expect(wrapWholeWords('orders', 13, 100, 3)).toEqual({ lines: ['orders'], whole: true })
    expect(wrapWholeWords('aa bb aa', ONE, 2.8, 3)).toEqual({ lines: ['aa bb', 'aa'], whole: true })
  })

  it('keeps a word too wide for a line whole on a line of its own, and says that the lines are not the whole of it', () => {
    // "aabb" is 2.42 wide and the line 1.5: "a…" fits it, and "aa…" does not.
    expect(wrapWholeWords('aabb aa', ONE, 1.5, 3)).toEqual({ lines: ['a…', 'aa'], whole: false })
  })

  it('keeps to a number of lines, with what is left out said by an ellipsis', () => {
    expect(wrapWholeWords('aaa bb', ONE, 2, 2)).toEqual({ lines: ['aaa', 'bb'], whole: true })
    expect(wrapWholeWords('aaa bb', ONE, 2, 1)).toEqual({ lines: ['aa…'], whole: false })
    // All the words on the lines allowed is the whole of it, though a line had to take two.
    expect(wrapWholeWords('aa aa aa', ONE, 2.9, 2)).toEqual({ lines: ['aa aa', 'aa'], whole: true })
  })

  it('gives nothing for a text of spaces', () => {
    expect(wrapWholeWords('   ', 13, 100, 3)).toEqual({ lines: [], whole: true })
  })
})
