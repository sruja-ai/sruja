import { isRecord, isText } from '../model/guards.ts'
import { parseIsoDate } from '../model/isoDate.ts'

/*
 * Where a policy check comes from, whom it belongs to and what would answer it. A policy file writes it as `control` on a
 * check, and it is data: nothing is fetched from it, no question stands or falls by it, and nothing here says a control is
 * met. A file or an address that is imported is refused when one is written wrong; a diagram that already holds such a
 * policy keeps it, with its questions, and shows only what can be read.
 */

/** The fields of a control, in the order the file has them, and what each is called wherever one is shown. */
export const controlFields = [
  ['source', 'Source'],
  ['sourceVersion', 'Source version'],
  ['scope', 'Scope'],
  ['owner', 'Owner'],
  ['evidence', 'Evidence'],
  ['reviewBy', 'Review by'],
] as const

export type ControlField = (typeof controlFields)[number][0]

/** The `control` of a policy check: where the control comes from, whom it belongs to, what a reviewer should ask to see, and when to look at the control again. Only the fields a policy wrote are here. */
export type CheckControl = Partial<Record<ControlField, string>>

/** The most text one field of a control may hold. */
const CONTROL_TEXT_LIMIT = 500

const CALENDAR_DATE = /^\d{4}-\d{2}-\d{2}$/

const readableText = (value: unknown): value is string => isText(value) && value.trim() !== '' && value.length <= CONTROL_TEXT_LIMIT

/** Whether a value is a calendar date, such as 2027-02-28. 2027-02-30 is not one, nor is a timestamp. */
export const isCalendarDate = (value: unknown): value is string => isText(value) && CALENDAR_DATE.test(value) && parseIsoDate(value) !== null

/** Returns the fields of a check's `control` that can be read: text up to the limit, and a calendar date for `reviewBy`. Undefined when there are none. */
export function readableControl(value: unknown): CheckControl | undefined {
  if (!isRecord(value)) return undefined
  const control: CheckControl = {}
  for (const [field] of controlFields) {
    const written = value[field]
    const reads = field === 'reviewBy' ? isCalendarDate : readableText
    if (reads(written)) control[field] = written
  }
  return Object.keys(control).length === 0 ? undefined : control
}

/** Returns one line for each problem with the `control` of a policy's checks, in the words of the file reader and where in the file each is. A policy without a control has none. */
export function controlProblems(policy: unknown): string[] {
  if (!isRecord(policy) || !Array.isArray(policy.rules)) return []
  return policy.rules.flatMap((rule: unknown, index) => {
    const where = `rules[${index}].control`
    // A check that is not an object is said by the file reader; one without a control has nothing to say.
    if (!isRecord(rule) || rule.control === undefined) return []
    const control = rule.control
    if (!isRecord(control)) return [`${where}: must be an object`]
    return controlFields.flatMap(([field]) => {
      const written = control[field]
      if (field === 'reviewBy') return written === undefined || isCalendarDate(written) ? [] : [`${where}.reviewBy: must be a calendar date written YYYY-MM-DD`]
      // Blank text is taken, as the file reader takes a blank suggestion: it says nothing, and is shown nowhere.
      if (written === undefined || (isText(written) && written.length <= CONTROL_TEXT_LIMIT)) return []
      return [`${where}.${field}: ${isText(written) ? `must be at most ${CONTROL_TEXT_LIMIT} characters` : 'must be text'}`]
    })
  })
}
