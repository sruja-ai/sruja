import { describe, expect, it } from 'vitest'
import { diagramFacetsOf, hasMissingPacks } from './mapFacets.ts'
import type { Freshness } from './freshness.ts'
import type { ReviewCounts } from './reviewCounts.ts'
import { core } from '../packs/core/manifest.ts'
import type { PackManifest } from '../packs/types.ts'
import { model, node } from '../testing/fixtures.ts'
import type { Model } from '../model/types.ts'

const NOW = Date.parse('2026-12-26T00:00:00.000Z')
const CLEAN_COUNTS: ReviewCounts = { questions: 0, places: 0, proven: 0, unverified: 0 }
const CLEAN_FRESH: Freshness = { reviewed: { by: 'Asha', at: '2026-12-20' }, changedSince: 0 }

const cleanModel = (): Model => ({
  ...model([node('svc', 'service')]),
  about: { owner: 'Payments' },
  checked: { by: 'Asha', at: '2026-12-20' },
  deployed: { scope: 'k8s:prod', mappings: {}, ignored: [], last: { at: '2026-12-20', unresolved: 0, partial: false } },
})

const extraPack = (version: string): PackManifest => ({
  id: 'extra',
  name: 'Extra',
  version,
  description: 'Extra pack.',
  palette: [],
  rules: [],
})

describe('hasMissingPacks', () => {
  it('detects missing pack ids, version mismatches, and unreadable pack arrays', () => {
    const m = { ...model([node('svc', 'service')]), packs: [{ id: core.id, version: core.version }, { id: 'extra', version: '1.0.0' }] }
    expect(hasMissingPacks(m, [core, extraPack('1.0.0')])).toBe(false)
    expect(hasMissingPacks(m, [core])).toBe(true)
    expect(hasMissingPacks(m, [core, extraPack('2.0.0')])).toBe(true)
    expect(hasMissingPacks({ ...m, packs: null as unknown as Model['packs'] }, [core])).toBe(true)
  })
})

