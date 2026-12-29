import type { DecisionCheck, UnresolvedCheck } from '../rules/decisionCheck.ts'
import { unknownReasonSentence } from '../rules/decisionBindingWords.ts'

/*
 * What the review says about the bound decisions of a drawing (#1124): how many decisions were
 * checked against the drawing and over how many connections, that code is not checked, and each
 * check the drawing could not settle, with the decision it names a click away. A drawing without a
 * binding shows nothing here. What a check settled about a connection is a card, not this section.
 */

export function DecisionCheckCoverage({ check, onViewDecision }: { check: DecisionCheck; onViewDecision: (decisionId: string) => void }) {
  if (check.records === 0 && check.unresolved.length === 0) return null
  return (
    <section className="decision-check" aria-label="Decision checks">
      <p className="decision-check__summary">
        {count(check.records, 'decision', 'decisions')} checked against the drawing · {count(check.checked, 'connection', 'connections')} checked · code is not checked
      </p>
      {check.unresolved.length > 0 && (
        <ul className="decision-check__unresolved" aria-label={`${count(check.unresolved.length, 'unresolved decision check', 'unresolved decision checks')}`}>
          {check.unresolved.map((one, at) => {
            const decisionId = one.decisionId
            return (
              <li key={unresolvedKey(one, at)}>
                {unresolvedWords(one)}
                {decisionId !== undefined && (
                  <button type="button" className="link-button decision-check__view" onClick={() => onViewDecision(decisionId)}>
                    View decision {decisionId}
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

/** The key one unresolved entry is known by while it is on screen: its decision or its place in the list. */
function unresolvedKey(one: UnresolvedCheck, at: number): string {
  return one.decisionId === undefined ? `record-${one.at ?? at}` : `decision-${one.decisionId}`
}

function unresolvedWords(one: UnresolvedCheck): string {
  const where = one.decisionId === undefined ? `Record ${one.at ?? 0}` : `Decision ${one.decisionId}`
  return `${where} cannot be checked: ${one.reasons.map(unknownReasonSentence).join(' ')}`
}
