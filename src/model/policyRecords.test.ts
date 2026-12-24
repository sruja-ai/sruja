import { describe, expect, expectTypeOf, it } from 'vitest'
import { core } from '../packs/core/manifest.ts'
import { decision, evidence, ledgerModel, proposed, restrictedEvidence } from '../testing/policyRecords.ts'
import { readPolicyRecords } from './policyRecords.ts'
import type { CheckDecision } from './policyRecords.ts'
import { buildModelSchema } from './schema.ts'
import { parseModel } from './validate.ts'

const problemsOf = (...records: unknown[]) => readPolicyRecords(records).warnings
const KEPT = 'so it is kept in the file and not used'

describe('reading the policy records of a diagram', () => {
  it('reads evidence, restricted evidence, an agent’s evidence and each decision', () => {
    const records = [
      evidence({ link: 'https://wiki.example.com/access', goodUntil: '2027-03-31' }),
      restrictedEvidence({ id: 'r2' }),
      proposed({ id: 'r3', says: 'does not apply' }),
      decision(),
      decision({ id: 'd2', decision: 'change needed', at: '2026-12-02' }),
      decision({ id: 'd3', decision: 'exception', until: '2027-01-31' }),
    ]
    expect(readPolicyRecords(records)).toEqual({ records, unread: [], warnings: [] })
  })

  it('has nothing to say about a diagram without records', () => {
    expect(readPolicyRecords(undefined)).toEqual({ records: [], unread: [], warnings: [] })
  })

  it('returns the same reading for the same list', () => {
    const records = [evidence()]
    expect(readPolicyRecords(records)).toBe(readPolicyRecords(records))
  })

  it.each([
    ['not an object', null, ''],
    ['no id', evidence({ id: ' ' }), '.id'],
    ['no policy', evidence({ policy: undefined }), '.policy'],
    ['no check', evidence({ check: 4 }), '.check'],
    ['no target', evidence({ target: '' }), '.target'],
    ['a kind this version does not know', evidence({ kind: 'waiver' }), '.kind'],
    ['a time that is none', evidence({ at: '2026-02-30' }), '.at'],
    ['a time without a zone, which each computer would read as another moment', evidence({ at: '2026-12-01T09:00:00' }), '.at'],
    ['no fingerprint', evidence({ about: undefined }), '.about'],
    ['a fingerprint with a part missing', evidence({ about: { check: '00000000-1' } }), '.about'],
    ['nobody’s evidence', evidence({ by: undefined }), '.by'],
    ['an agent without a name', evidence({ by: { revision: 'sha256:0a1b' } }), '.by'],
    ['an agent that does not say what it read', evidence({ by: { agent: 'review-agent' } }), '.by'],
    ['a saying this version does not know', evidence({ says: 'proves' }), '.says'],
    ['evidence without words', evidence({ words: undefined }), '.words'],
    ['words over the limit', evidence({ words: 'x'.repeat(501) }), '.words'],
    ['a link that is not HTTP or HTTPS', evidence({ link: 'javascript:alert(1)' }), '.link'],
    ['a link that is too long', evidence({ link: `https://wiki.example.com/${'x'.repeat(2000)}` }), '.link'],
    ['a link with a password in it', evidence({ link: 'https://asha:hunter2@wiki.example.com/' }), '.link'],
    ['a date that is not in the calendar', evidence({ goodUntil: '2027-02-30' }), '.goodUntil'],
    ['a mark of restriction that is not yes or no', evidence({ restricted: 'yes' }), '.restricted'],
    ['restricted evidence without where to ask', restrictedEvidence({ ask: undefined }), '.ask'],
    ['a decision this version does not know', decision({ decision: 'waived' }), '.decision'],
    ['a decision without a reason', decision({ reason: '' }), '.reason'],
    ['an exception without an expiry date', decision({ decision: 'exception' }), '.until'],
    ['an exception whose expiry date is a time', decision({ decision: 'exception', until: '2027-01-31T00:00:00Z' }), '.until'],
  ])('leaves out %s, with a warning', (_what, record, where) => {
    const { records, warnings } = readPolicyRecords([record, evidence({ id: 'other' })])
    expect(records.map((one) => one.id)).toEqual(['other'])
    expect(warnings).toHaveLength(1)
    expect(warnings[0]).toMatch(new RegExp(`^policyRecords\\[0\\]${where.replace('.', '\\.')}: .*, ${KEPT}$`))
  })

  it('does not read a decision by an agent, and the type has no place for one', () => {
    expect(problemsOf(decision({ by: { agent: 'review-agent', revision: 'sha256:0a1b' } }))).toEqual([`policyRecords[0].by: a decision names the person who made it, ${KEPT}`])
    expectTypeOf<CheckDecision['by']>().toEqualTypeOf<string>()
  })

  it.each([['words', 'the root key is 1234'], ['link', 'https://vault.example.com/1234'], ['excerpt-1234', 'any field it does not know']])(
    'does not read restricted evidence that carries content in "%s", and does not repeat it',
    (field, content) => {
      const { records, warnings } = readPolicyRecords([restrictedEvidence({ [field]: content })])
      expect(records).toEqual([])
      expect(warnings).toEqual([`policyRecords[0]: is restricted and may hold only where to ask, ${KEPT}`])
    },
  )

  it('never repeats what a record says in a warning', () => {
    const secret = 'secret-value'
    const written = { id: secret, policy: secret, check: secret, target: secret, kind: secret, about: secret, at: secret, by: secret, says: secret }
    const all = [secret, written, { ...written, kind: 'evidence' }, { ...written, kind: 'decision' }, evidence({ link: secret }), evidence({ id: secret }), evidence({ id: secret })]
    expect(problemsOf(...all).length).toBeGreaterThan(all.length - 1)
    expect(problemsOf(...all).join('\n')).not.toContain(secret)
  })

  it('reads none of the records that share an id, since two people may each have added one', () => {
    const { records, warnings } = readPolicyRecords([decision(), decision({ decision: 'change needed' }), evidence()])
    expect(records.map((one) => one.id)).toEqual(['r1'])
    expect(warnings).toEqual([0, 1].map((at) => `policyRecords[${at}].id: is used by another record, ${KEPT}`))
  })

  it('names the check and target of what does not read, and never what it says', () => {
    const { unread } = readPolicyRecords([decision({ reason: '' }), evidence({ id: 'r2', words: '' }), { id: 'x' }, 'words'])
    const subject = { policy: 'access', check: 'readers', target: 'ledger', at: '2026-12-01T09:00:00Z' }
    expect(unread).toEqual([{ ...subject, mayDecide: true }, { ...subject, mayDecide: false }])
  })

  it('reads fields it does not know past them, in a record that is not restricted', () => {
    expect(readPolicyRecords([evidence({ later: true })])).toMatchObject({ records: [{ later: true }], warnings: [] })
  })

  it('allows as much text as a comment', () => {
    const schema = buildModelSchema([core]) as { properties: { comments: { items: { properties: { text: { maxLength: number } } } } } }
    const most = schema.properties.comments.items.properties.text.maxLength
    expect(problemsOf(evidence({ words: 'x'.repeat(most) }))).toEqual([])
    expect(problemsOf(evidence({ words: 'x'.repeat(most + 1) }))).toHaveLength(1)
  })
})

