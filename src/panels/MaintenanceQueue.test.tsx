import { jsxDEV } from 'react/jsx-dev-runtime'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MaintenanceQueue } from './MaintenanceQueue.tsx'
import type { Lens } from '../io/navLink.ts'
import type { PortfolioRow } from '../io/portfolio.ts'

/*
 * The queue stands over the rows the portfolio sheet gives it: each reason is a press that opens the
 * drawing at the lens that answers it, the presses rest while a drawing opens, and the queue draws
 * a bound at a time. The handlers React would attach in a browser are taken from a real draw and
 * called, on the queue alone.
 */

vi.mock('react/jsx-dev-runtime', { spy: true })

type Shown = {
  tag?: unknown
  className?: string
  children?: unknown
  'aria-label'?: string
  'aria-pressed'?: boolean
  'data-key'?: string
  disabled?: boolean
  onClick?: (event: unknown) => void
}

function draw(element: React.ReactElement): Shown[] {
  const before = vi.mocked(jsxDEV).mock.calls.length
  renderToStaticMarkup(element)
  return vi.mocked(jsxDEV).mock.calls.slice(before).map(([tag, props]) => ({ tag, ...(props as Shown) }))
}

const find = (shown: Shown[], what: (one: Shown) => boolean, name: string): Shown => {
  const hit = shown.find(what)
  if (!hit) throw new Error(`Nothing is drawn for ${name}`)
  return hit
}

const pressing = (shown: Shown[], className: string, words: string): Shown =>
  find(shown, (one) => one.className === className && one.children === words, `${className} ${words}`)

const text = (one: Shown): string => (Array.isArray(one.children) ? one.children.join('') : String(one.children ?? ''))

const NO_COUNTS = { questions: 0, places: 0, proven: 0, unverified: 0 }
const FLAGS = {
  'Version review not requested': false, 'Version review pending': false, 'Reviewer access missing': false, 'Version review requested changes': false,
  'Version review unavailable': false, 'Version newer than approval': false, 'Open follow-ups': false,
  'Overdue follow-ups': false, 'Follow-ups unavailable': false, 'Blocking findings': false,
  'Policy definition conflict': false, 'Multiple policy versions': false, 'Active policy exception': false,
  'Expired policy exception': false, 'Decision needs review': false, 'Conflicting or stale evidence': false,
  'Detached or unreadable record': false, 'Control review overdue': false, 'Control owner missing': false,
  'Control review date missing': false, 'Evidence request missing': false, 'Incomplete scan': false,
  'No owner': false, 'Review due or changed': false, 'No applied policy': false,
  'Open policy findings': false, 'Set aside': false, 'Deployment differences': false,
  'Missing or partial deployment': false, 'More instances needed': false, 'No recorded services': false,
  'Unknown service load': false,
}

const line = (drawingId: string, name: string, over: Partial<PortfolioRow['system']['drawings'][number]> = {}): PortfolioRow['system']['drawings'][number] => ({
  id: drawingId, name, review: 'Reviewed within 90 days', checkedAt: '2026-09-30', changes: 0, comparisonMissing: false,
  deployment: { at: '2026-09-30T10:00:00Z', unresolved: 0, partial: false }, services: [], controls: [],
  evidence: { exceptions: 0, expired: 0, reopen: 0, changeNeeded: 0, disputed: 0, detached: 0, unreadable: 0 },
  exceptionDates: [], decisions: 0, incomplete: false, policies: [], counts: { ...NO_COUNTS },
  blockers: 0, unverified: 0, setAside: 0, policyFindings: 0, ...over,
})

const row = (id: string, drawings: PortfolioRow['system']['drawings'], over: Partial<PortfolioRow['system']> = {}): PortfolioRow => ({
  system: { id, name: 'System ' + id, owner: 'Ops', drawings, incomplete: false, ...over },
  plans: [], flags: { ...FLAGS }, blockers: 0, counts: { ...NO_COUNTS },
})

