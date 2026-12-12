import { describe, expect, it } from 'vitest'
import { selectionTitle } from './selection.ts'

describe('selectionTitle', () => {
  it('counts blocks and connections in words', () => {
    expect(selectionTitle(3, 5)).toBe('3 blocks and 5 connections selected')
    expect(selectionTitle(1, 1)).toBe('1 block and 1 connection selected')
  })

  it('leaves out what is not selected', () => {
    expect(selectionTitle(2, 0)).toBe('2 blocks selected')
    expect(selectionTitle(0, 2)).toBe('2 connections selected')
  })

  it('says so when nothing is selected', () => {
    expect(selectionTitle(0, 0)).toBe('Nothing selected')
  })
})
