import { Suspense, useId, useLayoutEffect, useRef, useState } from 'react'
import type { ChangeEvent, ReactNode } from 'react'
import { aboutOf, coverageOf } from '../io/policy.ts'
import { policiesOf } from '../model/appliedPolicies.ts'
import type { CheckEvidence, CheckResult, Policy } from '../io/policy.ts'
import type { PackManifest } from '../packs/types.ts'
import { useDiagram } from '../state/store.ts'
import { useBundledPacks } from '../state/bundledPacks.ts'
import { useUi } from '../state/ui.ts'
import { AppliedControl } from './AppliedControl.tsx'
import { AppliedPolicies } from './AppliedPolicies.tsx'
import { ApplyPolicy } from './ApplyPolicy.tsx'
import { Dialog } from './Dialog.tsx'
import { lazyPart } from './lazyPart.ts'
import { importPolicy, standard } from './policyImport.ts'
import { groupPolicyChecks, policyAsideKey, policyResultLabels } from './policyStanding.ts'
import { PolicyControl } from './PolicyControl.tsx'
import { SheetRecords } from './QuestionRecords.tsx'

const PolicyEditor = lazyPart(() => import('./PolicyEditor.tsx').then(({ PolicyEditor }) => ({ default: PolicyEditor })))

export function PolicySheet() {
  const open = useUi((state) => state.checking)
  if (!open) return null
  return <PolicyForm />
}

