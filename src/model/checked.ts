import type { DiagramChecked } from './types.ts'

/** Ninety days in milliseconds: diagrams checked longer ago than this are shown in amber on the map (spec 19, N.5). */
export const STALE_AFTER_MS = 90 * 24 * 60 * 60 * 1000

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const

/** Formats an ISO date or timestamp as `"3 Dec"` (with year if from another year than `now`). */
export function formatCheckedDate(iso: string, now = new Date()): string {
  const parsed = Date.parse(iso)
  if (Number.isNaN(parsed)) return iso
  const date = new Date(parsed)
  const day = date.getUTCDate()
  const month = MONTHS[date.getUTCMonth()] ?? ''
  return date.getUTCFullYear() === now.getUTCFullYear() ? `${day} ${month}` : `${day} ${month} ${date.getUTCFullYear()}`
}

/** Formats `"Checked by Asha, 3 Dec"`. */
export function formatChecked(checked: DiagramChecked, now = new Date()): string {
  return `Checked by ${checked.by}, ${formatCheckedDate(checked.at, now)}`
}

/** True when the diagram has a checked record older than 90 days. */
export function isCheckedStale(checked: DiagramChecked | undefined, nowMs = Date.now()): boolean {
  if (!checked) return false
  const parsed = Date.parse(checked.at)
  if (Number.isNaN(parsed)) return false
  return nowMs - parsed >= STALE_AFTER_MS
}

/** Normalizes a `checked` object from JSON, returning `undefined` when incomplete. */
export function cleanChecked(raw: unknown): DiagramChecked | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined
  const record = raw as Record<string, unknown>
  if (typeof record.by !== 'string' || typeof record.at !== 'string') return undefined
  const by = record.by.trim()
  const at = record.at.trim()
  if (by === '' || at === '') return undefined
  return { by, at }
}
