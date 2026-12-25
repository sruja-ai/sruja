import { Suspense, useState } from 'react'
import { isPolicyPack } from '../model/appliedPolicies.ts'
import type { Question } from '../rules/engine.ts'
import type { Policy } from '../rules/policyFormat.ts'
import type { Finding } from '../rules/types.ts'
import { useDiagram } from '../state/store.ts'
import { lazyPart } from './lazyPart.ts'

/* The evidence and decisions of policy checks, in the review and the policy sheet. They are fetched when they are first shown and are no part of the first load. A part that cannot be fetched says so in its place. */

const renderUnavailable = () => <p className="policy__said" role="status">Evidence and decisions could not be loaded. Reload the page to see them.</p>
const Loading = () => <p className="policy__said" role="status">Loading evidence and decisions…</p>
const CheckRecords = lazyPart(() => import('./PolicyRecords.tsx').then((part) => ({ default: part.CheckRecords })))
const SheetCheckRecords = lazyPart(() => import('./PolicyRecords.tsx').then((part) => ({ default: part.SheetCheckRecords })))
const OtherPolicyRecords = lazyPart(() => import('./PolicyRecords.tsx').then((part) => ({ default: part.OtherPolicyRecords })))

/** How the check of a policy question stands, on its card. Nothing for a question no policy asks. */
export function QuestionRecords({ question }: { question: Question }) {
  if (!isPolicyPack({ id: question.packId })) return null
  // The check runs under the id `<policy>/<check>`, and neither id can hold a slash. See `appliedPolicyPacks`.
  const [policy, check] = question.ruleId.split('/') as [string, string]
  return <Suspense fallback={<Loading />}><CheckRecords policy={policy} check={check} findings={question.findings} renderUnavailable={renderUnavailable} /></Suspense>
}

/** How a check stands, in the policy sheet. */
export function SheetRecords(props: { policy: Policy; check: string; findings: readonly Pick<Finding, 'targetId'>[] }) {
  return <Suspense fallback={<Loading />}><SheetCheckRecords {...props} renderUnavailable={renderUnavailable} /></Suspense>
}

/** The records that no card shows. It stays once a diagram had records, so that removing the last can be undone where it was done. */
export function OtherRecords() {
  const hasRecords = useDiagram((state) => state.model.policyRecords !== undefined)
  const [had, setHad] = useState(hasRecords)
  if (hasRecords && !had) setHad(true)
  return (had || hasRecords) && <Suspense fallback={<Loading />}><OtherPolicyRecords renderUnavailable={renderUnavailable} /></Suspense>
}
