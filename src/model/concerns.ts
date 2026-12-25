import { isRecord } from './guards.ts'
import { STALE_AFTER_MS } from './checked.ts'
import { readExternalUrl } from './externalLinks.ts'
import { calendarToday } from './today.ts'

export const categories = ['Cost', 'Performance', 'Technical debt'] as const
export const statuses = ['Open question', 'Hypothesis', 'Observed', 'Resolved'] as const

export type Concern = {
  category: typeof categories[number]
  status: typeof statuses[number]
  impact: string
  owner?: string
  assessed?: string
  source?: string
}

export function validDay(value: string): boolean {
  return /^\d{4}-\d\d-\d\d$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value
}

function isConcern(value: unknown): value is Concern {
  return isRecord(value) && categories.some(kind => value.category === kind) && statuses.some(status => value.status === status)
    && typeof value.impact === 'string' && value.impact.trim() !== ''
    && ['owner', 'assessed', 'source'].every(key => value[key] === undefined || typeof value[key] === 'string')
}

export function cleanConcerns(entries: unknown, warnings: string[]): Concern[] | undefined {
  const valid = Array.isArray(entries) ? entries.filter(isConcern) : []
  if (!valid.length) return undefined
  return valid.map(({ impact, category, status, owner, assessed, source }) => {
    const item: Concern = { impact: impact.trim(), category, status }
    if (owner?.trim()) item.owner = owner.trim()
    if (assessed) {
      if (validDay(assessed)) item.assessed = assessed
      else warnings.push('A concern had an invalid assessment date. The date was omitted.')
    }
    if (source) {
      const link = readExternalUrl(source)
      if (link.ok) item.source = link.url
      else warnings.push('A concern had an invalid source address. The address was omitted.')
    }
    return item
  })
}

/** Source availability and assessment age are independent of the author's claim. */
export function assessment(item: Concern, now = Date.now()): string {
  const day = item.assessed
  const age = !day || !validDay(day) ? 'No assessment date'
    : day > calendarToday(new Date(now)) ? 'Assessment date is in the future'
    : now - Date.parse(day) >= STALE_AFTER_MS ? 'Stale assessment · ' + day
    : 'Assessed ' + day
  return item.source && readExternalUrl(item.source).ok ? age : 'No source · ' + age
}
