import { ChevronDown, ChevronRight } from 'lucide-react'
import { useId, useLayoutEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { detachedRecordName } from '../io/detachedRecordName.ts'
import { namesOfTargets } from '../io/targetName.ts'
import { safeHref } from '../model/about.ts'
import { isPolicyPack, policiesOf } from '../model/appliedPolicies.ts'
import { parseIsoDate } from '../model/isoDate.ts'
import { addPolicyRecord, keepsRecordList, removePolicyRecord } from '../model/policyRecordEdits.ts'
import { readPolicyRecords } from '../model/policyRecords.ts'
import type { CheckDecision, CheckEvidence, CheckRecord } from '../model/policyRecords.ts'
import { stableText } from '../model/stableText.ts'
import { calendarToday } from '../model/today.ts'
import type { Model } from '../model/types.ts'
import { runRules } from '../rules/engine.ts'
import type { Policy } from '../rules/policyFormat.ts'
import { policyRecordStandings } from '../rules/policyRecordStanding.ts'
import type { CheckStanding, CheckSubject, DatedRecord } from '../rules/policyRecordStanding.ts'
import { RECORDS_GUIDANCE, STANDING_REASONS, decisionWords, lapsedWords, notInForceWords, unreadWords } from '../rules/policyRecordWords.ts'
import { findingKey } from '../rules/types.ts'
import type { Finding } from '../rules/types.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { editingLocked, viewOnlyChrome } from '../state/editingLock.ts'
import { draftFromProposal, draftKeyOf, emptyDraft, hasOpenForm, newRecordId, recordFromDraft, useRecordDrafts } from './policyRecordDraft.ts'
import type { DraftProblems, RecordDraft } from './policyRecordDraft.ts'
import { PolicyRecordForm } from './PolicyRecordForm.tsx'
import './policy-records.css'

/** What can be done with records. Null where nothing can: the diagram is only shown, or its records are not a list. */
type RecordEdits = { remove: (record: CheckRecord) => void; removeId: (record: CheckRecord) => string; say: (words: string) => void } | null

const nameOf = (model: Model, { target }: CheckSubject): string => namesOfTargets(model, [{ targetId: target }])[0]!
const subjectKey = ({ policy, check, target }: CheckSubject) => JSON.stringify([policy, check, target])

/** Returns a function that focuses the first of some ids that can take the focus, once what the press changed is drawn. One in a closed section cannot. */
function useFocusAfterDraw(): (...ids: string[]) => void {
  const [wanted, setWanted] = useState<{ ids: string[] }>()
  useLayoutEffect(() => {
    wanted?.ids.find((id) => {
      const element = document.getElementById(id)
      element?.focus()
      return element !== null && document.activeElement === element
    })
  }, [wanted])
  return (...ids) => setWanted({ ids })
}

/** Returns the decision in force about what a record is about, if there is one. */
function decisionInForce(model: Model, about: CheckSubject): CheckDecision | undefined {
  const { records, unread } = readPolicyRecords(model.policyRecords)
  const own = (one: CheckSubject) => subjectKey(one) === subjectKey(about)
  return policyRecordStandings({ model, records: records.filter(own), unread: unread.filter(own), policies: policiesOf(model), today: calendarToday() }).standings[0]?.decision?.record
}

/** Says that a record was removed, and which decision is in force again when it had replaced one. */
function removalWords(record: CheckRecord, before: Model, after: Model): string {
  if (record.kind !== 'decision') return 'Evidence removed.'
  const inForce = decisionInForce(after, record)
  if (inForce === undefined || inForce.id === decisionInForce(before, record)?.id) return 'Decision removed.'
  return `Decision removed. An earlier one is in force again: ${decisionWords(inForce)}, by ${inForce.by}.`
}

/** A part of the screen with records: `topId` is the control or heading it is under. It says what the last action did, with a way to undo a removal, and is gone when it is empty. */
function RecordScope({ topId, isEmpty = false, children }: { topId: string; isEmpty?: boolean; children: (edits: RecordEdits) => ReactNode }) {
  const id = useId()
  const records = useDiagram((state) => state.model.policyRecords)
  const locked = useUi((state) => editingLocked(state) || state.presenting !== null)
  const viewOnly = useUi((state) => viewOnlyChrome(state) || state.presenting !== null)
  const [notice, setNotice] = useState<{ words: string; after: unknown; removed?: { record: CheckRecord; at: number } }>()
  const focus = useFocusAfterDraw()
  const { editPolicyRecords } = useDiagram.getState()
  const recordsNow = () => useDiagram.getState().model.policyRecords
  const say = (words: string) => setNotice({ words, after: recordsNow() })
  const removeId = (record: CheckRecord) => `${id}-remove-${record.id}`
  const isList = keepsRecordList({ policyRecords: records })
  const edits: RecordEdits = locked || !isList ? null : {
    say, removeId,
    remove: (record) => {
      const before = useDiagram.getState().model
      const { at } = removePolicyRecord(before, record.id)
      editPolicyRecords((model) => removePolicyRecord(model, record.id).model)
      setNotice({ words: removalWords(record, before, useDiagram.getState().model), after: recordsNow(), removed: { record, at } })
      focus(`${id}-undo`, topId)
    },
  }
  const undo = ({ record, at }: { record: CheckRecord; at: number }) => {
    editPolicyRecords((model) => addPolicyRecord(model, record, at))
    say('Removal undone.')
    focus(removeId(record), topId)
  }
  // Said while the records are as the action left them. After an undo or another edit it is no longer true.
  const said = notice?.after === records ? notice : undefined
  if (isEmpty && !said) return null
  return (
    <>
      {children(edits)}
      <p className="policy-records__notice" role="status">
        {said?.words}
        {said?.removed && edits && <> <button type="button" id={`${id}-undo`} className="link-button" onClick={() => undo(said.removed!)}>Undo</button></>}
      </p>
      {viewOnly && <p className="policy-records__quiet">This diagram is view-only. Switch to editing to add evidence or a decision.</p>}
      {!isList && <p className="policy-records__quiet">The evidence and decisions kept in this diagram could not be read, so nothing can be added. They are kept as they are.</p>}
      <p className="policy-records__quiet">{RECORDS_GUIDANCE}</p>
    </>
  )
}

/** The evidence and decisions of one policy check, for the blocks and connections a question is about. */
export function CheckRecords({ policy, check, findings }: { policy: string; check: string; findings: readonly Pick<Finding, 'targetId'>[] }) {
  // Another diagram can have the same check and ids, so nothing of this one stays when it is opened.
  const diagram = useDiagrams((state) => state.id)
  return <OneCheck key={diagram} diagram={diagram} policy={policy} check={check} findings={findings} />
}

function OneCheck({ diagram, policy, check, findings }: { diagram: string; policy: string; check: string; findings: readonly Pick<Finding, 'targetId'>[] }) {
  const id = useId()
  const model = useDiagram((state) => state.model)
  const today = calendarToday()
  const standings = useMemo(() => {
    const own = (one: CheckSubject) => one.policy === policy && one.check === check
    const { records, unread } = readPolicyRecords(model.policyRecords)
    const targets = new Set(findings.map((finding) => finding.targetId))
    const subjects = [...targets].map((target) => ({ policy, check, target }))
    return policyRecordStandings({ model, records: records.filter(own), unread: unread.filter(own), policies: policiesOf(model), today, subjects }).standings.filter((one) => targets.has(one.target))
  }, [model, policy, check, findings, today])
  const [open, setOpen] = useState(() => standings.some((one) => hasOpenForm(diagram, one)))
  if (standings.length === 0) return null

  const counts = new Map<string, number>()
  for (const { standing } of standings) counts.set(standing, (counts.get(standing) ?? 0) + 1)
  const summary = [...counts].map(([standing, count]) => (standings.length === 1 ? standing : `${count} ${standing}`)).join(', ')
  return (
    <div className="policy-records">
      <button type="button" id={`${id}-top`} className="link-button policy-records__toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Chevron open={open} />
        <span>Evidence and decisions: {summary}</span>
      </button>
      {open && (
        <RecordScope topId={`${id}-top`}>
          {(edits) => standings.length === 1
            ? <SubjectRecords diagram={diagram} standing={standings[0]!} edits={edits} />
            : standings.map((one) => <SubjectRow key={one.target} diagram={diagram} standing={one} edits={edits} />)}
        </RecordScope>
      )}
    </div>
  )
}

/** The same for a check in the policy sheet. Records are about the check the diagram has, so there are none for a policy it does not have. */
export function SheetCheckRecords({ policy, check, findings }: { policy: Policy; check: string; findings: readonly Pick<Finding, 'targetId'>[] }) {
  const applied = useDiagram((state) => policiesOf(state.model).find((one) => one.id === policy.id))
  if (applied === undefined) return null
  const ruleOf = ({ rules }: Policy) => stableText(rules.find((rule) => rule.id === check) ?? null)
  if (ruleOf(applied) !== ruleOf(policy)) return <p className="policy-records__quiet">The diagram has another version of this check. Update it to see and add evidence here.</p>
  return <CheckRecords policy={policy.id} check={check} findings={findings} />
}

/** The records no question of the review shows: of checks that ask nothing now, of what is gone, and how many do not read. */
export function OtherPolicyRecords() {
  const diagram = useDiagrams((state) => state.id)
  return <OtherRecords key={diagram} diagram={diagram} />
}

function OtherRecords({ diagram }: { diagram: string }) {
  const id = useId()
  const model = useDiagram((state) => state.model)
  const packs = useDiagram((state) => state.packs)
  const today = calendarToday()
  const { quiet, detached, warnings } = useMemo(() => {
    const { records, unread, warnings } = readPolicyRecords(model.policyRecords)
    if (records.length + warnings.length === 0) return { quiet: [], detached: [], warnings }
    // The other packs stay for the block types they define, without their questions.
    const policyRules = packs.map((pack) => (isPolicyPack(pack) ? pack : { ...pack, rules: [] }))
    const asked = new Set(runRules(model, policyRules, { includeDismissed: true }).map(findingKey))
    const { standings, detached } = policyRecordStandings({ model, records, unread, policies: policiesOf(model), today })
    return { quiet: standings.filter(({ policy, check, target }) => !asked.has(findingKey({ ruleId: `${policy}/${check}`, targetId: target }))), detached, warnings }
  }, [model, packs, today])
  return (
    <section className="policy-records policy-records--others" aria-labelledby={`${id}-top`}>
      <RecordScope topId={`${id}-top`} isEmpty={quiet.length + detached.length + warnings.length === 0}>
        {(edits) => (
          <>
            <h3 id={`${id}-top`} tabIndex={-1} className="review__aside-heading">Other evidence and decisions</h3>
            {quiet.length > 0 && <p className="policy-records__quiet">Checks that ask nothing now:</p>}
            {quiet.map((one) => <SubjectRow key={subjectKey(one)} diagram={diagram} standing={one} edits={edits} named />)}
            {detached.length > 0 && <p className="policy-records__quiet">About something that is no longer in the diagram:</p>}
            {detached.map(({ record, gone }) => (
              <div key={record.id} className="policy-records__subject">
                <p className="policy-records__standing">{detachedRecordName(model, { record, gone })}</p>
                {record.kind === 'decision' ? <DecisionItem dated={{ record, changed: [] }} edits={edits} /> : <EvidenceItem dated={{ record, changed: [] }} edits={edits} />}
              </div>
            ))}
            {warnings.length > 0 && (
              <details>
                <summary>Records that could not be read. They are kept and not used: {warnings.length}</summary>
                <ul className="policy-records__quiet">{warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul>
              </details>
            )}
          </>
        )}
      </RecordScope>
    </section>
  )
}

/** One of several blocks or connections, by name and how it stands, which opens to its records. `named` says the policy and question too. */
function SubjectRow({ diagram, standing, edits, named = false }: { diagram: string; standing: CheckStanding; edits: RecordEdits; named?: boolean }) {
  const model = useDiagram((state) => state.model)
  const [open, setOpen] = useState(() => hasOpenForm(diagram, standing))
  const policy = named ? policiesOf(model).find((one) => one.id === standing.policy) : undefined
  const question = policy?.rules.find((rule) => rule.id === standing.check)?.question
  return (
    <div className="policy-records__subject">
      <button type="button" className="link-button policy-records__toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Chevron open={open} />
        <span>{policy && `${policy.name} · ${question} · `}{nameOf(model, standing)}: {standing.standing}</span>
      </button>
      {open && <SubjectRecords diagram={diagram} standing={standing} edits={edits} />}
    </div>
  )
}

/** Why a check stands as it does for one block or connection, its records, and the two actions. How it stands is said by the control that opens this. */
function SubjectRecords({ diagram, standing: one, edits }: { diagram: string; standing: CheckStanding; edits: RecordEdits }) {
  const model = useDiagram((state) => state.model)
  const reason = STANDING_REASONS[one.standing]
  const name = nameOf(model, one)
  // The latest is not in force when it is unclear which that is, so nothing here may read as if it were.
  const others = readPolicyRecords(model.policyRecords).records.filter((record) => record.kind === 'decision' && subjectKey(record) === subjectKey(one) && record.id !== one.decision?.record.id)
  const action = { diagram, subject: one, about: name, edits }
  return (
    <div className="policy-records__body">
      {one.standing !== one.evidenceStanding && <p className="policy-records__standing">Its evidence: {one.evidenceStanding}.</p>}
      {reason && <p className="policy-records__reason">{reason}</p>}
      {one.unread > 0 && <p className="policy-records__reason">{unreadWords(one.unread)}</p>}
      {one.decision && <DecisionItem dated={one.decision} edits={edits} />}
      {one.evidence.map((dated) => (
        <EvidenceItem key={dated.record.id} dated={dated} edits={edits}>
          {typeof dated.record.by !== 'string' && <RecordAction {...action} opener={dated.record.id} label="Accept as my evidence" start={(who) => draftFromProposal(dated.record, who)} />}
        </EvidenceItem>
      ))}
      {others.length > 0 && (
        <details>
          <summary>{notInForceWords(others.length)}</summary>
          {others.map((record) => <DecisionItem key={record.id} dated={{ record: record as CheckDecision, changed: [] }} edits={edits} />)}
        </details>
      )}
      <div className="policy-records__actions">
        <RecordAction {...action} opener="evidence" label="Add evidence" start={(who) => emptyDraft('evidence', who)} />
        <RecordAction {...action} opener="decision" label="Record a decision" start={(who) => emptyDraft('decision', who)} />
      </div>
    </div>
  )
}

/** A button that opens a form under it, and has the focus again when the form is closed. Nothing where nothing can be edited. */
function RecordAction({ diagram, subject, about, opener, label, start, edits }: {
  diagram: string
  subject: CheckSubject
  about: string
  /** What tells this form from the others of the same check and target. */
  opener: string
  label: string
  start: (who: string) => RecordDraft
  edits: RecordEdits
}) {
  const id = useId()
  const key = draftKeyOf(diagram, subject, opener)
  const draft = useRecordDrafts((state) => state.drafts[key])
  const { setDraft } = useRecordDrafts.getState()
  const [problems, setProblems] = useState<DraftProblems>({})
  const focus = useFocusAfterDraw()
  if (edits === null) return null

  const finish = (kept: RecordDraft | undefined) => {
    setDraft(key, kept)
    setProblems({})
    focus(id)
  }
  const toggle = () => {
    if (draft?.open) return finish({ ...draft, open: false })
    setDraft(key, { ...(draft ?? start(useUi.getState().author)), open: true })
    focus(`${id}-choice`)
  }
  /** Changes some fields. What was wrong with a field is about its old value, so it is no longer said. */
  const change = (patch: Partial<RecordDraft>) => {
    if (draft === undefined) return
    setDraft(key, { ...draft, ...patch })
    setProblems(Object.fromEntries(Object.entries(problems).filter(([field]) => !(field in patch))))
  }
  const save = (written: RecordDraft) => {
    const { model, editPolicyRecords } = useDiagram.getState()
    const read = recordFromDraft(written, { model, subject, id: newRecordId(), at: new Date().toISOString(), today: calendarToday() })
    if (read.record === undefined) {
      setProblems(read.problems)
      return focus(...(['choice', 'words', 'ask', 'link', 'until', 'who'] as const).filter((field) => read.problems[field]).map((field) => `${id}-${field}`))
    }
    const { record } = read
    editPolicyRecords((now) => addPolicyRecord(now, record))
    useUi.getState().setAuthor(written.who.trim())
    edits.say(record.kind === 'decision' ? 'Decision recorded.' : 'Evidence added.')
    finish(undefined)
  }
  return (
    <>
      <button type="button" id={id} className="button" aria-expanded={draft?.open === true} aria-label={`${label} about ${about}`} onClick={toggle}>{label}</button>
      {draft?.open && (
        <PolicyRecordForm id={id} draft={draft} problems={problems} about={about} change={change}
          save={() => save(draft)} close={() => finish({ ...draft, open: false })} cancel={() => finish(undefined)} />
      )}
    </>
  )
}

function DecisionItem({ dated, edits }: { dated: DatedRecord<CheckDecision>; edits: RecordEdits }) {
  const { record } = dated
  return (
    <div className="policy-records__record">
      <p>Decision by <strong>{record.by}</strong> on <When at={record.at} />: {decisionWords(record)}.</p>
      <p className="policy-records__words">{record.reason}</p>
      <Lapsed dated={dated} />
      <Remove record={record} what={`the decision by ${record.by}`} edits={edits} />
    </div>
  )
}

function EvidenceItem({ dated, edits, children }: { dated: DatedRecord<CheckEvidence>; edits: RecordEdits; children?: ReactNode }) {
  const { record } = dated
  const isProposed = typeof record.by !== 'string'
  if (record.restricted === true) return (
    <div className="policy-records__record">
      <p>Restricted evidence{isProposed && ', proposed by an agent'}. Ask: {record.ask}</p>
      {children}
      <Remove record={record} what={`the restricted evidence to ask ${record.ask} for`} edits={edits} />
    </div>
  )
  const href = safeHref(record.link)
  return (
    <div className={isProposed ? 'policy-records__record is-proposed' : 'policy-records__record'}>
      {typeof record.by === 'string'
        ? <p>Evidence by <strong>{record.by}</strong> on <When at={record.at} />: {record.says}.</p>
        : <p>Proposed by the agent <strong>{record.by.agent}</strong> on <When at={record.at} />, which read {record.by.revision}: {record.says}.</p>}
      <p className="policy-records__words">{record.words}</p>
      {href && <a href={href} target="_blank" rel="noopener noreferrer">{record.link}</a>}
      {record.goodUntil !== undefined && <p>Good until {record.goodUntil}.</p>}
      <Lapsed dated={dated} />
      {children}
      <Remove record={record} what={`the evidence by ${typeof record.by === 'string' ? record.by : record.by.agent}`} edits={edits} />
    </div>
  )
}

function Lapsed({ dated }: { dated: DatedRecord<CheckRecord> }) {
  return lapsedWords(dated).map((words) => <p key={words} className="policy-records__reason">{words}</p>)
}

function Remove({ record, what, edits }: { record: CheckRecord; what: string; edits: RecordEdits }) {
  if (edits === null) return null
  return <button type="button" id={edits.removeId(record)} className="link-button" aria-label={`Remove ${what}`} onClick={() => edits.remove(record)}>Remove</button>
}

/** A calendar date as it was written, and a time as the local date and time. */
function When({ at }: { at: string }) {
  const written = at.includes('T') ? new Date(parseIsoDate(at)!).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : at
  return <time dateTime={at}>{written}</time>
}

function Chevron({ open }: { open: boolean }) {
  return open ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronRight size={14} aria-hidden="true" />
}
