import { isRecord, isText } from '../model/guards.ts'
import { controlFields } from '../rules/policyControl.ts'
import type { ControlField } from '../rules/policyControl.ts'
import { PolicyEditorField } from './PolicyEditorField.tsx'
import { withControlField, withoutControl } from './policyDraft.ts'
import type { CheckDraft, Problems } from './policyDraft.ts'

const HINTS: Partial<Record<ControlField, string>> = {
  source: 'Where the control comes from, such as a standard or a clause. Text, not a link.',
  evidence: 'What a reviewer should ask to see.',
  reviewBy: 'A calendar date, written YYYY-MM-DD, by which to look at this control again.',
}

/** Returns a value of a policy as the editor shows it: text as it is, and anything else as the file has it. */
const shownText = (written: unknown): string => (written === undefined ? '' : isText(written) ? written : JSON.stringify(written))

/**
 * The control of one check in the policy editor: a closed part with the six fields, each showing what the policy wrote
 * and the problem with it, if any. Nothing is changed until a person writes in a field, and a field left empty is left
 * out of the file. A control that is not an object has no fields to show, so it is said as it is and can be removed.
 */
export function PolicyControlEditor({ check, index, problems, change }: {
  check: CheckDraft
  index: number
  problems: Problems
  change: (check: CheckDraft, focus?: string) => void
}) {
  const { rule } = check
  const base = `rules[${index}].control`
  // A saved diagram may hold a control of any kind: the type says only what a policy should write.
  const written: unknown = rule.control
  const control = isRecord(written) ? written : {}
  const known = new Set<string>(controlFields.map(([field]) => field))
  const kept = Object.keys(control).filter((key) => !known.has(key))
  const invalid = problems[base] !== undefined

  const problemOf = (field: ControlField): string | undefined => {
    const problem = problems[`${base}.${field}`]
    const isOtherThanText = control[field] !== undefined && !isText(control[field])
    return problem && isOtherThanText ? `${problem}: write it again, or clear the field` : problem
  }

  return (
    <details className="policy-editor__control">
      {/* The heading carries the problem of a control that is not an object, so the editor's first invalid control is found. */}
      <summary id={base} {...(invalid ? { 'aria-invalid': true, 'aria-describedby': `${base}-note` } : {})}>Where this comes from</summary>
      {written === undefined || isRecord(written) ? (
        <div className="policy-editor__grid">
          {controlFields.map(([field, label]) => (
            <PolicyEditorField key={field} id={`${base}.${field}`} label={label} value={shownText(control[field])} problem={problemOf(field)}
              multiline={field !== 'reviewBy'} hint={HINTS[field]} onChange={(text) => change({ ...check, rule: withControlField(rule, field, text) })} />
          ))}
        </div>
      ) : (
        <>
          <p id={`${base}-note`} className="field__problem">This must be an object with the fields of a control. The policy has {JSON.stringify(written)} here.</p>
          <button type="button" className="link-button" onClick={() => change({ ...check, rule: withoutControl(rule) }, `${base}.source`)}>Remove it and start again</button>
        </>
      )}
      {kept.length > 0 && <p className="field__hint">Other details are kept as they are: {kept.join(', ')}.</p>}
    </details>
  )
}
