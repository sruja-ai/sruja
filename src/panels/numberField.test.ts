import { describe, expect, it } from 'vitest'
import type { PropField } from '../packs/types.ts'
import { numberProblem } from './numberField.ts'

const field: Extract<PropField, { type: 'number' }> = { key: 'replicas', label: 'Replicas', type: 'number', min: 1 }
const free: Extract<PropField, { type: 'number' }> = { key: 'timeoutMs', label: 'Timeout (ms)', type: 'number', min: 0, nullable: true }

describe('numberProblem', () => {
  it('has nothing to say about a number the field takes', () => {
    expect(numberProblem('3', field)).toBeNull()
    expect(numberProblem(' 250 ', free)).toBeNull()
    expect(numberProblem('', free)).toBeNull()
  })

  it('asks for a number when the text is not one', () => {
    expect(numberProblem('three', field)).toBe('Enter a number.')
    expect(numberProblem('', field)).toBe('Enter a number.')
  })

  it('rejects fractions for fields that store integers', () => {
    expect(numberProblem('1.5', { ...field, step: 1 })).toBe('Enter a whole number.')
    expect(numberProblem('1.5', { ...field, step: 0.5 })).toBeNull()
  })

  it('says where the limit is', () => {
    expect(numberProblem('0', field)).toBe('Use 1 or more.')
    expect(numberProblem('500', { ...free, max: 300 })).toBe('Use 300 or less.')
  })
})
