import { turnedOffQuestions } from '../model/appliedPolicies.ts'
import { plural } from '../model/summary.ts'
import { useDiagram } from '../state/store.ts'

/** Says which questions the policies of the diagram turn off, so one that is not asked is not mistaken for one that was settled. */
export function TurnedOffQuestions() {
  const packs = useDiagram((state) => state.packs)
  const off = turnedOffQuestions(packs)
  if (off.length === 0) return null
  return (
    <details className="policy__said">
      <summary>{plural(off.length, 'question')} turned off by a policy</summary>
      <ul className="policy__changes">
        {off.map(({ ruleId, question, policy, blocks }) => (
          <li key={`${policy}:${ruleId}`}>
            {question} ({policy}){blocks && ' It is still raised where it blocks.'}
          </li>
        ))}
      </ul>
    </details>
  )
}
