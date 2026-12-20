import { useId, useState } from 'react'
import type { ChangeEvent } from 'react'
import { aboutOf, coverageOf } from '../io/policy.ts'
import type { CheckResult } from '../io/policy.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { Dialog } from './Dialog.tsx'
import { importPolicy, standard } from './policyImport.ts'
import { groupPolicyChecks, policyAsideKey, policyResultLabels } from './policyStanding.ts'

export function PolicySheet() {
  const open = useUi((state) => state.checking)
  if (!open) return null
  return <PolicyForm />
}

function PolicyForm() {
  const model = useDiagram((state) => state.model)
  const packs = useDiagram((state) => state.packs)
  const checked = useUi((state) => state.checkedPolicies)
  const imported = useUi((state) => state.importedPolicies)
  const aside = useUi((state) => state.policyAside)
  // What became of importing from a file or an address, said where it happened.
  const [importResults, setImportResults] = useState<{ ok: boolean; said: string }[]>([])
  const [address, setAddress] = useState('')
  const [fetching, setFetching] = useState(false)

  const available = new Map([...standard.offered, ...imported].map((entry) => [entry.policy.id, entry]))
  const read = async (input: File | string) => {
    const result = await importPolicy(input)
    setImportResults((seen) => [...seen, result])
  }

  const fromFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (!file) return
    event.target.value = ''
    await read(file)
  }

  const fromAddress = async () => {
    const where = address.trim()
    if (where === '') return
    setFetching(true)
    try {
      await read(where)
    } finally {
      setFetching(false)
    }
  }

  return (
    <Dialog title="Check against a policy" onClose={() => useUi.getState().setChecking(false)} wide>
      <div className="policy">
        <p className="dialog__text">
          Policies use design checks to offer advice about this drawing. Results and notes stay in this session.
        </p>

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
              A private policy stays in this browser. Nothing in the file runs: it is read as text, as data. An imported one is not checked by anyone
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
              <button type="button" className="button" disabled={fetching || address.trim() === ''} onClick={() => void fromAddress()}>
                {fetching ? 'Reading…' : 'Fetch'}
              </button>
            </span>
          </label>
          {importResults.map((one, at) => (
            <p key={at} className={one.ok ? 'policy__said' : 'policy__said policy__said--wrong'} role="status">
              {one.said}
            </p>
          ))}
        </div>

        {standard.unreadable.map((one) => (
          <p key={one.file} className="policy__said policy__said--wrong" role="status">
            The bundled policy "{one.file}" could not be read: {one.problems}
          </p>
        ))}

        {checked.map((id) => {
          const entry = available.get(id)
          if (!entry) return null
          const { policy, source } = entry
          const { checks } = coverageOf(model, packs, policy)
          const reasonFor = (check: CheckResult) => aside[policyAsideKey(policy.id, check.ruleId)]
          const groups = groupPolicyChecks(checks, (check) => reasonFor(check) !== undefined)
          const summary = (Object.keys(policyResultLabels) as (keyof typeof policyResultLabels)[])
            .filter((key) => groups[key].length > 0)
            .map((key) => `${policyResultLabels[key]} (${groups[key].length})`)
            .join(' · ')
          return (
            <section key={policy.id} className="policy__result" aria-label={policy.name}>
              <h3 className="policy__heading">{policy.name}</h3>
              <p className="policy__source">v{policy.version} · {source}</p>
              <p className="policy__coverage">{summary}</p>

              {groups.raised.map((check) => (
                <div key={check.ruleId} className="policy__question">
                  <p className="policy__asked">
                    <strong>{check.question}</strong> — {aboutOf(model, check.findings)}
                  </p>
                  {check.missingInformation && <p className="policy__why">Missing information on one or more listed items.</p>}
                  <p className="policy__why">{check.why}</p>
                  {check.suggestion && <p className="policy__fix">Advice: {check.suggestion}</p>}
                  <PutAside policyId={policy.id} ruleId={check.ruleId} />
                </div>
              ))}

              <UnraisedChecks checks={groups.noTargets} policyId={policy.id} />
              <UnraisedChecks heading={policyResultLabels.missingInformation} checks={groups.missingInformation} policyId={policy.id} />

              {groups.setAside.length > 0 && (
                <div className="policy__aside">
                  <p className="policy__aside-heading">{policyResultLabels.setAside}</p>
                  {groups.setAside.map((check) => (
                    <p key={check.ruleId} className="policy__aside-row">
                      <strong>{check.question}</strong> — {reasonFor(check)}{' '}
                      <button type="button" className="link-button" onClick={() => useUi.getState().setPolicyAside(policyAsideKey(policy.id, check.ruleId), '')}>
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
    </Dialog>
  )
}

function UnraisedChecks({ heading, checks, policyId }: { heading?: string; checks: readonly CheckResult[]; policyId: string }) {
  if (checks.length === 0) return null
  return (
    <div className="policy__aside">
      {heading && <p className="policy__aside-heading">{heading}</p>}
      {checks.map((check) => (
        <div key={check.ruleId} className="policy__aside-row">
          <strong>{check.question}</strong>{' '}
          {check.status === 'noTargets' ? `No match for ${check.appliesTo.join(', ')}.` : check.why}
          {check.status !== 'noTargets' && check.suggestion && ` Advice: ${check.suggestion}`}
          <PutAside policyId={policyId} ruleId={check.ruleId} />
        </div>
      ))}
    </div>
  )
}

function PutAside({ policyId, ruleId }: { policyId: string; ruleId: string }) {
  const [reason, setReason] = useState('')
  const reasonId = useId()
  return (
    <span className="policy__set-aside">
      <input
        id={reasonId} type="text"
        className="text-input"
        placeholder="Reason for setting aside"
        aria-label={`Reason for setting aside "${ruleId}"`}
        value={reason}
        onChange={(event) => setReason(event.target.value)}
      />
      <button type="button" className="button" disabled={reason.trim() === ''} onClick={() => {
        useUi.getState().setPolicyAside(policyAsideKey(policyId, ruleId), reason)
        setReason('')
      }}>
        Set aside
      </button>
    </span>
  )
}
