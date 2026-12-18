import { describe, expect, it } from 'vitest'
import { core } from '../packs/core/manifest.ts'
import { edge, model, node } from '../testing/fixtures.ts'
import { structuralSnapshot } from './reviewDelta.ts'
import { changesSinceReviewOf, freshnessOf, freshnessWords } from './freshness.ts'
import type { Model } from '../model/types.ts'

const reviewed = (over: Partial<Model> = {}): Model => {
  const m = model([node('svc1', 'service'), node('db1', 'database')], [edge('svc1', 'db1', { interaction: 'read-write' })])
  return { ...m, checked: { by: 'Asha', at: '2026-12-03' }, reviewBaseline: { at: '2026-12-03', by: 'Asha', snapshot: structuralSnapshot(m) }, ...over }
}

describe('freshnessOf (roadmap #174)', () => {
  it('says never reviewed when no checked record stands', () => {
    expect(freshnessOf(model([node('svc1', 'service')]), [core])).toEqual({ reviewed: 'never', changedSince: 0 })
  })

  it('says who reviewed and when, and whether the drawing has changed since', () => {
    expect(freshnessOf(reviewed(), [core])).toEqual({ reviewed: { by: 'Asha', at: '2026-12-03' }, changedSince: 0 })

    const edited = structuredClone(reviewed()) as Model
    edited.nodes = edited.nodes.map((one) => (one.id === 'svc1' ? { ...one, props: { instances: 4 } } : one))
    expect(freshnessOf(edited, [core]).changedSince).toBeGreaterThan(0)
  })

  it('says the comparison is unavailable for an old checked date without a baseline, and keeps everything else', () => {
    const old: Model = { ...model([node('svc1', 'service')]), checked: { by: 'Asha', at: '2026-01-01' } }
    expect(freshnessOf(old, [core])).toEqual({ reviewed: { by: 'Asha', at: '2026-01-01' }, comparisonUnavailable: true, changedSince: 0 })
  })

  it('does not say nothing changed when the saved review cannot be read', () => {
    const broken: Model = { ...reviewed(), reviewBaseline: { at: '2026-12-03', by: 'Asha', snapshot: 'oops' } }
    const fresh = freshnessOf(broken, [core])

    expect(fresh.baselineUnreadable).toBe(true)
    expect(fresh.changedSince).toBe(0)
    expect(freshnessWords(fresh)).toContain('the saved review could not be read')
  })

  it('takes the reviewed name and date from the baseline when the checked record is missing', () => {
    const { checked: _gone, ...withoutChecked } = reviewed()

    expect(freshnessOf(withoutChecked, [core])).toEqual({ reviewed: { by: 'Asha', at: '2026-12-03' }, changedSince: 0 })
  })

  it('carries what the last deployment comparison saw, when there was one', () => {
    const withDeployment = reviewed({
      deployed: { scope: 'compose:staging', mappings: {}, ignored: [], last: { at: '2026-12-10', unresolved: 2, partial: true } },
    })

    expect(freshnessOf(withDeployment, [core]).deployment).toEqual({ at: '2026-12-10', unresolved: 2, partial: true })
    // A partial comparison cannot certify anything: the review date stands untouched.
    expect(withDeployment.checked).toEqual({ by: 'Asha', at: '2026-12-03' })
  })
})

describe('freshnessWords (roadmap #174)', () => {
  it('says each state in words, so colour is never the only way to read it', () => {
    expect(freshnessWords(freshnessOf(model([node('svc1', 'service')]), [core]))).toContain('Never reviewed')
    const words = freshnessWords(freshnessOf(reviewed(), [core]))
    expect(words).toContain('Reviewed by Asha on 2026-12-03')
    expect(words.join(' ')).toContain('no changes since')
    expect(freshnessWords({ ...freshnessOf(reviewed(), [core]), changedSince: 3 })).toContain('3 changes since review')
    expect(freshnessWords(freshnessOf({ ...model([node('svc1', 'service')]), checked: { by: 'Asha', at: '2026-01-01' } }, [core]))).toContain('Comparison unavailable')
    const partial = freshnessOf(reviewed({ deployed: { scope: 'compose:staging', mappings: {}, ignored: [], last: { at: '2026-12-10', unresolved: 2, partial: true } } }), [core])
    expect(freshnessWords(partial).join(' ')).toContain('partial')
  })
})

describe('a rules-only change on the map (PR-200 review)', () => {
  it('counts a rule switch the same way the review panel does', () => {
    // The rule is on but answers itself (the diagram's default owner), so switching it off moves the
    // rule and nothing else — the delta is the rule alone.
    const m: Model = { ...reviewed(), about: { owner: 'Data team' }, enabledRules: ['core-no-owner'] }
    m.reviewBaseline = { at: m.reviewBaseline!.at, by: 'Asha', snapshot: structuralSnapshot(m) }
    const switched: Model = { ...m, enabledRules: [] }

    expect(changesSinceReviewOf(switched, [core])).toBe(1)
  })
})