const drawQueue = (rows: readonly PortfolioRow[], complete = true, opening = false) => {
  const opened: Array<[string, string, Lens]> = []
  const shown = draw(<MaintenanceQueue
    rows={rows}
    opening={opening}
    open={async (row, diagram, lens) => void opened.push([row.system.id, diagram, lens])}
    complete={complete}
  />)
  return { shown, opened }
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('the maintenance queue on the sheet', () => {
  const rows = [
    row('a', [line('a-d', 'Main', { counts: { questions: 2, places: 0, proven: 2, unverified: 0 }, changes: 1 })], { owner: '', version: 4, publishedAt: '2026-09-30T10:00:00Z' }),
    row('b', [line('b-d', 'Other', { deployment: undefined })]),
  ]

  it('draws one line per waiting drawing, with the scan version and date where known', () => {
    const { shown } = drawQueue(rows)
    expect(shown.filter((one) => one.className === 'queue__line')).toHaveLength(3)
    // Both lines of system a — its owner line and its drawing line — carry the scan facts.
    expect(shown.filter((one) => text(one) === 'System a · v4 · published 2026-09-30')).toHaveLength(2)
    expect(shown.some((one) => one.children === 'Main')).toBe(true)
    expect(shown.some((one) => text(one).includes('2 questions · CI blockers · 2 proven · 0 unverified'))).toBe(true)
  })

  it('opens, from a reason press, the drawing at the lens that answers that reason', async () => {
    const { shown, opened } = drawQueue(rows)
    pressing(shown, 'queue__reason', '2 proven blockers').onClick!({})
    pressing(shown, 'queue__reason', '1 change since review').onClick!({})
    await Promise.resolve()
    expect(opened).toEqual([
      ['a', 'a-d', 'questions'],
      ['a', 'a-d', 'changes'],
    ])
  })

  it('gathers one owner line per system root, and opens it at the about lens', async () => {
    const { shown, opened } = drawQueue(rows)
    pressing(shown, 'queue__reason', 'No owner recorded for the system').onClick!({})
    await Promise.resolve()
    expect(opened).toEqual([['a', 'a-d', 'about']])
    expect(shown.filter((one) => one['data-key']?.endsWith(',null,"owner"]'))).toHaveLength(1)
  })

  it('rests every press while a drawing opens', () => {
    const { shown } = drawQueue(rows, true, true)
    const reasons = shown.filter((one) => one.className === 'queue__reason')
    expect(reasons.length).toBeGreaterThan(0)
    for (const reason of reasons) expect(reason.disabled).toBe(true)
  })

  it('says the whole filters stand pressed at first, by name, once each', () => {
    const { shown } = drawQueue(rows)
    const filters = shown.filter((one) => one.className === 'queue__filter')
    expect(filters.every((one) => one['aria-pressed'] === true)).toBe(true)
    expect(filters.filter((one) => one.children === 'Missing owner')).toHaveLength(1)
  })

  it('warns that a partial scan is never a clean answer, and says so on an empty queue', () => {
    const partial = drawQueue(rows, false)
    expect(partial.shown.some((one) => one.children === 'This queue covers only the diagrams we could read.')).toBe(true)
    const empty = drawQueue([row('c', [line('c-d', 'Quiet')])], false)
    expect(empty.shown.some((one) => one.children === 'No matching items in the partial scan.')).toBe(true)
    expect(empty.shown.filter((one) => one.className === 'queue__line')).toHaveLength(0)
  })

  it('says nothing is waiting only when the scan is whole', () => {
    const { shown } = drawQueue([row('c', [line('c-d', 'Quiet')])], true)
    expect(shown.some((one) => one.children === 'No matching maintenance items.')).toBe(true)
  })

  it('bounds what it draws, and offers the rest by count, with no key drawn twice', () => {
    const many = Array.from({ length: 30 }, (_, at) => row('s' + at, [line('d' + at, 'Drawing ' + at, { changes: 1 })]))
    const { shown } = drawQueue(many)
    const keys = shown.map((one) => one['data-key']).filter(Boolean)
    expect(new Set(keys).size).toBe(keys.length)
    expect(keys).toHaveLength(25)
    expect(shown.some((one) => one.className === 'queue__more' && text(one).includes('5 more of 30'))).toBe(true)
  })

  it('hides CI blockers text when both proven and unverified counts are zero', () => {
    const zero = [row('z', [line('z-d', 'Zero', { counts: { questions: 7, places: 8, proven: 0, unverified: 0 }, changes: 1 })])]
    const { shown } = drawQueue(zero)
    expect(shown.some((one) => one.className === 'queue__counts' && text(one) === '7 questions in 8 places')).toBe(true)
    expect(shown.some((one) => text(one).includes('CI blockers'))).toBe(false)
  })

  it('shows CI blockers text when unverified blockers exist even if proven is zero', () => {
    const unverified = [row('u', [line('u-d', 'Unverified', { counts: { questions: 1, places: 1, proven: 0, unverified: 2 }, changes: 1 })])]
    const { shown } = drawQueue(unverified)
    expect(shown.some((one) => one.className === 'queue__counts' && text(one) === '1 question · CI blockers · 0 proven · 2 unverified')).toBe(true)
  })

  it('omits duplicated system name when drawing and system share a name, while keeping scan metadata', () => {
    const sameNoMeta = [row('lake', [line('lake-d', 'GCP data lake', { changes: 1 })], { name: 'GCP data lake' })]
    const first = drawQueue(sameNoMeta)
    expect(first.shown.filter((one) => one.className === 'queue__system')).toHaveLength(0)

    const sameWithMeta = [row('lake', [line('lake-d', 'GCP data lake', { changes: 1 })], { name: 'GCP data lake', version: 2, publishedAt: '2026-12-01T10:00:00Z' })]
    const second = drawQueue(sameWithMeta)
    expect(second.shown.filter((one) => one.className === 'queue__system' && text(one) === 'v2 · published 2026-12-01')).toHaveLength(1)
  })

  it('uses singular item wording when only one line matches', () => {
    const { shown } = drawQueue([row('one', [line('one-d', 'Single', { changes: 1 })])])
    expect(shown.some((one) => one.tag === 'summary' && text(one).includes('Maintenance queue · 1 item · All reasons'))).toBe(true)
  })
})