function PolicyForm() {
  const model = useDiagram((state) => state.model)
  const packs = useDiagram((state) => state.packs)
  const bundled = useBundledPacks()
  const checked = useUi((state) => state.checkedPolicies)
  const imported = useUi((state) => state.importedPolicies)
  const aside = useUi((state) => state.policyAside)
  const [importResults, setImportResults] = useState<ImportAttempt[]>([])
  const [address, setAddress] = useState('')
  const [fetching, setFetching] = useState(false)
  const [editor, setEditor] = useState<{ source?: Policy; field?: string }>()
  const leave = useRef<(() => void) | null>(null)
  const [copy, setCopy] = useState('')
  const resultsId = useId()
  const [confirmation, setConfirmation] = useState<{ controlId: string; fallbackId: string; message: string }>()

  // The reads this form still has pending. Dismissing the dialog — by Escape or the Close button — ends
  // them: a read that settles after the form is gone may not add or choose a policy, with no form left to report it.
  const pendingReads = useRef(new Map<AbortController, string>())
  // A layout effect, so they are ended in the very commit that takes the form away, before a read settling in a later task.
  useLayoutEffect(() => () => {
    for (const read of pendingReads.current.keys()) read.abort()
    pendingReads.current.clear()
  }, [])

  useLayoutEffect(() => {
    if (!confirmation) return
    focusPolicyElement(document.getElementById(confirmation.controlId) ?? document.getElementById(confirmation.fallbackId))
  }, [confirmation])

  const available = new Map([...standard.offered, ...imported].map((entry) => [entry.policy.id, entry]))
  const read = async (input: File | string) => {
    const controller = new AbortController()
    // Group by the displayed filename so editing a file does not leave its old error active.
    const source = typeof input === 'string' ? `url:${input}` : `file:${input.name}`
    pendingReads.current.set(controller, source)
    try {
      const result = await importPolicy(input, controller.signal)
      // A read ended by a dismissal says nothing: the form that would have shown it is gone.
      if (!result) return
      setImportResults((seen) => [{ ...result, source }, ...seen])
    } finally {
      pendingReads.current.delete(controller)
    }
  }

  const fromFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (!file) return
    event.target.value = ''
    await read(file)
  }

  const fromAddress = async () => {
    const where = address.trim()
    if (fetching || where === '') return
    setFetching(true)
    try {
      await read(where)
    } finally {
      setFetching(false)
    }
  }

  /** Opens the editor. A read still pending could replace what is written in it, so it is stopped, and the list says so. */
  const edit = (source?: Policy, field?: string) => {
    const stopped = [...pendingReads.current].map(([controller, source]): ImportAttempt => {
      controller.abort()
      return { source, ok: false, said: `${source.replace(/^url:/, 'URL: ').replace(/^file:/, 'File: ')} was not imported, because the policy editor was opened. Import it again.` }
    })
    pendingReads.current.clear()
    if (stopped.length > 0) setImportResults((seen) => [...stopped, ...seen])
    setEditor({ source, field })
  }

  const close = () => useUi.getState().setChecking(false)
  const choices = [
    ...policiesOf(model).map((policy) => ({ policy, group: 'Diagram' })),
    ...imported.map(({ policy }) => ({ policy, group: 'Session' })),
    ...standard.offered.map(({ policy }) => ({ policy, group: 'Built-in' })),
  ]
  const keyOf = (group: string, policy: Policy) => JSON.stringify([group, policy.id])
  const source = choices.find((entry) => keyOf(entry.group, entry.policy) === copy)?.policy
  const returnToList = (policy?: Policy) => {
    setEditor(undefined)
    const controlId = policy ? `${resultsId}-${encodeURIComponent(JSON.stringify(policy.id))}` : editor?.field ? 'change-control' : editor?.source ? 'policy-copy' : 'policy-new'
    setConfirmation({ controlId, fallbackId: controlId, message: policy ? 'Policy selected for this session.' : '' })
  }
  if (editor) return (
    <Dialog title="Check against a policy" onClose={() => leave.current ? leave.current() : close()} wide>
      <Suspense fallback={<p role="status">Opening editor…</p>}>
        <PolicyEditor initialField={editor.field} source={editor.source} leave={leave} close={close} back={returnToList} />
      </Suspense>
    </Dialog>
  )
  return (
    <Dialog title="Check against a policy" onClose={close} wide>
      <div className="policy">
        <AppliedControl edit={edit} bundled={bundled} />
        <p className="dialog__text">
          Created or imported policies stay in this session until you add them to this diagram’s review.
          Results and set-aside notes stay in this session only.
        </p>
        <details className="dialog__details">
          <summary>How policy checks work</summary>
          <p className="dialog__text">
            Policy checks offer advice and do not block CI (only pack invariants do).
            Set-aside notes apply only to policy checks. The owner property is separate from Owner in About.
          </p>
        </details>
        <div className="policy__actions">
          <button type="button" className="button policy__view-results" disabled={checked.length === 0}
            onClick={() => focusPolicyElement(document.getElementById(resultsId))}>
            View policy results
          </button>
          <button type="button" className="button" id="policy-new" onClick={() => edit()}>New policy</button>
        </div>
        <div className="policy__fetch">
          <select id="policy-source" className="text-input" aria-label="Policy to copy" value={copy} onChange={(event) => setCopy(event.target.value)}>
            <option value="">Choose a policy to copy</option>
            {choices.map(({ policy, group }) => (
              <option key={keyOf(group, policy)} value={keyOf(group, policy)}>{group} · {policy.name} · v{policy.version}</option>
            ))}
          </select>
          <button type="button" id="policy-copy" className="button" disabled={!source} onClick={() => edit(source)}>Change a copy</button>
        </div>

        <AppliedPolicies />

        <ul className="policy__list">
          {standard.offered.map(({ policy, source }) => (
            <li key={policy.id} className="policy__pick">
              <label className="policy__row">
                <input id={`policy-choose-${policy.id}`} type="checkbox" checked={checked.includes(policy.id)} onChange={(event) => useUi.getState().choosePolicy(policy.id, event.target.checked)} />
                <span className="policy__name">{policy.name}</span>
                <span className="policy__meta">
                  {policy.rules.length} {policy.rules.length === 1 ? 'check' : 'checks'} · {policy.maintainer} · v{policy.version}
                </span>
              </label>
              <p className="policy__about">{policy.description}</p>
              <p className="policy__source">{source}</p>
            </li>
          ))}
        </ul>

        <div className="policy__import">
          <label className="field">
            <span className="field__label">Import a policy file</span>
            <input id="policy-file" type="file" accept=".json,application/json" onChange={(event) => void fromFile(event)} />
            <span className="field__hint">
              A private policy stays in this browser unless you add it to a diagram. Nothing in the file runs: it is read as text, as data. An imported one is not checked by anyone
              here, so treat it as advice, not law.
            </span>
          </label>
          <label className="field">
            <span className="field__label">Or fetch one from an address</span>
            <span className="policy__fetch">
              <input
                id="policy-url"
                type="text"
                className="text-input"
                placeholder="https://…/policy.json"
                value={address}
                onChange={(event) => setAddress(event.target.value)}
              />
              <button type="button" className="button" disabled={address.trim() === ''} aria-disabled={fetching || undefined} onClick={() => void fromAddress()}>
                {fetching ? 'Reading…' : 'Fetch'}
              </button>
            </span>
          </label>
          <ImportFeedback attempts={importResults} />
        </div>

        {standard.unreadable.map((one) => (
          <p key={one.file} className="policy__said policy__said--wrong" role="status">
            The bundled policy "{one.file}" could not be read: {one.problems}
          </p>
        ))}

        {checked.length > 0 && <h3 id={resultsId} className="policy__heading" tabIndex={0}>Policy results</h3>}
        {checked.map((id) => {
          const entry = available.get(id)
          if (!entry) return null
          const { policy, source } = entry
          const headingId = `${resultsId}-${encodeURIComponent(JSON.stringify(id))}`
          const { checks } = coverageOf(model, packs, policy, bundled ?? packs)
          const reasonFor = (check: CheckResult) => aside[policyAsideKey(policy.id, check.ruleId)]
          const controlId = (check: CheckResult) => `${headingId}-${encodeURIComponent(JSON.stringify(check.ruleId))}`
          const changeAside = (check: CheckResult, reason: string) => {
            setConfirmation({
              controlId: controlId(check),
              fallbackId: headingId,
              message: reason ? 'Question set aside.' : 'Question restored.',
            })
            useUi.getState().setPolicyAside(policyAsideKey(policy.id, check.ruleId), reason)
          }
          // The switch that was pressed disappears with the pack being on, so the word that says so, and the focus, go to this check.
          const switchedOn = (check: CheckResult, pack: PackManifest) =>
            setConfirmation({ controlId: controlId(check), fallbackId: headingId, message: `${pack.name} switched on. Its properties are now in Properties.` })
          const renderPutAside = (check: CheckResult) => (
            <PutAside id={controlId(check)} question={check.question} onSetAside={(reason) => changeAside(check, reason)} />
          )
          const groups = groupPolicyChecks(checks, (check) => reasonFor(check) !== undefined)
          const summary = (Object.keys(policyResultLabels) as (keyof typeof policyResultLabels)[])
            .filter((key) => groups[key].length > 0)
            .map((key) => `${policyResultLabels[key]} (${groups[key].length})`)
            .join(' · ')
          return (
            <section key={policy.id} className="policy__result" aria-label={policy.name}>
              <h4 id={headingId} className="policy__heading" tabIndex={confirmation?.fallbackId === headingId ? 0 : undefined}>{policy.name}</h4>
              <p className="policy__source">v{policy.version} · {source}</p>
              <p className="policy__coverage">{summary}</p>
              <ApplyPolicy policy={policy} />

              {groups.raised.map((check) => (
                <div key={check.ruleId} className="policy__question">
                  <p className="policy__asked">
                    <strong>{check.question}</strong> — {aboutOf(model, check.findings)}
                  </p>
                  {check.missingDetails && <MissingDetails evidence={check} onSwitchedOn={(pack) => switchedOn(check, pack)} />}
                  <p className="policy__why">{check.why}</p>
                  {check.suggestion && <p className="policy__fix">Advice: {check.suggestion}</p>}
                  {check.control && <PolicyControl control={check.control} />}
                  <SheetRecords policy={policy} check={check.ruleId} findings={check.findings} />
                  {renderPutAside(check)}
                </div>
              ))}

              <UnraisedChecks checks={groups.noTargets} renderPutAside={renderPutAside} switchedOn={switchedOn} />
              <UnraisedChecks heading={policyResultLabels.missingInformation} checks={groups.missingInformation} renderPutAside={renderPutAside} switchedOn={switchedOn} />
              <UnraisedChecks heading={policyResultLabels.disabled} checks={groups.disabled} renderPutAside={renderPutAside} switchedOn={switchedOn} />

              {groups.setAside.length > 0 && (
                <div className="policy__aside">
                  <p className="policy__aside-heading">{policyResultLabels.setAside}</p>
                  {groups.setAside.map((check) => (
                    <p key={check.ruleId} className="policy__aside-row">
                      <strong>{check.question}</strong> — {reasonFor(check)}{' '}
                      <button id={controlId(check)} type="button" className="link-button" aria-label={`Restore "${check.question}"`} onClick={() => changeAside(check, '')}>
                        Restore
                      </button>
                    </p>
                  ))}
                </div>
              )}
            </section>
          )
        })}
      </div>
      <p className="policy__confirmation" role="status">{confirmation?.message}</p>
    </Dialog>
  )
}

