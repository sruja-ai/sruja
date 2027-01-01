import { useId, useState } from 'react'
import type { DatabaseAccessBinding } from '../model/databaseAccess.ts'
import { bindingOptions } from '../model/bindingOptions.ts'
import { readDecisionBindings } from '../model/decisionBindings.ts'
import type { Decision } from '../model/types.ts'
import { blockName } from '../rules/decisionBindingWords.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { editingLocked, viewOnlyChrome } from '../state/editingLock.ts'
import { bindingPreviewLines, boundStatusLines } from './decisionBindingForm.ts'

/*
 * The check of one decision against the drawing (#1124), beside the decision in the Decisions
 * section. A person picks the database and the one service the decision permits, reads what that
 * means for the drawing as it stands, and confirms; nothing is written before that. A bound decision
 * says what it checks, and stops only on a second click. When the decision is superseded, the check
 * is unresolved until a person binds the replacement or stops it; nothing moves the binding on its own.
 */

export function DecisionBinding({ decision }: { decision: Decision }) {
  const bindings = useDiagram((state) => state.model.decisionBindings)
  const model = useDiagram((state) => state.model)
  const packs = useDiagram((state) => state.packs)
  // While the diagram is only looked at, or presented, nothing here changes it; what is checked can still be read.
  const locked = useUi((state) => editingLocked(state) || state.presenting !== null)
  const viewOnly = useUi((state) => viewOnlyChrome(state) || state.presenting !== null)
  const binding = readDecisionBindings(bindings).bindings.find((one) => one.decisionId === decision.id)
  const [form, setForm] = useState<'none' | 'new' | 'replace'>('none')
  const [stopping, setStopping] = useState(false)

  if (binding === undefined) {
    if (decision.status !== 'accepted') return null
    if (locked) return viewOnly ? <p className="decisions__empty">This diagram is view-only. Switch to editing to check the decision against the drawing.</p> : null
    // Bound from its own row, a decision that replaced another takes that one's record away in the same change — only when the other is marked superseded, since a file edited by hand can claim a replacement the team has not made.
    const replaced = model.decisions?.find((one) => one.id === decision.supersedes && one.status === 'superseded')?.id
    return form === 'none' ? (
      <button type="button" className="link-button decisions__supersede" onClick={() => setForm('new')}>
        Check this decision against the drawing
      </button>
    ) : (
      <BindingForm decisionId={decision.id} replaces={replaced} onDone={() => setForm('none')} />
    )
  }

  const superseded = decision.status === 'superseded'
  const successor = superseded ? model.decisions?.find((one) => one.supersedes === decision.id && one.status === 'accepted') : undefined
  const stop = () => {
    useDiagram.getState().unbindDecision(decision.id)
    setStopping(false)
  }

  return (
    <div className="decision-binding">
      {superseded ? (
        <p className="form__notice">This decision was superseded, so its check is unresolved.</p>
      ) : (
        <p className="decisions__words decision-binding__title">Checked against the drawing</p>
      )}
      <ul className="decision-binding__lines">
        {boundStatusLines(model, binding, packs).map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      {form === 'none' && !locked && (
        <>
          <div className="decisions__actions">
            {successor !== undefined && (
              <button type="button" className="button" onClick={() => setForm('replace')}>
                Check the replacement decision
              </button>
            )}
            {!stopping && (
              <button type="button" className="link-button decisions__supersede" onClick={() => setStopping(true)}>
                Stop checking this decision
              </button>
            )}
          </div>
          {stopping && (
            <div className="decisions__form">
              <p className="form__notice">Stop checking who reaches straight into {blockName(model, binding.databaseId)}? Nothing else changes.</p>
              <div className="decisions__actions">
                <button type="button" className="button" onClick={stop}>
                  Stop the check
                </button>
                <button type="button" className="button" onClick={() => setStopping(false)}>
                  Keep checking
                </button>
              </div>
            </div>
          )}
        </>
      )}
      {form !== 'none' && !locked && <BindingForm decisionId={successor?.id ?? decision.id} replaces={decision.id} onDone={() => setForm('none')} />}
    </div>
  )
}

function BindingForm({ decisionId, replaces, onDone }: { decisionId: string; replaces?: string; onDone: () => void }) {
  const model = useDiagram((state) => state.model)
  const packs = useDiagram((state) => state.packs)
  const id = useId()
  const [databaseId, setDatabaseId] = useState('')
  const [serviceId, setServiceId] = useState('')
  const pending: DatabaseAccessBinding | undefined =
    databaseId === '' || serviceId === '' ? undefined : { version: 1, decisionId, serviceId, databaseId }

  const confirm = () => {
    if (pending === undefined) return
    useDiagram.getState().bindDecision(pending, replaces)
    onDone()
  }

  return (
    <div className="decisions__form decision-binding__form">
      <div className="field">
        <label className="field__label" htmlFor={`${id}-database`}>
          Database
        </label>
        <select id={`${id}-database`} className="text-input" aria-label="Database" value={databaseId} onChange={(event) => setDatabaseId(event.target.value)}>
          <option value="">Choose a database</option>
          {bindingOptions(model, 'database', packs).map((one) => (
            <option key={one.id} value={one.id}>
              {one.name}
            </option>
          ))}
        </select>
      </div>
      <div className="field">
        <label className="field__label" htmlFor={`${id}-service`}>
          The one service permitted
        </label>
        <select id={`${id}-service`} className="text-input" aria-label="The one service permitted" value={serviceId} onChange={(event) => setServiceId(event.target.value)}>
          <option value="">Choose the one service permitted</option>
          {bindingOptions(model, 'service', packs).map((one) => (
            <option key={one.id} value={one.id}>
              {one.name}
            </option>
          ))}
        </select>
      </div>
      {pending !== undefined && (
        <ul className="decision-binding__lines decision-binding__preview">
          {bindingPreviewLines(model, pending, packs).map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      )}
      <div className="decisions__actions">
        <button type="button" className="button" disabled={pending === undefined} onClick={confirm}>
          Confirm
        </button>
        <button type="button" className="button" onClick={onDone}>
          Put it away
        </button>
      </div>
    </div>
  )
}
