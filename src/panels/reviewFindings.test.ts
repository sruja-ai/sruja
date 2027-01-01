import { describe, expect, it } from 'vitest'
import { core } from '../packs/core/manifest.ts'
import { manifest as healthcare } from '../packs/healthcareIndia/manifest.ts'
import type { PackManifest } from '../packs/types.ts'
import { groupFindings, questionKey, runRules } from '../rules/engine.ts'
import { findingKey } from '../rules/types.ts'
import type { Model } from '../model/types.ts'
import { model, node } from '../testing/fixtures.ts'
import { findingsByStanding } from './reviewFindings.ts'

/** Four data stores that hold personal data, with no retention period on any. The healthcare pack asks of each. */
const stores: Model = model(
  ['raw', 'curated', 'analytics', 'registry'].map((id) => node(id, 'database', { dataClass: 'personal' })),
  [],
  [],
  [
    { id: core.id, version: core.version },
    { id: healthcare.id, version: healthcare.version },
  ],
)
const packs: readonly PackManifest[] = [core, healthcare]
const RETENTION = 'When is this data deleted, and who decides?'

/** The question about the retention period, as the review groups it: one question about the four stores. */
const question = groupFindings(runRules(stores, packs), packs)
  .flatMap(([, own]) => own)
  .find((own) => own.question === RETENTION)!
const dismissed = question.findings[0]!

describe('findingsByStanding', () => {
  it('puts a dismissed finding aside and counts its question-mates as answered once the question has a comment', () => {
    const commented: Model = {
      ...stores,
      dismissed: [findingKey(dismissed)],
      comments: [{ id: 'c1', target: questionKey(question), author: 'Ana', at: '2026-12-31T00:00:00.000Z', text: 'Ninety days.' }],
    }
    const { putAside, answered, investigations } = findingsByStanding(commented, packs)
    expect(putAside.map(findingKey)).toEqual([findingKey(dismissed)])
    expect(answered.map(findingKey)).toEqual(question.findings.filter((f) => f !== dismissed).map(findingKey))
    expect(answered).toHaveLength(3)
    expect(investigations).toEqual([])
  })

  it('counts the invariants a finding put aside still blocks on', () => {
    const before = findingsByStanding(stores, packs)
    const after = findingsByStanding({ ...stores, dismissed: [findingKey(dismissed)] }, packs)
    expect(after.putAside).toHaveLength(1)
    expect(after.broken + after.toConfirm).toBe(before.broken + before.toConfirm)
  })
})
