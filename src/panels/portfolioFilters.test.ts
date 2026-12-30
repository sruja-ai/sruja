import { describe, expect, it } from 'vitest'
import {
  FOLLOW_UP_NOTES,
  appliedPolicyOptionLabel,
  blockerSummary,
  groupFollowUpOptions,
  maintenanceScopeNote,
  portfolioExportNote,
  portfolioScopeLabel,
  reviewNeedLabel,
} from './portfolioFilters.ts'

const ALL_FLAGS = [
  'Version review not requested',
  'Reviewer access missing',
  'Version review pending',
  'Version review requested changes',
  'Version review unavailable',
  'Version newer than approval',
  'Open follow-ups',
  'Overdue follow-ups',
  'Follow-ups unavailable',
  'Blocking findings',
  'Policy definition conflict',
  'Multiple policy versions',
  'Active policy exception',
  'Expired policy exception',
  'Decision needs review',
  'Conflicting or stale evidence',
  'Detached or unreadable record',
  'Control review overdue',
  'Control owner missing',
  'Control review date missing',
  'Evidence request missing',
  'Incomplete scan',
  'No owner',
  'Review due or changed',
  'No applied policy',
  'Open policy findings',
  'Set aside',
  'Deployment differences',
  'Missing or partial deployment',
  'More instances needed',
  'No recorded services',
  'Unknown service load',
]

describe('portfolioFilters', () => {
  it('omits CI blockers text when both proven and unverified are zero', () => {
    expect(blockerSummary({ proven: 0, unverified: 0 })).toBe('')
    expect(blockerSummary({ proven: 2, unverified: 0 })).toBe('CI blockers · 2 proven · 0 unverified')
    expect(blockerSummary({ proven: 0, unverified: 1 })).toBe('CI blockers · 0 proven · 1 unverified')
  })

  it('uses singular and plural grammar for review need and scope labels', () => {
    expect(reviewNeedLabel(0)).toBe('need review')
    expect(reviewNeedLabel(1)).toBe('needs review')
    expect(reviewNeedLabel(2)).toBe('need review')
    expect(portfolioScopeLabel(false, 1)).toBe('system')
    expect(portfolioScopeLabel(false, 2)).toBe('systems')
    expect(portfolioScopeLabel(true, 1)).toBe('link')
    expect(portfolioScopeLabel(true, 3)).toBe('links')
  })

  it('formats Applied policy options with singular and plural diagram counts', () => {
    expect(
      appliedPolicyOptionLabel({ name: 'Baseline security', id: 'sec-base', version: '1.0', diagrams: 1, conflict: false }, 1),
    ).toBe('Baseline security · sec-base v1.0 · 1/1 diagram')
    expect(
      appliedPolicyOptionLabel({ name: 'Baseline security', id: 'sec-base', version: '1.0', diagrams: 1, conflict: false }, 2),
    ).toBe('Baseline security · sec-base v1.0 · 1/2 diagrams')
    expect(
      appliedPolicyOptionLabel({ name: 'Baseline security', id: 'sec-base', version: '2.0', diagrams: 1, conflict: true }, 1),
    ).toBe('Baseline security · sec-base v2.0 · 1/1 diagram · conflicting definitions')
  })

  it('groups follow-up options by topic and respects active mode and loaded data', () => {
    const local = groupFollowUpOptions(ALL_FLAGS, { planning: false, hasTasks: false, hasReviews: false })
    expect(local.map((g) => g.label)).toEqual(['Review & ownership', 'Policy & controls'])
    expect(local.flatMap((g) => g.options)).not.toContain('More instances needed')
    expect(local.flatMap((g) => g.options)).not.toContain('Open follow-ups')
    expect(local.flatMap((g) => g.options)).not.toContain('Version review pending')
    expect(local.flatMap((g) => g.options)).not.toContain('Reviewer access missing')

    const full = groupFollowUpOptions(ALL_FLAGS, { planning: true, hasTasks: true, hasReviews: true })
    expect(full.map((g) => g.label)).toEqual([
      'Review & ownership',
      'Policy & controls',
      'Discussion follow-ups',
      'Version approvals',
      'Peak traffic',
    ])
    expect(full.flatMap((g) => g.options).sort()).toEqual([...ALL_FLAGS].sort())
  })

  it('places any unmapped flag key in an Other group so nothing is dropped', () => {
    const groups = groupFollowUpOptions(['No owner', 'Future flag'], { planning: false, hasTasks: false, hasReviews: false })
    expect(groups).toEqual([
      { label: 'Review & ownership', options: ['No owner'] },
      { label: 'Other', options: ['Future flag'] },
    ])
  })

  it('provides a plain-language note for every known follow-up flag', () => {
    for (const flag of ALL_FLAGS) {
      expect(FOLLOW_UP_NOTES[flag]).toBeTruthy()
    }
  })

  it('hides default peak-traffic plan settings on Maintenance and includes them when relevant', () => {
    expect(portfolioExportNote(false, 1, 100)).toBe('JSON includes owner and service names. Blockers include answered and set-aside findings.')
    expect(portfolioExportNote(false, 3, 100)).toContain('3×, target 100 req/s per instance')
    expect(portfolioExportNote(false, 1, 200)).toContain('1×, target 200 req/s per instance')
    expect(portfolioExportNote(true, 1, 100)).toContain('1×, target 100 req/s per instance')
  })

  it('explains how Maintenance relates to Library Needs attention', () => {
    expect(maintenanceScopeNote(false)).toContain('Library → Needs attention')
    expect(maintenanceScopeNote(false)).toContain('expiring share links')
    expect(maintenanceScopeNote(true)).toContain('scanned workspace links')
    expect(maintenanceScopeNote(true)).toContain('Library → Needs attention')
  })
})
