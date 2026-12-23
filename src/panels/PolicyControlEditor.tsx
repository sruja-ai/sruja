import { isRecord, isText } from '../model/guards.ts'
import { controlFields } from '../rules/policyControl.ts'
import type { ControlField } from '../rules/policyControl.ts'
import { PolicyEditorField } from './PolicyEditorField.tsx'
import { withControlField } from './policyDraft.ts'
import type { CheckDraft, Problems } from './policyDraft.ts'

const HINTS: Partial<Record<ControlField, string>> = {
  source: 'Where the control comes from, such as a standard or a clause. Text, not a link.',
  evidence: 'What a reviewer should ask to see.',
  reviewBy: 'A calendar date, written YYYY-MM-DD, by which to look at this control again.',
}

/**
 * The control of one check in the policy editor: a closed part with the six fields, each showing what the policy wrote
 * and nothing where it cannot be read. A field left empty is left out of the file. What the part does not show of the
 * control is kept as the policy wrote it, and the part says so.
 */
export function PolicyControlEditor({ check, index, problems, change }: {
  check: CheckDraft
  index: number
  problems: Problems
  change: (check: CheckDraft, focus?: string) => void
}) {
  const { rule } = check
  const base = `rules[${index}].control`
  // The draft holds the control as the editor keeps it: each field is text, read from the file or written here.
  const written = (field: ControlField): string => {
    const value = isRecord(rule.control) ? rule.control[field] : undefined
    return isText(value) ? value : ''
  }
  const problem = problems[base]
  const known = new Set<string>(controlFields.map(([field]) => field))
  const kept = isRecord(rule.control) ? Object.keys(rule.control).filter((key) => !known.has(key)) : []
  return (
    <details className="policy-editor__control">
      {/* The heading carries the problem of a control that is not an object, so the editor's first invalid control is found. */}
      <summary id={base} {...(problem ? { 'aria-invalid': true, 'aria-describedby': `${base}-note` } : {})}>Where this comes from</summary>
      {problem && <span id={`${base}-note`} className="field__problem" role="alert">{problem}</span>}
      {controlFields.map(([field, label]) => (
        <PolicyEditorField key={field} id={`${base}.${field}`} label={label} value={written(field)} problem={problems[`${base}.${field}`]}
          hint={HINTS[field]} onChange={(text) => change({ ...check, rule: withControlField(rule, field, text) })} />
      ))}
      {kept.length > 0 && <p className="field__hint">Other details are kept as they are: {kept.join(', ')}.</p>}
    </details>
  )
}