function focusPolicyElement(element: HTMLElement | null) {
  element?.focus({ preventScroll: true })
  element?.scrollIntoView({ block: 'center' })
}

function UnraisedChecks({ heading, checks, renderPutAside, switchedOn }: {
  heading?: string
  checks: readonly CheckResult[]
  renderPutAside: (check: CheckResult) => ReactNode
  switchedOn: (check: CheckResult, pack: PackManifest) => void
}) {
  if (checks.length === 0) return null
  return (
    <div className="policy__aside">
      {heading && <p className="policy__aside-heading">{heading}</p>}
      {checks.map((check) => (
        <div key={check.ruleId} className="policy__aside-row">
          <strong>{check.question}</strong>{' '}
          {check.status === 'noTargets' && `No match for ${check.appliesTo.join(', ')}.`}
          {check.status === 'disabled' && 'This optional check is turned off for this drawing.'}
          {check.status === 'notRaised' && check.why}
          {check.status === 'notRaised' && check.suggestion && ` Advice: ${check.suggestion}`}
          {check.status === 'notRaised' && check.missingDetails && <MissingDetails evidence={check} onSwitchedOn={(pack) => switchedOn(check, pack)} />}
          {renderPutAside(check)}
          {/* A check the drawing has nothing to ask of still says where it comes from. */}
          {check.control && <PolicyControl control={check.control} />}
        </div>
      ))}
    </div>
  )
}

