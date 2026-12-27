import { isRecord, isText } from '../model/guards.ts'
import { parseIsoDate } from '../model/isoDate.ts'

const CALENDAR_DATE = /^\d{4}-\d{2}-\d{2}$/

/** Whether a value is a calendar date that exists, written YYYY-MM-DD, such as 2028-02-29. Blank text, a timestamp and 2027-02-29 are not; a report writes a review date only in this form. */
const isCalendarDate = (value: unknown): value is string => isText(value) && CALENDAR_DATE.test(value) && parseIsoDate(value) !== null

/** Whether a value is text with something in it besides whitespace. */
const isNotBlank = (value: unknown): value is string => isText(value) && value.trim() !== ''

type Coverage = { total: number; missingDate: number; missingOwner: number; missingEvidence: number }

/**
 * Counts the controls in the `diagrams` of one system of a portfolio report (`portfolioReport`), and how many of
 * them do not say when to review them, who owns them or what evidence to ask for; each control of each diagram
 * counts on its own. Returns null when the inventory is missing or cannot be read, since counts short of some
 * controls would read as fewer gaps.
 */
export function controlCoverage(value: unknown): Coverage | null {
  // One list missing or one entry that is not an object hides controls, so the whole system gets no counts, not
  // only the part that cannot be read.
  if (!isRecord(value) || !Array.isArray(value.diagrams)) return null
  const coverage: Coverage = { total: 0, missingDate: 0, missingOwner: 0, missingEvidence: 0 }
  for (const diagram of value.diagrams) {
    if (!isRecord(diagram) || !Array.isArray(diagram.controls)) return null
    for (const control of diagram.controls) {
      if (!isRecord(control)) return null
      coverage.total++
      // JSON leaves out a field that was never written, so an absent one is as missing as a blank one.
      if (!isCalendarDate(control.reviewBy)) coverage.missingDate++
      if (!isNotBlank(control.owner)) coverage.missingOwner++
      // Only `true` says an evidence request was written; an absent field says it as little as `false` does.
      if (control.evidenceRequested !== true) coverage.missingEvidence++
    }
  }
  return coverage
}