describe('the policy records of a file', () => {
  const opened = async (file: object) => {
    const read = await parseModel(JSON.parse(JSON.stringify(file)), [core])
    if (!read.ok) throw new Error(read.errors.join('; '))
    return read
  }

  it('are kept as they were written, the ones that do not read too', async () => {
    const policyRecords = [evidence(), { kind: 'waiver', odd: [1, null] }, 'words', decision({ decision: 'exception' })]
    const { model, warnings } = await opened({ ...ledgerModel(), policyRecords })
    expect(model.policyRecords).toEqual(policyRecords)
    expect(warnings).toHaveLength(3)

    const again = await opened(model)
    expect(JSON.stringify(again.model)).toBe(JSON.stringify(model))
    expect(again.warnings).toEqual(warnings)
  })

  it.each([{ r1: {} }, 'records', null])('are kept with a warning when they are not a list: %j', async (policyRecords) => {
    const { model, warnings } = await opened({ ...ledgerModel(), policyRecords })
    expect(model.policyRecords).toEqual(policyRecords)
    expect(warnings).toEqual([`policyRecords: must be a list, ${KEPT}`])
  })

  it('add no key to a diagram without them', async () => {
    const { model, warnings } = await opened(ledgerModel())
    expect('policyRecords' in model).toBe(false)
    expect(warnings).toEqual([])
  })
})
