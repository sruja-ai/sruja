import { describe, expect, it } from 'vitest'
import { maintenanceQueueOf, visibleLines, MAINTENANCE_CATEGORIES } from './maintenanceQueue.ts'
import type { PortfolioDrawing, PortfolioRow } from './portfolio.ts'
import type { ReviewCounts } from './reviewCounts.ts'

const NO_COUNTS: ReviewCounts = { questions: 0, places: 0, proven: 0, unverified: 0 }
const NO_EVIDENCE = { exceptions: 0, expired: 0, reopen: 0, changeNeeded: 0, disputed: 0, detached: 0, unreadable: 0 }
const DEPLOYED = { at: '2026-09-30T10:00:00Z', unresolved: 0, partial: false }

/** One drawing as the scan records it, whole and clean until the test says otherwise. */
const drawing = (id: string, name: string, over: Partial<PortfolioDrawing> = {}): PortfolioDrawing => ({
  id, name, review: 'Reviewed within 90 days', checkedAt: '2026-09-30', changes: 0, comparisonMissing: false,
  deployment: DEPLOYED, services: [], controls: [], evidence: { ...NO_EVIDENCE }, exceptionDates: [],
  decisions: 0, incomplete: false, policies: [], counts: { ...NO_COUNTS }, blockers: 0, unverified: 0, setAside: 0, policyFindings: 0,
  ...over,
})

const row = (id: string, over: { owner?: string; version?: number; publishedAt?: string; drawings?: PortfolioDrawing[]; incomplete?: boolean } = {}): PortfolioRow => ({
  system: {
    id, name: 'System ' + id, owner: over.owner ?? 'Ops',
    version: over.version, publishedAt: over.publishedAt,
    drawings: over.drawings ?? [drawing(id + '-d1', 'Main')],
    incomplete: over.incomplete ?? false,
  },
  plans: [],
  flags: {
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
  },
  blockers: 0,
  counts: { ...NO_COUNTS },
})