describe('diagramFacetsOf', () => {
  it('reports all facets false for a clean, owned, recently reviewed, fully reconciled diagram', () => {
    const m = cleanModel()
    expect(
      diagramFacetsOf({ model: m, packs: [core], counts: CLEAN_COUNTS, freshness: CLEAN_FRESH, checked: m.checked, nowMs: NOW }),
    ).toEqual({
      blocked: false,
      changed: false,
      missingOwner: false,
      stale: false,
      drift: false,
    })
  })

  it('marks blocked true for proven or unverified invariants even when a pack is missing, and unknown when clean with a missing pack', () => {
    const m = { ...cleanModel(), packs: [{ id: core.id, version: core.version }, { id: 'extra', version: '1.0.0' }] }
    expect(
      diagramFacetsOf({ model: m, packs: [core], counts: CLEAN_COUNTS, freshness: CLEAN_FRESH, checked: m.checked, nowMs: NOW }).blocked,
    ).toBe('unknown')
    expect(
      diagramFacetsOf({ model: m, packs: [core], counts: { questions: 0, places: 0, proven: 1, unverified: 0 }, freshness: CLEAN_FRESH, checked: m.checked, nowMs: NOW }).blocked,
    ).toBe(true)
    expect(
      diagramFacetsOf({ model: m, packs: [core], counts: { questions: 0, places: 0, proven: 0, unverified: 1 }, freshness: CLEAN_FRESH, checked: m.checked, nowMs: NOW }).blocked,
    ).toBe(true)
  })

  it('keeps changed unknown for never reviewed, unavailable comparison, unreadable baseline, or zero changes with missing packs', () => {
    const m = cleanModel()
    expect(
      diagramFacetsOf({ model: m, packs: [core], counts: CLEAN_COUNTS, freshness: { reviewed: 'never', changedSince: 0 }, checked: undefined, nowMs: NOW }).changed,
    ).toBe('unknown')
    expect(
      diagramFacetsOf({ model: m, packs: [core], counts: CLEAN_COUNTS, freshness: { ...CLEAN_FRESH, comparisonUnavailable: true }, checked: m.checked, nowMs: NOW }).changed,
    ).toBe('unknown')
    expect(
      diagramFacetsOf({ model: m, packs: [core], counts: CLEAN_COUNTS, freshness: { ...CLEAN_FRESH, baselineUnreadable: true }, checked: m.checked, nowMs: NOW }).changed,
    ).toBe('unknown')

    const missing = { ...m, packs: [{ id: core.id, version: core.version }, { id: 'extra', version: '1.0.0' }] }
    expect(
      diagramFacetsOf({ model: missing, packs: [core], counts: CLEAN_COUNTS, freshness: CLEAN_FRESH, checked: missing.checked, nowMs: NOW }).changed,
    ).toBe('unknown')
    expect(
      diagramFacetsOf({ model: missing, packs: [core], counts: CLEAN_COUNTS, freshness: { ...CLEAN_FRESH, changedSince: 2 }, checked: missing.checked, nowMs: NOW }).changed,
    ).toBe(true)
  })

  it('keeps missingOwner true when absent or blank and unknown when malformed', () => {
    const base = cleanModel()
    expect(
      diagramFacetsOf({ model: { ...base, about: undefined }, packs: [core], counts: CLEAN_COUNTS, freshness: CLEAN_FRESH, checked: base.checked, nowMs: NOW }).missingOwner,
    ).toBe(true)
    expect(
      diagramFacetsOf({ model: { ...base, about: { owner: '   ' } }, packs: [core], counts: CLEAN_COUNTS, freshness: CLEAN_FRESH, checked: base.checked, nowMs: NOW }).missingOwner,
    ).toBe(true)
    expect(
      diagramFacetsOf({ model: { ...base, about: { owner: 42 as unknown as string } }, packs: [core], counts: CLEAN_COUNTS, freshness: CLEAN_FRESH, checked: base.checked, nowMs: NOW }).missingOwner,
    ).toBe('unknown')
    expect(
      diagramFacetsOf({ model: { ...base, about: null as unknown as Model['about'] }, packs: [core], counts: CLEAN_COUNTS, freshness: CLEAN_FRESH, checked: base.checked, nowMs: NOW }).missingOwner,
    ).toBe('unknown')
  })

  it('keeps stale unknown when never reviewed or date is invalid, and boolean otherwise', () => {
    const base = cleanModel()
    expect(
      diagramFacetsOf({ model: base, packs: [core], counts: CLEAN_COUNTS, freshness: CLEAN_FRESH, checked: undefined, nowMs: NOW }).stale,
    ).toBe('unknown')
    expect(
      diagramFacetsOf({ model: base, packs: [core], counts: CLEAN_COUNTS, freshness: CLEAN_FRESH, checked: { by: 'Asha', at: 'not-a-date' }, nowMs: NOW }).stale,
    ).toBe('unknown')
    expect(
      diagramFacetsOf({ model: base, packs: [core], counts: CLEAN_COUNTS, freshness: CLEAN_FRESH, checked: { by: 'Asha', at: '2026-09-01' }, nowMs: NOW }).stale,
    ).toBe(true)
    expect(
      diagramFacetsOf({ model: base, packs: [core], counts: CLEAN_COUNTS, freshness: CLEAN_FRESH, checked: { by: 'Asha', at: '2026-12-20' }, nowMs: NOW }).stale,
    ).toBe(false)
  })

  it('keeps drift unknown when unrecorded, malformed, or partial with zero unresolved, and true when unresolved > 0', () => {
    const base = cleanModel()
    expect(
      diagramFacetsOf({ model: { ...base, deployed: undefined }, packs: [core], counts: CLEAN_COUNTS, freshness: CLEAN_FRESH, checked: base.checked, nowMs: NOW }).drift,
    ).toBe('unknown')
    expect(
      diagramFacetsOf({ model: { ...base, deployed: { scope: 'k8s', mappings: {}, ignored: [] } }, packs: [core], counts: CLEAN_COUNTS, freshness: CLEAN_FRESH, checked: base.checked, nowMs: NOW }).drift,
    ).toBe('unknown')
    expect(
      diagramFacetsOf({
        model: { ...base, deployed: { scope: 'k8s', mappings: {}, ignored: [], last: { at: '2026-12-20', unresolved: 0, partial: true } } },
        packs: [core],
        counts: CLEAN_COUNTS,
        freshness: CLEAN_FRESH,
        checked: base.checked,
        nowMs: NOW,
      }).drift,
    ).toBe('unknown')
    expect(
      diagramFacetsOf({
        model: { ...base, deployed: { scope: 'k8s', mappings: {}, ignored: [], last: { at: '2026-12-20', unresolved: 2, partial: true } } },
        packs: [core],
        counts: CLEAN_COUNTS,
        freshness: CLEAN_FRESH,
        checked: base.checked,
        nowMs: NOW,
      }).drift,
    ).toBe(true)
    expect(
      diagramFacetsOf({
        model: { ...base, deployed: { scope: 'k8s', mappings: {}, ignored: [], last: { at: '2026-12-20', unresolved: -1, partial: false } } },
        packs: [core],
        counts: CLEAN_COUNTS,
        freshness: CLEAN_FRESH,
        checked: base.checked,
        nowMs: NOW,
      }).drift,
    ).toBe('unknown')
  })
})
