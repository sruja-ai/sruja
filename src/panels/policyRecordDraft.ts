import { create } from 'zustand'
import { policiesOf } from '../model/appliedPolicies.ts'
import { policyRecordProblem } from '../model/policyRecords.ts'
import type { CheckEvidence, CheckRecord } from '../model/policyRecords.ts'
import type { Model } from '../model/types.ts'
import { recordFingerprint } from '../rules/policyRecordStanding.ts'
import type { CheckSubject } from '../rules/policyRecordStanding.ts'

/** What a form for evidence or a decision holds. `choice` is what evidence says or what was decided, `words` the words or the reason, and `until` either date. */
export type RecordDraft = {
  kind: CheckRecord['kind']
  open: boolean
  choice: string
  restricted: boolean
  words: string
  ask: string
  link: string
  until: string
  who: string
}

type DraftField = 'choice' | 'words' | 'ask' | 'link' | 'until' | 'who'
/** What to put right, by field. `form` is for what no field can put right. */
export type DraftProblems = Partial<Record<DraftField | 'form', string>>

export const emptyDraft = (kind: RecordDraft['kind'], who: string): RecordDraft => ({ kind, open: true, choice: '', restricted: false, words: '', ask: '', link: '', until: '', who })

/** Returns a form for evidence of a person, filled in with what an agent proposed. The proposal stays as it is. One that is restricted gives only where to ask. */
export function draftFromProposal(proposal: CheckEvidence, who: string): RecordDraft {
  const draft = emptyDraft('evidence', who)
  if (proposal.restricted === true) return { ...draft, restricted: true, ask: proposal.ask }
  return { ...draft, choice: proposal.says, until: proposal.goodUntil ?? '', words: proposal.words, link: proposal.link ?? '' }
}

/** The field of a form that holds each field of a record. */
const FIELD_OF: Record<string, DraftField> = { says: 'choice', decision: 'choice', reason: 'words', goodUntil: 'until', by: 'who', words: 'words', ask: 'ask', link: 'link', until: 'until' }

type RecordContext = { model: Model; subject: CheckSubject; id: string; /** The time of writing. */ at: string; /** The calendar date an exception must reach. */ today: string }

/** Returns the record a form describes, about the check and target as `model` has them, or what to put right. */
export function recordFromDraft(draft: RecordDraft, { model, subject, id, at, today }: RecordContext): { record: CheckRecord; problems?: undefined } | { record?: undefined; problems: DraftProblems } {
  const [words, ask, link, by] = [draft.words, draft.ask, draft.link, draft.who].map((text) => text.trim()) as [string, string, string, string]
  const { kind, choice, until, restricted } = draft
  const rule = policiesOf(model).find((policy) => policy.id === subject.policy)?.rules.find((check) => check.id === subject.check)
  const about = rule === undefined ? null : recordFingerprint(model, rule, subject.target)
  if (about === null) return { problems: { form: 'This check or what it is about is no longer in the diagram.' } }

  const problems: DraftProblems = {}
  if (choice === '') problems.choice = 'Choose one.'
  if (kind === 'evidence' && restricted && ask === '') problems.ask = 'Write whom or where to ask.'
  if (!(kind === 'evidence' && restricted) && words === '') problems.words = kind === 'evidence' ? 'Write what the evidence says.' : 'Write the reason.'
  if (choice === 'exception' && until === '') problems.until = 'Choose the last date the exception holds.'
  else if (choice === 'exception' && until < today) problems.until = 'Choose today or a later date.'
  if (by === '') problems.who = 'Write your name.'
  if (Object.keys(problems).length > 0) return { problems }

  const { policy, check, target } = subject
  const base = { id, policy, check, target, about, at, by, kind }
  const record = kind === 'decision'
    ? { ...base, decision: choice, reason: words, ...(choice === 'exception' && { until }) }
    : { ...base, says: choice, ...(until !== '' && { goodUntil: until }), ...(restricted ? { restricted, ask } : { words, ...(link !== '' && { link }) }) }
  const problem = policyRecordProblem(record)
  if (problem === null) return { record: record as CheckRecord }
  const [, field = '', said = problem] = /^(?:\.(\w+))?: (.*)$/.exec(problem) ?? []
  return { problems: { [FIELD_OF[field] ?? 'form']: `${said.charAt(0).toUpperCase()}${said.slice(1)}.` } }
}

/** Returns an id no other record has. Two people may add records to copies of one diagram, so it is random and not counted. */
export const newRecordId = (): string => `r-${crypto.getRandomValues(new Uint32Array(4)).join('-')}`

/** Returns the key of a form: `opener` names the control that opens it, and a copy of a diagram can have the same check and target. */
export const draftKeyOf = (diagram: string, { policy, check, target }: CheckSubject, opener: string): string => JSON.stringify([diagram, policy, check, target, opener])

/** Whether a form about a check and target is open, so that the part of the screen it is in opens with it. */
export function hasOpenForm(diagram: string, subject: CheckSubject): boolean {
  const prefix = draftKeyOf(diagram, subject, '').slice(0, -'""]'.length)
  return Object.entries(useRecordDrafts.getState().drafts).some(([key, draft]) => draft.open && key.startsWith(prefix))
}

/** The words of the forms being written, by `draftKeyOf`. They stay when the review is put away to look at the canvas, and are never saved. */
export const useRecordDrafts = create<{ drafts: Record<string, RecordDraft>; setDraft: (key: string, draft: RecordDraft | undefined) => void }>((set) => ({
  drafts: {},
  setDraft: (key, draft) =>
    set(({ drafts }) => {
      const { [key]: _old, ...others } = drafts
      return { drafts: draft === undefined ? others : { ...others, [key]: draft } }
    }),
}))
