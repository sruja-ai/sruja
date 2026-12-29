import type { DecisionCheck, UnresolvedCheck } from '../rules/decisionCheck.ts'
import { unknownReasonSentence } from '../io/decisionBindingSentences.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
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
}: {
  check: DecisionCheck
  /** Opens the decision where it was recorded. By default, the review's own way to it. */
  onViewDecision?: (decisionId: string) => void
  /** Takes out the record of the list that does not read, by its place. One undo step. By default, the store's own action. */
  onRemoveRecord?: (at: number) => void
}) {
  const model = useDiagram((state) => state.model)
  // While the diagram is only looked at, or presented, nothing here changes it; what is checked can still be read.
  const canRemove = useUi((state) => !state.viewOnly && state.presenting === null)
  const view = onViewDecision ?? ((decisionId: string) => viewDecisionOf(model, decisionId))
  const remove = onRemoveRecord ?? ((at: number) => useDiagram.getState().removeBindingRecord(at))
  if (check.records === 0 && check.unresolved.length === 0) return null
  const unreadConnections = check.unresolved.filter((one) => one.edgeId !== undefined).length
  const unsettled = check.unresolved.filter((one) => one.edgeId === undefined)
  return (
    <section className="decision-check" aria-label="Decision checks">
      <p className="decision-check__summary">
        {count(check.records, 'decision', 'decisions')} checked against the drawing · {count(check.checked, 'connection', 'connections')} checked
        {unreadConnections > 0 && ` · ${count(unreadConnections, 'connection', 'connections')} could not be read`} · code is not checked
      </p>
      {unsettled.length > 0 && (
        <ul className="decision-check__unresolved" aria-label={count(unsettled.length, 'unresolved decision check', 'unresolved decision checks')}>
          {unsettled.map((one, at) => {
            const decisionId = one.decisionId
            const place = one.at
            return (
              <li key={unresolvedKey(one, at)}>
                {unresolvedWords(one)}
                {decisionId !== undefined && (
                  <button type="button" className="link-button decision-check__view" onClick={() => view(decisionId)}>
                    View decision {decisionId}
                  </button>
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
