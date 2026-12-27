import { isNumber, isRecord } from '../../model/guards.ts'
import type { JsonValue } from '../../model/types.ts'

export type ResourceFileResult<T> = { ok: true; value: T } | { ok: false; errors: string[] }

export { MAX_RESOURCE_FILE_BYTES } from '../fileSize.ts'
export const MAX_ATTRIBUTE_NAME = 128
export const MAX_VALUE_TEXT = 4096
const MAX_VALUE_DEPTH = 12
const MAX_VALUE_ITEMS = 128

/** Reads JSON without exposing the excerpt that a parsing exception can include. */
export function parseResourceText<T>(text: string, parse: (input: unknown) => ResourceFileResult<T>): ResourceFileResult<T> {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return { ok: false, errors: ['is not JSON'] }
  }
  return parse(parsed)
}

/** Checks the version before applying the rest of the format. The input version is never echoed. */
export function versionProblem(input: unknown, root: string, format: string): string | undefined {
  if (!isRecord(input)) return `${root}: must be an object`
  if (input.schemaVersion !== format) return `schemaVersion: must be "${format}"`
}

export function objectAt(value: unknown, where: string, keys: readonly string[], errors: string[]): Record<string, unknown> | undefined {
  if (!isRecord(value)) {
    errors.push(`${where}: must be an object`)
    return
  }
  for (const key of Object.keys(value)) {
    if (!keys.includes(key)) errors.push(`${where}: has an unknown field ${JSON.stringify(key)}`)
  }
  return value
}

export function textAt(value: unknown, where: string, limit: number, errors: string[]): value is string {
  if (typeof value !== 'string' || !/\S/.test(value)) {
    errors.push(`${where}: must be non-blank text`)
    return false
  }
  if (value.length > limit) {
    errors.push(`${where}: must be at most ${limit} characters`)
    return false
  }
  return true
}

export function optionalTextAt(value: unknown, where: string, limit: number, errors: string[]): void {
  if (value === undefined) return
  if (typeof value !== 'string') errors.push(`${where}: must be text`)
  else if (value.length > limit) errors.push(`${where}: must be at most ${limit} characters`)
}

export function itemsAt(value: unknown, where: string, limit: number, errors: string[]): unknown[] {
  if (!Array.isArray(value)) errors.push(`${where}: must be an array`)
  else if (value.length > limit) errors.push(`${where}: must have at most ${limit} entries`)
  else return value
  return []
}

/** Checks nested attribute data with bounded depth. Details of its contents never enter diagnostics. */
export function isBoundedValue(value: unknown, depth = 0): value is JsonValue {
  if (depth > MAX_VALUE_DEPTH) return false
  if (value === null || typeof value === 'boolean' || isNumber(value)) return true
  if (typeof value === 'string') return value.length <= MAX_VALUE_TEXT
  if (Array.isArray(value)) return value.length <= MAX_VALUE_ITEMS && value.every((item: unknown) => isBoundedValue(item, depth + 1))
  if (!isRecord(value)) return false
  const keys = Object.keys(value)
  return keys.length <= MAX_VALUE_ITEMS && keys.every((key) => key.length <= MAX_ATTRIBUTE_NAME && isBoundedValue(value[key], depth + 1))
}
