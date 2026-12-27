import { describe, expect, it } from 'vitest'
import { isJsonValue } from './guards.ts'

/** A value nested `levels` arrays deep, with a string at the bottom. */
function nested(levels: number): unknown {
  let value: unknown = 'leaf'
  for (let at = 0; at < levels; at++) value = [value]
  return value
}

describe('JSON values', () => {
  it('a value nested deeper than 64 is not a JSON value, and one at 64 still is', () => {
    expect(isJsonValue(nested(65))).toBe(false)
    expect(isJsonValue(nested(64))).toBe(true)
  })
})
