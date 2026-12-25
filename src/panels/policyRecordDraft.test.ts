import { beforeEach, describe, expect, it } from 'vitest'
import { policyRecordProblem } from '../model/policyRecords.ts'
import type { CheckRecord } from '../model/policyRecords.ts'
import { recordFingerprint } from '../rules/policyRecordStanding.ts'
import { ACCESS, ledgerModel, proposed, restrictedEvidence } from '../testing/policyRecords.ts'
import { draftFromProposal, emptyDraft, recordFromDraft, useRecordDrafts } from './policyRecordDraft.ts'
import type { RecordDraft } from './policyRecordDraft.ts'

const subject = { policy: 'access', check: 'readers', target: 'ledger' }
const at = '2026-12-24T09:00:00.000Z'
const read = (patch: Partial<RecordDraft>, kind: RecordDraft['kind'] = 'evidence', model = ledgerModel()) =>
  recordFromDraft({ ...emptyDraft(kind, 'Asha'), ...patch }, { model, subject, id: 'new', at, today: '2026-12-24' })
const recordOf = (result: ReturnType<typeof read>): CheckRecord => {
  if (result.record === undefined) throw new Error(JSON.stringify(result.problems))
  expect(policyRecordProblem(result.record)).toBeNull()
  return result.record
}

describe('reading a form into a policy record', () => {
  it('writes evidence under the name of the person, about the check and target as they are now', () => {
    const record = recordOf(read({ choice: 'supports', words: ' The access list. ', link: ' https://wiki.example.com/a ', until: '2027-01-31' }))

    expect(record).toEqual({
      id: 'new', ...subject, about: recordFingerprint(ledgerModel(), ACCESS.rules[0]!, 'ledger'), at, by: 'Asha',
      kind: 'evidence', says: 'supports', words: 'The access list.', link: 'https://wiki.example.com/a', goodUntil: '2027-01-31',
    })
  })

  it('keeps nothing but where to ask of a restricted source, also when words were written before it was marked', () => {
    const record = recordOf(read({ choice: 'supports', words: 'Secret list', link: 'https://private.example.com', restricted: true, ask: 'Security team' }))

    expect(record).toMatchObject({ restricted: true, ask: 'Security team' })
    expect(JSON.stringify(record)).not.toMatch(/Secret|private/)
  })

  it('asks for each thing that is missing, at its own field', () => {
    expect(read({ who: ' ' }).problems).toEqual({ choice: 'Choose one.', words: 'Write what the evidence says.', who: 'Write your name.' })
    expect(read({ restricted: true }).problems).toMatchObject({ ask: 'Write whom or where to ask.' })
    expect(read({}, 'decision').problems).toEqual({ choice: 'Choose one.', words: 'Write the reason.' })
  })

  it('holds an exception to a reason and a date that has not gone by, and asks no date of another decision', () => {
    const exception = { choice: 'exception', words: 'The old readers go in January.' }
    expect(read(exception, 'decision').problems).toEqual({ until: 'Choose the last date the exception holds.' })
    expect(read({ ...exception, until: '2026-12-23' }, 'decision').problems).toEqual({ until: 'Choose today or a later date.' })
    expect(recordOf(read({ ...exception, until: '2026-12-24' }, 'decision'))).toMatchObject({ decision: 'exception', until: '2026-12-24' })
    expect(recordOf(read({ choice: 'accepted', words: 'Two readers.', until: '2027-01-01' }, 'decision'))).not.toHaveProperty('until')
  })

  it('says at the field what the record reader refuses: a text that is too long, and a link that is not safe', () => {
    const said = { choice: 'supports', words: 'List' }
    expect(read({ ...said, words: 'x'.repeat(501) }).problems).toEqual({ words: 'Must be text of 1 to 500 characters.' })
    expect(read({ ...said, link: 'javascript:alert(1)' }).problems?.link).toMatch(/^Must be an HTTP or HTTPS address/)
    expect(read({ ...said, link: 'https://me:secret@example.com' }).problems?.link).toMatch(/without a password/)
    expect(read({ ...said, who: 'x'.repeat(501) }).problems).toHaveProperty('who')
  })

  it('writes nothing when the check or the target went away while the form was open', () => {
    const gone = { form: 'This check or what it is about is no longer in the diagram.' }
    const said = { choice: 'supports', words: 'List' }
    expect(read(said, 'evidence', { ...ledgerModel(), nodes: [] }).problems).toEqual(gone)
    expect(read(said, 'evidence', { ...ledgerModel(), policies: [] }).problems).toEqual(gone)
  })

  it('starts evidence of a person from what an agent proposed, without the agent', () => {
    const from = draftFromProposal(proposed({ link: 'https://wiki.example.com/a', goodUntil: '2027-01-31', says: 'contradicts' }), 'Asha')
    expect(from).toMatchObject({ kind: 'evidence', choice: 'contradicts', words: 'The access list of November.', link: 'https://wiki.example.com/a', until: '2027-01-31', who: 'Asha' })
    expect(draftFromProposal(restrictedEvidence({ goodUntil: '2027-01-31' }), '')).toEqual({ ...emptyDraft('evidence', ''), restricted: true, ask: 'Security team, room 4' })
  })
})

describe('the words of a form', () => {
  beforeEach(() => useRecordDrafts.setState({ drafts: {} }))

  it('are kept for each form on its own, and given up when it is told to', () => {
    const { setDraft } = useRecordDrafts.getState()
    setDraft('one', emptyDraft('evidence', 'Asha'))
    setDraft('two', { ...emptyDraft('decision', 'Asha'), words: 'Kept' })
    setDraft('one', undefined)
    expect(useRecordDrafts.getState().drafts).toEqual({ two: { ...emptyDraft('decision', 'Asha'), words: 'Kept' } })
  })
})
