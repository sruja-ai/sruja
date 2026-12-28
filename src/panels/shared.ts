import type { JsonValue } from '../model/types.ts'
import type { Option, PropField } from '../packs/types.ts'

/*
 * What several selected items have in common, for editing them together.
 */

/** What several items hold in one property: the value they all have, or mixed. */
export type CommonValue = { mixed: true } | { mixed: false; value: JsonValue | undefined }

/**
 * The properties that every form has, each as the first form defines it. A key counts only when
 * it is the same kind of property on every form, offering the same choices.
 */
export function sharedFields(forms: readonly (readonly PropField[])[]): PropField[] {
  const [first, ...others] = forms
  if (!first) return []
  return first.filter((field) => others.every((form) => form.some((other) => sameField(field, other))))
}

function sameField(a: PropField, b: PropField): boolean {
  if (a.key !== b.key || a.type !== b.type) return false
  if (a.type === 'enum' && b.type === 'enum') return sameOptions(a.options, b.options)
  if (a.type === 'multienum' && b.type === 'multienum') return sameOptions(a.options, b.options)
  return true
}

function sameOptions(a: readonly Option[], b: readonly Option[]): boolean {
  return a.length === b.length && a.every((option) => b.some((other) => other.value === option.value))
}

/** The value every item has, or mixed when they differ. Two lists match when they hold the same choices, in any order. */
export function commonValue(values: readonly (JsonValue | undefined)[]): CommonValue {
  const [first, ...others] = values.map(unsetToUndefined)
  for (const other of others) {
    if (JSON.stringify(sorted(first)) !== JSON.stringify(sorted(other))) return { mixed: true }
  }
  return { mixed: false, value: first }
}

/** Whether something was stored for a property and it is not simply the default, so there is something to reset. */
export function isSet(stored: JsonValue | undefined, fallback: JsonValue | undefined): boolean {
  const value = unsetToUndefined(stored)
  return value !== undefined && JSON.stringify(sorted(value)) !== JSON.stringify(sorted(unsetToUndefined(fallback)))
}

/** A cleared number is kept as `null` on the way out of a field; here that is the same as nothing stored. */
function unsetToUndefined(value: JsonValue | undefined): JsonValue | undefined {
  return value === null ? undefined : value
}

function sorted(value: JsonValue | undefined): JsonValue | undefined {
  return Array.isArray(value) ? [...value].sort() : value
}

/** A blank retry count removes the property. The file accepts an integer or absence, never null. */
export function editableConnectionField(field: PropField): PropField {
  return field.key === 'retries' && field.type === 'number' ? { ...field, nullable: true } : field
}
