import type { PropField } from '../packs/types.ts'

export type NumberField = Extract<PropField, { type: 'number' }>

/** What is wrong with the text typed into a number field, in a sentence. Null when it can be saved. */
export function numberProblem(text: string, field: NumberField): string | null {
  const trimmed = text.trim()
  if (trimmed === '') return field.nullable ? null : 'Enter a number.'

  const number = Number(trimmed)
  if (!Number.isFinite(number)) return 'Enter a number.'
  if (field.step === 1 && !Number.isInteger(number)) return 'Enter a whole number.'
  if (field.min !== undefined && number < field.min) return `Use ${field.min} or more.`
  if (field.max !== undefined && number > field.max) return `Use ${field.max} or less.`
  return null
}
