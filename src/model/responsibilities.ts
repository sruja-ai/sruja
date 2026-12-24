import { isRecord, isText } from './guards.ts'
import type { Model, Responsibility } from './types.ts'

/** The most entries a diagram keeps. */
export const RESPONSIBILITY_LIMIT = 50
/** The most characters of an aspect, and of a name. The maintainer of a block library may have as many. */
export const RESPONSIBILITY_TEXT_LIMIT = 80

/** Characters that break a line or turn the text around them, so a name could be shown as another one. */
const UNSAFE_CHARACTERS = /[\s\p{Cc}\u202a-\u202e\u2066-\u2069]+/gu

/** Returns a text on one line, or '' when it is not text, is over the limit or has nothing to see in it. */
export function responsibilityText(value: unknown): string {
  const text = isText(value) ? value.replace(UNSAFE_CHARACTERS, ' ').trim() : ''
  return text.length <= RESPONSIBILITY_TEXT_LIMIT && /[^\s\p{Cf}]/u.test(text) ? text : ''
}

/** Returns the entries that have an aspect and a name, in order. `responsibilityWarnings` says what is left out. */
function readableResponsibilities(raw: unknown): Responsibility[] {
  if (!Array.isArray(raw)) return []
  return raw.flatMap((entry: unknown) => {
    if (!isRecord(entry)) return []
    const aspect = responsibilityText(entry.aspect)
    const responsible = responsibilityText(entry.responsible)
    return aspect && responsible ? [{ ...entry, aspect, responsible }] : []
  })
}

/** Returns what is left out of a list of who is responsible when a file is read. A warning never repeats what an entry says. */
export function responsibilityWarnings(raw: unknown): string[] {
  if (raw === undefined) return []
  if (!Array.isArray(raw)) return ['responsibilities: is not a list, so it is left out']
  const warnings: string[] = []
  const readable = readableResponsibilities(raw).length
  const unread = raw.length - readable
  if (unread > 0) {
    const first = raw.findIndex((entry: unknown) => readableResponsibilities([entry]).length === 0)
    const more = unread > 1 ? `, and ${unread - 1} more like it` : ''
    warnings.push(`responsibilities[${first}]: does not have an aspect and who is responsible, each a text of up to ${RESPONSIBILITY_TEXT_LIMIT} characters, so it is left out${more}`)
  }
  const over = readable - RESPONSIBILITY_LIMIT
  if (over > 0) warnings.push(`responsibilities: has more than ${RESPONSIBILITY_LIMIT} entries, so the last ${over} are left out`)
  return warnings
}

/** Returns the entries a diagram keeps. A diagram saved by an older version may hold a list that was never checked, so every reader asks here. */
export function responsibilitiesOf(raw: unknown): Responsibility[] {
  return readableResponsibilities(raw).slice(0, RESPONSIBILITY_LIMIT)
}

/** Returns one line for each entry, such as "Responsible for security: Platform team". */
export function responsibilityLines(raw: unknown): string[] {
  return responsibilitiesOf(raw).map(({ aspect, responsible }) => `Responsible for ${aspect}: ${responsible}`)
}

/** Replaces the list. The key leaves the file with the last entry. */
export function setResponsibilities(model: Model, raw: unknown): Model {
  const { responsibilities: _old, ...rest } = model
  const responsibilities = responsibilitiesOf(raw)
  return responsibilities.length > 0 ? { ...model, responsibilities } : rest
}