describe('the maintenance queue of a scan', () => {
  it('holds one line per drawing that carries a reason, and none for a drawing with nothing waiting', () => {
    const queue = maintenanceQueueOf([row('a', { drawings: [
      drawing('a-busy', 'Busy', { counts: { ...NO_COUNTS, proven: 2 }, changes: 1 }),
      drawing('a-quiet', 'Quiet'),
    ] })])
    expect(queue.owners).toEqual([])
    expect(queue.drawings.map((line) => [line.key, line.drawingName])).toEqual([[JSON.stringify(['a', 'a-busy']), 'Busy']])
  })

  it('reads every reason off the scan facts, each with the lens that answers it', () => {
    const queue = maintenanceQueueOf([row('a', { drawings: [drawing('a-d', 'Main', {
      counts: { ...NO_COUNTS, proven: 3, unverified: 1 },
      controls: [{ check: 'risk/owner', owner: 'Ops', reviewBy: '2026-09-01', overdue: true, evidenceRequested: true }],
      evidence: { ...NO_EVIDENCE, expired: 2 },
      deployment: { ...DEPLOYED, unresolved: 1 },
      changes: 4,
      review: 'Overdue',
      comparisonMissing: true,
      incomplete: true,
    })] })])
    const [line] = queue.drawings
    expect(line!.reasons.map((reason) => [reason.category, reason.lens])).toEqual([
      ['proven', 'questions'],
      ['unverified', 'questions'],
      ['overdue-control', 'questions'],
      ['expired-exception', 'questions'],
      ['deployment-drift', 'about'],
      ['changed', 'changes'],
      ['stale', 'about'],
      ['no-comparison', 'about'],
      ['incomplete', 'about'],
    ])
    expect(line!.reasons.map((reason) => reason.words)).toEqual([
      '3 proven blockers', '1 unverified blocker', '1 overdue policy check', '2 expired exceptions',
      '1 unresolved deployment difference', '4 changes since review', 'Reviewed more than 90 days ago',
      'Review comparison unavailable', 'Incomplete scan',
    ])
  })

  it('names a missing or partial deployment record a reason, never a clean answer', () => {
    const missing = maintenanceQueueOf([row('a', { drawings: [drawing('a-d', 'Main', { deployment: undefined })] })])
    expect(missing.drawings[0]?.reasons.map((reason) => reason.words)).toContain('Missing or partial deployment record')
    const partial = maintenanceQueueOf([row('b', { drawings: [drawing('b-d', 'Main', { deployment: { ...DEPLOYED, partial: true } })] })])
    expect(partial.drawings[0]?.reasons.map((reason) => reason.words)).toContain('Missing or partial deployment record')
  })

  it('counts never reviewed on its own, apart from the 90-day overdue', () => {
    const never = maintenanceQueueOf([row('a', { drawings: [drawing('a-d', 'Main', { review: 'Never reviewed' })] })])
    expect(never.drawings[0]?.reasons.map((reason) => reason.category)).toEqual(['never-reviewed'])
  })

  it('asks to check an unreadable review date on its own, opening the about lens', () => {
    const check = maintenanceQueueOf([row('a', { drawings: [drawing('a-d', 'Main', { review: 'Check review date' })] })])
    expect(check.drawings[0]?.reasons).toEqual([{ category: 'check-review-date', words: 'Check review date', lens: 'about' }])
  })

  it('keeps a real 90-day overdue apart from the unreadable review date', () => {
    const overdue = maintenanceQueueOf([row('a', { drawings: [drawing('a-d', 'Main', { review: 'Overdue' })] })])
    expect(overdue.drawings[0]?.reasons.map((reason) => reason.category)).toEqual(['stale'])
    const checked = maintenanceQueueOf([row('b', { drawings: [drawing('b-d', 'Main', { review: 'Check review date' })] })])
    expect(checked.drawings[0]?.reasons.map((reason) => reason.category)).toEqual(['check-review-date'])
  })

  it('carries the scan version and date where the scan knows them, and nothing where it does not', () => {
    const known = maintenanceQueueOf([row('a', { version: 4, publishedAt: '2026-09-30T10:00:00Z', drawings: [drawing('a-d', 'Main', { review: 'Overdue' })] })])
    expect(known.drawings[0]).toMatchObject({ version: 4, publishedAt: '2026-09-30T10:00:00Z' })
    const unknown = maintenanceQueueOf([row('b', { drawings: [drawing('b-d', 'Main', { review: 'Overdue' })] })])
    expect('version' in unknown.drawings[0]!).toBe(false)
    expect('publishedAt' in unknown.drawings[0]!).toBe(false)
  })

  it('raises one owner line per system root, opening the first drawing of it, and not one per drawing', () => {
    const queue = maintenanceQueueOf([
      row('a', { owner: '', drawings: [drawing('a-root', 'Root'), drawing('a-more', 'More', { review: 'Overdue' })] }),
      row('b'),
    ])
    expect(queue.owners).toHaveLength(1)
    expect(queue.owners[0]).toMatchObject({ key: JSON.stringify(['a', null, 'owner']), systemId: 'a', diagramId: 'a-root', drawingName: 'Root' })
    expect(queue.owners[0]?.reasons).toEqual([{ category: 'owner', words: 'No owner recorded for the system', lens: 'about' }])
    expect(queue.owners[0]?.counts).toMatchObject({ questions: 0 })
  })

  it('sums the questions of a system for its owner line', () => {
    const queue = maintenanceQueueOf([row('a', { owner: '', drawings: [
      drawing('a-root', 'Root', { counts: { ...NO_COUNTS, questions: 2, places: 3 } }),
      drawing('a-more', 'More', { counts: { ...NO_COUNTS, questions: 1, places: 1 } }),
    ] })])
    expect(queue.owners[0]?.counts).toEqual({ questions: 3, places: 4, proven: 0, unverified: 0 })
  })

  it('opens an empty system root even when the first nonempty drawing is named owner', () => {
    const input = row('a', { owner: '', drawings: [drawing('owner', 'Child', { review: 'Overdue', changes: 1 })] })
    input.system.root = { id: 'root', name: 'Root' }
    const result = maintenanceQueueOf([input])
    expect(result.owners[0]?.diagramId).toBe('root')
    expect(result.owners[0]?.key).not.toBe(result.drawings[0]?.key)
    expect(visibleLines(result, ['owner', 'stale'])[0]?.reasons.map(r => r.category)).toEqual(['changed'])
  })

  it('says the same of the same rows every time', () => {
    const rows = [row('a', { owner: '', version: 2, drawings: [drawing('a-d', 'Main', { changes: 3, counts: { ...NO_COUNTS, proven: 1 } })] })]
    expect(maintenanceQueueOf(rows)).toEqual(maintenanceQueueOf(rows))
  })
})

describe('the queue filter', () => {
  const rows = [row('a', { owner: '', drawings: [drawing('a-d', 'Main', { counts: { ...NO_COUNTS, proven: 1 } })] }), row('b', { drawings: [drawing('b-d', 'Main', { changes: 1 })] })]
  const queue = maintenanceQueueOf(rows)

  it('keeps a line while any of its reasons is still asked for', () => {
    expect(visibleLines(queue, []).map((line) => line.key)).toEqual([JSON.stringify(['a', null, 'owner']), JSON.stringify(['a', 'a-d']), JSON.stringify(['b', 'b-d'])])
    expect(visibleLines(queue, ['owner', 'proven']).map((line) => line.key)).toEqual([JSON.stringify(['b', 'b-d'])])
  })

  it('filters the review-date check out on its own, leaving the 90-day overdue', () => {
    const mixed = maintenanceQueueOf([row('c', { drawings: [
      drawing('c-checked', 'Checked', { review: 'Check review date' }),
      drawing('c-overdue', 'Overdue', { review: 'Overdue' }),
    ] })])
    expect(visibleLines(mixed, ['check-review-date']).map((line) => line.drawingName)).toEqual(['Overdue'])
  })

  it('names every category it can be filtered by, once each', () => {
    expect(new Set(MAINTENANCE_CATEGORIES).size).toBe(MAINTENANCE_CATEGORIES.length)
  })
})
