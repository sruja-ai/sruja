import { lazy, Suspense, useState } from 'react'
import { isPolicyPack } from '../model/appliedPolicies.ts'
import type { Question } from '../rules/engine.ts'
import { useDiagram } from '../state/store.ts'

/* The evidence and decisions of policy checks in the review. They are fetched when a diagram has a policy question or records, and are no part of the first load. */

const Unavailable = () => <p className="policy__said" role="status">Evidence and decisions could not be loaded. Reload the page to see them.</p>
const unavailable = () => ({ default: Unavailable })
const CheckRecords = lazy(() => import('./PolicyRecords.tsx').then((part) => ({ default: part.CheckRecords }), unavailable))
const OtherPolicyRecords = lazy(() => import('./PolicyRecords.tsx').then((part) => ({ default: part.OtherPolicyRecords }), unavailable))

/** How the check of a policy question stands, on its card. Nothing for a question no policy asks. */
export function QuestionRecords({ question }: { question: Question }) {
  if (!isPolicyPack({ id: question.packId })) return null
  // The check runs under the id `<policy>/<check>`, and neither id can hold a slash. See `appliedPolicyPacks`.
  const [policy, check] = question.ruleId.split('/') as [string, string]
  return <Suspense fallback={null}><CheckRecords policy={policy} check={check} findings={question.findings} /></Suspense>
}

/** The records that no card shows. It stays once a diagram had records, so that removing the last can be undone where it was done. */
export function OtherRecords() {
  const hasRecords = useDiagram((state) => state.model.policyRecords !== undefined)
  const [had, setHad] = useState(hasRecords)
  if (hasRecords && !had) setHad(true)
  return (had || hasRecords) && <Suspense fallback={null}><OtherPolicyRecords /></Suspense>
}
