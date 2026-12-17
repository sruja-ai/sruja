import type { JsonValue, Props } from './types.ts'

/*
 * Narrowing for data that arrives as JSON: a file, the clipboard, storage. The same few checks
 * were written in each place that read them; one definition keeps them honest together.
 */

export const isText = (value: unknown): value is string => typeof value === 'string'

export const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)

export const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

/** Clipboard and file props must be plain JSON values; anything else is dropped. */
export function isJsonValue(value: unknown): value is JsonValue {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return true
  if (typeof value === 'number') return Number.isFinite(value)
  if (Array.isArray(value)) return value.every(isJsonValue)
  if (typeof value === 'object') return Object.values(value as Record<string, unknown>).every(isJsonValue)
  return false
}

/** An object of JSON values suitable for `props`. Not an object, or with a bad value, becomes empty. */
export function asProps(value: unknown): Props {
  if (!isRecord(value)) return {}
  const props: Props = {}
  for (const [key, item] of Object.entries(value)) {
    if (isJsonValue(item)) props[key] = item
  }
  return props
}