/**
 * What a check reads that the drawing does not say, each detail called what Properties calls it. A pack that is
 * switched off and would show a detail is named with a switch of its own: nothing is switched on until the person
 * presses it.
 */
function MissingDetails({ evidence, onSwitchedOn }: { evidence: CheckEvidence; onSwitchedOn: (pack: PackManifest) => void }) {
  const switchedOff = evidence.packsSwitchedOff ?? []
  const switchOn = async (pack: PackManifest) => {
    const result = await useDiagram.getState().setPackActive(pack.id, true)
    if (result.ok) onSwitchedOn(pack)
    else useUi.getState().toast('error', result.error)
  }
  return (
    <p className="policy__why">
      {evidence.missingDetails}
      {switchedOff.length > 0 && (
        <>
          {' '}
          These details can be entered once the {switchedOff.length === 1 ? 'pack that adds' : 'packs that add'} them to Properties {switchedOff.length === 1 ? 'is' : 'are'} switched on.{' '}
          {switchedOff.map((pack) => (
            <button key={pack.id} type="button" className="button" onClick={() => void switchOn(pack)}>Switch on {pack.name}</button>
          ))}
        </>
      )}
    </p>
  )
}

function PutAside({ id, question, onSetAside }: { id: string; question: string; onSetAside: (reason: string) => void }) {
  const [reason, setReason] = useState('')
  return (
    <span className="policy__set-aside">
      <input
        id={id} type="text"
        className="text-input"
        placeholder="Reason for setting aside"
        aria-label={`Reason for setting aside "${question}"`}
        value={reason}
        onChange={(event) => setReason(event.target.value)}
      />
      <button type="button" className="button" aria-label={`Set aside "${question}"`} disabled={reason.trim() === ''} onClick={() => onSetAside(reason.trim())}>
        Set aside
      </button>
    </span>
  )
}

type ImportAttempt = { source: string; ok: boolean; said: string }

function ImportFeedback({ attempts }: { attempts: ImportAttempt[] }) {
  const [latest, ...previous] = attempts
  const sources = new Set([latest?.source])
  const others: ImportAttempt[] = []
  const history: ImportAttempt[] = []
  for (const attempt of previous) {
    if (sources.has(attempt.source)) history.push(attempt)
    else others.push(attempt)
    sources.add(attempt.source)
  }

  return (
    <>
      <div role="status" aria-atomic="true">
        {latest && (
          <p className={latest.ok ? 'policy__said' : 'policy__said policy__said--wrong'}>
            <strong>{latest.ok ? 'Import complete.' : 'Could not import policy.'}</strong>{' '}
            <span className="visually-hidden">Attempt {attempts.length}. </span>
            {latest.said}
          </p>
        )}
      </div>
      {others.map((other) => (
        <p key={other.source} className={other.ok ? 'policy__said' : 'policy__said policy__said--wrong'}>
          {other.said}
        </p>
      ))}
      {history.length > 0 && (
        <details className="policy__said">
          <summary>Earlier attempts ({history.length})</summary>
          {history.map(({ said }, index) => <p key={index}>{said}</p>)}
        </details>
      )}
    </>
  )
}
