import type { JsonValue, Props } from './types.ts'

/*
 * Narrowing for data that arrives as JSON: a file, the clipboard, storage. The same few checks
 * were written in each place that read them; one definition keeps them honest together.
 */

/** How deeply a value may nest. A diagram nests a handful of levels; this leaves room and stops a walk. */
export const MAX_DEPTH = 64

export const isText = (value: unknown): value is string => typeof value === 'string'

export const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)

export const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

/**
 * Clipboard and file props must be plain JSON values; anything else is dropped. One nested deeper
 * than MAX_DEPTH is not a value of ours: walking it unbounded could exhaust the stack on a paste.
 */
export function isJsonValue(value: unknown, depth = 0): value is JsonValue {
  if (depth > MAX_DEPTH) return false
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return true
  if (typeof value === 'number') return Number.isFinite(value)
  if (Array.isArray(value)) return value.every((item) => isJsonValue(item, depth + 1))
  if (typeof value === 'object') return Object.values(value as Record<string, unknown>).every((item) => isJsonValue(item, depth + 1))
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
