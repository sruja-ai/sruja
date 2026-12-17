import { useState } from 'react'
import type { ChangeEvent } from 'react'
import { aboutOf, coverageOf, parsePolicy } from '../io/policy.ts'
import type { Policy } from '../io/policy.ts'
import { standardPolicies } from '../packs/policies/index.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { Dialog } from './Dialog.tsx'

/**
 * The drawing checked against policies (spec 04). A policy is a rule pack that is only data: it is
 * chosen here, run with the engine every pack uses, and what it says is advice — coverage and
 * questions, never a grade. Nothing of what is said here is kept in the drawing: leaving a policy
 * out takes its findings with it.
 */

/** The standard policies, read once: they are data beside the index, and do not change while the page is open. */
const STANDARD = standardPolicies()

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

  const known = (id: string): Policy | undefined =>
    STANDARD.offered.find((one) => one.policy.id === id)?.policy ?? imported.find((one) => one.id === id)

  const choose = (id: string, on: boolean) => {
    const next = on ? [...checked, id] : checked.filter((own) => own !== id)
    useUi.getState().setCheckedPolicies(next)
  }

  const admit = (result: ReturnType<typeof parsePolicy>, said: string) => {
    if (!result.ok) {
      setImportResults((seen) => [...seen, { ok: false, said: `${said}: ${result.errors.slice(0, 4).join(' ')}` }])
      return
    }
    const { setImportedPolicies, setCheckedPolicies } = useUi.getState()
    setImportedPolicies([...imported, result.policy])
    setCheckedPolicies([...checked, result.policy.id])
    setImportResults((seen) => [...seen, { ok: true, said: `${said}: ${result.policy.rules.length} checks read.` }])
  }

  const fromFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (!file) return
    try {
      admit(parsePolicy(JSON.parse(await file.text())), `"${file.name}"`)
    } catch (error) {
      setImportResults((seen) => [...seen, { ok: false, said: `"${file.name}": is not valid JSON: ${error instanceof Error ? error.message : String(error)}` }])
    }
    event.target.value = ''
  }

  const fromAddress = async () => {
    const where = address.trim()
    if (where === '') return
    setFetching(true)
    try {
      const answer = await fetch(where)
      if (!answer.ok) {
        setImportResults((seen) => [...seen, { ok: false, said: `"${where}": answered ${answer.status}.` }])
        return
      }
      admit(parsePolicy(JSON.parse(await answer.text())), `"${where}"`)
    } catch (error) {
      setImportResults((seen) => [...seen, { ok: false, said: `"${where}": could not be read: ${error instanceof Error ? error.message : String(error)}` }])
    } finally {
      setFetching(false)
    }
  }

  return (
    <Dialog title="Check against a policy" onClose={() => useUi.getState().setChecking(false)} wide>
      <div className="policy">
        <p className="dialog__text">
          A policy is a list of checks written as data — no code, so nothing in it runs. The drawing is checked against the ones chosen here, and what a
          policy says is advice: what it covers and what it does not, not a grade. Nothing of what is said here is kept in the drawing.
        </p>

        <ul className="policy__list">
          {STANDARD.offered.map(({ policy, source }) => (
            <li key={policy.id} className="policy__pick">
              <label className="policy__row">
                <input id={`policy-choose-${policy.id}`} type="checkbox" checked={checked.includes(policy.id)} onChange={(event) => choose(policy.id, event.target.checked)} />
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

        {STANDARD.unreadable.map((one) => (
          <p key={one.file} className="policy__said policy__said--wrong" role="status">
            The bundled policy "{one.file}" could not be read: {one.problems}
          </p>
        ))}

        {checked.filter(known).map((id) => {
          const policy = known(id)!
          const said = coverageOf(model, packs, policy)
          const held = asideKeys(policy.id, policy.rules, aside)
          const putAside = held.length
          const unanswered = said.raised.filter((check) => aside[`${policy.id}:${check.ruleId}`] === undefined)
          const addressed = said.of - unanswered.length - putAside
          return (
            <section key={id} className="policy__result" aria-label={policy.name}>
              <h3 className="policy__heading">{policy.name}</h3>
              <p className="policy__coverage">
                The drawing addresses {addressed} of its {said.of} {said.of === 1 ? 'check' : 'checks'} as it stands
                {putAside > 0 ? `, and ${putAside} ${putAside === 1 ? 'is' : 'are'} put to one side` : ''}.
              </p>
              {unanswered.map((check) => (
                <div key={check.ruleId} className="policy__question">
                  <p className="policy__asked">
                    <strong>{check.question}</strong> — {aboutOf(model, check.findings)}
                  </p>
                  <p className="policy__why">{check.why}</p>
                  {check.suggestion && <p className="policy__fix">Advice: {check.suggestion}</p>}
                  <PutAside policyId={policy.id} ruleId={check.ruleId} />
                </div>
              ))}
              {putAside > 0 && (
                <div className="policy__aside">
                  <p className="policy__aside-heading">Put to one side</p>
                  {held.map((key) => (
                    <p key={key} className="policy__aside-row">
                      {aside[key]} <button type="button" className="link-button" onClick={() => useUi.getState().setPolicyAside(key, '')}>Bring it back</button>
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

/** The aside keys of one policy's checks that have a reason. */
function asideKeys(policyId: string, rules: readonly { id: string }[], aside: Record<string, string>): string[] {
  return rules.map((rule) => `${policyId}:${rule.id}`).filter((key) => aside[key] !== undefined)
}

/** A check put aside here is said why, in words written where the question is. */
function PutAside({ policyId, ruleId }: { policyId: string; ruleId: string }) {
  const [reason, setReason] = useState('')
  return (
    <span className="policy__set-aside">
      <input
        type="text"
        className="text-input"
        id={`policy-aside-${policyId}-${ruleId}`}
        placeholder="Why is this not for this drawing?"
        aria-label={`Why "${ruleId}" is not for this drawing`}
        value={reason}
        onChange={(event) => setReason(event.target.value)}
      />
      <button type="button" className="button" disabled={reason.trim() === ''} onClick={() => {
        useUi.getState().setPolicyAside(`${policyId}:${ruleId}`, reason)
        setReason('')
      }}>
        Not for this drawing
      </button>
    </span>
  )
}
