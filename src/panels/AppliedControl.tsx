import { coverageOf, type Policy } from '../io/policy.ts'
import { policiesOf } from '../model/appliedPolicies.ts'
import { readPolicyRecords } from '../model/policyRecords.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import type { PackManifest } from '../packs/types.ts'
import { PolicyControl } from './PolicyControl.tsx'
import { SheetRecords } from './QuestionRecords.tsx'
import { policyResultLabels } from './policyStanding.ts'

/** A portfolio visit must resolve the applied check, even if a session copy has the same ID. */
export function AppliedControl({ edit, bundled }: {
  edit: (policy: Policy, field: string) => void
  bundled: readonly PackManifest[] | null
}) {
  const visit = useUi(state => state.checking)
  const diagram = useDiagrams(state => state.id)
  const model = useDiagram(state => state.model)
  const packs = useDiagram(state => state.packs)
  if (typeof visit === 'boolean') return null
  const [id, rule] = visit.check.split('/')
  const policy = policiesOf(model).find(p => p.id === id && p.version === visit.version)
  const index = policy?.rules.findIndex(r => r.id === rule) ?? -1
  if (diagram !== visit.diagram || !policy || index < 0) {
    return <p role="status">This control or its version is no longer available here. Scan again in All systems.</p>
  }
  const check = coverageOf(model, packs, policy, bundled ?? packs).checks[index]!
  const status = check.status === 'notRaised' && check.missingInformation ? 'missingInformation' : check.status
  const targets = new Set(check.status === 'raised' ? check.findings.map(f => f.targetId) : [])
  // Decisions can outlive the condition that originally raised a question.
  const { records, unread } = readPolicyRecords(model.policyRecords)
  for (const record of [...records, ...unread]) {
    if (record.policy === id && record.check === rule) targets.add(record.target)
  }
  const field = !check.control?.owner ? 'owner' : !check.control.reviewBy ? 'reviewBy' : !check.control.evidence ? 'evidence' : 'reviewBy'
  return <section className="policy__result" aria-label="Applied control">
    <h3 className="policy__heading" tabIndex={-1} data-first>{visit.check} · v{policy.version}</h3>
    <strong>{check.question}</strong>
    <p>{policyResultLabels[status]} · {check.why}</p>
    {check.control ? <PolicyControl control={check.control} expanded /> : <p>No control details recorded.</p>}
    {targets.size > 0 && <SheetRecords policy={policy} check={check.ruleId} findings={Array.from(targets, targetId => ({ targetId }))} />}
    <button className="button" type="button" id="change-control" onClick={() => edit(policy, `rules[${index}].control.${field}`)}>Change a copy of this control</button>
    <p className="share__note">This opens a copy of the whole policy. Review the version and changes before applying them to this diagram.</p>
  </section>
}
