import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Model } from '../model/types.ts'
import { recordFingerprint } from '../rules/policyRecordStanding.ts'
import { RECORDS_GUIDANCE } from '../rules/policyRecordWords.ts'
import { ACCESS, decision, evidence, ledgerModel, proposed, restrictedEvidence } from '../testing/policyRecords.ts'
import { designNotesOf, downloadDesignNotes } from './designNotes.ts'
import { downloadBlob } from './importExport.ts'
import { policyRecordNotes } from './policyRecordNotes.ts'

vi.mock('./importExport.ts', () => ({ downloadBlob: vi.fn() }))

const TODAY = '2026-12-24'
const about = recordFingerprint(ledgerModel(), ACCESS.rules[0]!, 'ledger')!
const holding = (...policyRecords: unknown[]): Model => ({ ...ledgerModel(), policyRecords })
const notesOf = (...records: unknown[]) => policyRecordNotes(holding(...records), TODAY).join('\n')

describe('the records of policy checks in the design notes', () => {
  afterEach(() => vi.mocked(downloadBlob).mockClear())

  it('lists the decision and the evidence of a check, with who and when, and says it is guidance', () => {
    const notes = notesOf(evidence({ about, link: 'https://wiki.example.com/a', goodUntil: '2027-01-31' }), decision({ about, decision: 'exception', until: '2027-02-28' }))

    expect(notes).toContain(RECORDS_GUIDANCE)
    expect(notes).toContain('- **Who can read this ledger?** (access) — ledger: exception. Its evidence: evidence given.')
    expect(notes).toContain('  Decision by Asha on 2026-12-01T09:00:00Z: exception until 2027-02-28. Two people can read it.')
    expect(notes).toContain('  Evidence by Asha on 2026-12-01T09:00:00Z: supports. The access list of November.')
    expect(notes).toContain('  Link: https://wiki.example.com/a')
    expect(notes).toContain('  Good until 2027-01-31.')
  })

  it('says why a check stands as it does, what changed, and which evidence is only proposed', () => {
    expect(notesOf(decision())).toMatch(/ledger: reopened\..*\n {2}What was decided about has changed.*\n {2}Decision by .*\n {2}Changed since: check, type, properties, connections\./)
    expect(notesOf(proposed({ about }))).toContain('  Proposed by the agent review-agent on 2026-12-01T09:00:00Z, which read sha256:0a1b: supports.')
  })

  it('gives of restricted evidence whom to ask and nothing else', () => {
    const notes = notesOf(restrictedEvidence({ about, says: 'contradicts', goodUntil: '2027-03-31' }))
    expect(notes).toContain('  Restricted evidence. Ask: Security team, room 4')
    expect(notes).not.toMatch(/contradicts|2027-03-31|Asha/)
  })

  it('does not give an earlier decision when a later one may not read, and counts what does not read', () => {
    const notes = notesOf(decision({ about }), { kind: 'decision', policy: 'access', check: 'readers', target: 'ledger' })
    expect(notes).toContain('ledger: decision unclear.')
    expect(notes).toContain('Records about it that could not be read: 1.')
    expect(notes).toContain('Records that could not be read, kept in the file and not used: 1.')
    expect(notes).not.toContain('Two people can read it.')
  })

  it('counts the decisions that are not in force', () => {
    const replaced = notesOf(decision({ about }), decision({ about, id: 'd2', at: '2026-12-02T09:00:00Z', decision: 'change needed', reason: 'Too many.' }))
    expect(replaced).toContain('Too many.\n  Decisions not in force: 1')
    expect(replaced).not.toContain('Two people can read it.')
    expect(notesOf(decision({ about }))).not.toContain('not in force')
  })

  it('lists a record whose target is gone', () => {
    expect(notesOf(evidence({ target: 'old' }))).toContain('- access · Who can read this ledger? · old (removed)\n  Evidence by Asha')
  })

  it('escapes what people wrote, so it cannot add a heading or a link of its own', () => {
    expect(notesOf(evidence({ about, link: 'https://a.example/x[click](javascript:alert(1))' }))).not.toContain('[click](')
    expect(notesOf(evidence({ about, by: '[me](x)', words: 'One\n# Two' }))).toContain('Evidence by \\[me\\](x) on 2026-12-01T09:00:00Z: supports. One \\# Two')
  })

  it('goes in the downloaded notes, which read as before for a diagram without records', async () => {
    const downloaded = async (model: Model) => {
      expect(await downloadDesignNotes(model, [], 'Ledger')).toBe(true)
      return vi.mocked(downloadBlob).mock.lastCall![0].text()
    }
    expect(await downloaded(holding(evidence({ about })))).toMatch(/## Evidence and decisions[\s\S]*The access list of November\.[\s\S]*## What the review does not check/)
    expect(await downloaded(ledgerModel())).toBe(designNotesOf(ledgerModel(), [], 'Ledger'))
    expect(policyRecordNotes(ledgerModel(), TODAY)).toEqual([])
  })
})
