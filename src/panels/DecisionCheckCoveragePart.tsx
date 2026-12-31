import { useState } from 'react'
import { bindingOfRecord } from '../model/decisionBindings.ts'
import type { Model } from '../model/types.ts'
import type { DecisionCheck, UnresolvedCheck } from '../rules/decisionCheck.ts'
import { unknownReasonSentence } from '../io/decisionBindingSentences.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { editingLocked } from '../state/editingLock.ts'
import { viewDecisionOf } from './decisionCheckNavigation.ts'

/*
 * What the review says about the bound decisions of a drawing (#1124): how many decisions were
 * checked against the drawing and over how many connections, that code is not checked, and each
 * check the drawing could not settle, with the decision it names a click away and a record that does
 * not read a click from being taken out. A connection the check could not read is counted here and
 * left to its card. A drawing without a binding shows nothing here.
 */

export function DecisionCheckCoveragePart({
  check,
  onViewDecision,
  onRemoveRecord,
  onStopDecision,
}: {
  check: DecisionCheck
  /** Opens the decision where it was recorded. By default, the review's own way to it. */
  onViewDecision?: (decisionId: string) => void
  /** Takes out the record of the list that does not read, by its place. One undo step. By default, the store's own action. */
  onRemoveRecord?: (at: number) => void
  /** Stops checking a decision with duplicate records or a missing target. One undo step. By default, the store's own action. */
  onStopDecision?: (decisionId: string) => void
}) {
  const model = useDiagram((state) => state.model)
  // While the diagram is only looked at, or presented, nothing here changes it; what is checked can still be read.
  const canRemove = useUi((state) => !editingLocked(state) && state.presenting === null)
  const [stopping, setStopping] = useState<string | null>(null)
  const view = onViewDecision ?? ((decisionId: string) => viewDecisionOf(model, decisionId))
  const remove = onRemoveRecord ?? ((at: number) => useDiagram.getState().removeBindingRecord(at))
  const stop = onStopDecision ?? ((decisionId: string) => useDiagram.getState().unbindDecision(decisionId))
  if (check.records === 0 && check.unresolved.length === 0) return null
  const unreadConnections = check.unresolved.filter((one) => one.edgeId !== undefined).length
  const unsettled = check.unresolved.filter((one) => one.edgeId === undefined)
  return (
    <section className="decision-check" aria-label="Decision checks">
      <p className="decision-check__summary">
        {check.standing === 'holds' && 'No conflict in this drawing · '}
        {count(check.records, 'decision', 'decisions')} checked against the drawing · {count(check.checked, 'connection', 'connections')} checked
        {unreadConnections > 0 && ` · ${count(unreadConnections, 'connection', 'connections')} could not be read`}
        {check.standing === 'holds' ? ' · code unverified' : ' · code is not checked'}
      </p>
      {unsettled.length > 0 && (
        <ul className="decision-check__unresolved" aria-label={count(unsettled.length, 'unresolved decision check', 'unresolved decision checks')}>
          {unsettled.map((one, at) => {
            const decisionId = one.decisionId
            const place = one.at
            const reachable = decisionId !== undefined && decisionReachable(model, decisionId)
            const canStop = decisionId !== undefined && (!reachable || one.reasons.includes('duplicate-record')) && canRemove && hasReadableBinding(model, decisionId)
            return (
              <li key={unresolvedKey(one, at)}>
                {unresolvedWords(one)}
                {decisionId !== undefined && (onViewDecision !== undefined || reachable) && (
                  <button type="button" className="link-button decision-check__view" onClick={() => view(decisionId)}>
                    View decision {decisionId}
                  </button>
                )}
                {canStop && stopping !== decisionId && (
                  <button type="button" className="link-button decision-check__view" onClick={() => setStopping(decisionId)}>
                    Stop checking this decision
                  </button>
                )}
                {canStop && stopping === decisionId && (
                  <div className="decisions__form">
                    <p className="form__notice">Stop checking decision {decisionId}? Nothing else changes.</p>
                    <div className="decisions__actions">
                      <button type="button" className="button" onClick={() => { stop(decisionId); setStopping(null) }}>
                        Stop the check
                      </button>
                      <button type="button" className="button" onClick={() => setStopping(null)}>
                        Keep checking
                      </button>
                    </div>
                  </div>
                )}
                {decisionId === undefined && place !== undefined && canRemove && (
                  <button type="button" className="link-button decision-check__view" onClick={() => remove(place)}>
                    Remove this record
                  </button>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

function count(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`
}

/** The key one unresolved entry is known by while it is on screen: its decision, its connection, or its place in the list. */
function unresolvedKey(one: UnresolvedCheck, at: number): string {
  return one.decisionId === undefined ? `record-${one.at ?? at}` : `decision-${one.decisionId}-${one.edgeId ?? ''}`
}

function unresolvedWords(one: UnresolvedCheck): string {
  const where = one.decisionId === undefined ? `Record ${one.at ?? 0}` : `Decision ${one.decisionId}`
  return `${where} cannot be checked: ${one.reasons.map(unknownReasonSentence).join(' ')}`
}

/** True when the decision is still recorded and the block, connection, or diagram it was recorded on still exists. */
function decisionReachable(model: Model, decisionId: string): boolean {
  const target = model.decisions?.find((one) => one.id === decisionId)?.target
  if (target === undefined) return false
  return target === 'diagram' || model.nodes.some((one) => one.id === target) || model.edges.some((one) => one.id === target)
}

/** True when the drawing holds at least one version-1 binding record that reads as this decision (including duplicates). */
function hasReadableBinding(model: Model, decisionId: string): boolean {
  return Array.isArray(model.decisionBindings) && model.decisionBindings.some((record) => bindingOfRecord(record)?.decisionId === decisionId)
}
