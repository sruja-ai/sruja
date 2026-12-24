import { fieldsOfEdge, fieldsOfNode } from '../packs/properties.ts'
import type { PackManifest, PropField } from '../packs/types.ts'
import type { ConditionRule, Severity } from '../rules/types.ts'
import { PolicyControlEditor } from './PolicyControlEditor.tsx'
import { PolicyEditorField } from './PolicyEditorField.tsx'
import { comparisons, newPart, type CheckDraft, type Part, type Problems, type Operator } from './policyDraft.ts'

type Props = {
  check: CheckDraft
  index: number
  packs: readonly PackManifest[]
  problems: Problems
  change: (check: CheckDraft, focus?: string) => void
  remove: () => void
}

export function PolicyCheckEditor({ check, index, packs, problems, change, remove }: Props) {
  const { rule, mode, parts } = check
  const base = `rules[${index}]`
  const edit = (patch: Partial<ConditionRule>) => change({ ...check, rule: { ...rule, ...patch } })
  const text = (key: 'id' | 'question' | 'why' | 'suggestion', label: string) => (
    <PolicyEditorField id={`${base}.${key}`} label={label} value={rule[key] ?? ''} problem={problems[`${base}.${key}`]}
      onChange={(value) => edit({ [key]: value })} />
  )
  const palette = packs.flatMap((pack) => pack.palette ?? [])
  const targets = new Map([['node', 'All blocks'], ['edge', 'All connections']])
  for (const entry of palette) targets.set(entry.type, entry.label)
  for (const type of rule.appliesTo) if (!targets.has(type)) targets.set(type, type)
  const properties = new Map<string, PropField>()
  for (const type of rule.appliesTo) {
    const types = type === 'node' || type.startsWith('#') ? palette.map((entry) => entry.type) : [type]
    for (const target of types) {
      const fields = target === 'edge' ? fieldsOfEdge(packs) : fieldsOfNode(packs, target)
      for (const field of fields) if (!properties.has(field.key)) properties.set(field.key, field)
    }
  }
  // Policies can also read an owner property from a diagram file without a pack defining it.
  if (!properties.has('owner')) properties.set('owner', { key: 'owner', label: 'Owner', type: 'text' })
  const match = mode === 'single' ? 'all' : mode
  const setMode = (next: string) => {
    change({ ...check, mode: next === 'always' ? 'always' : next === 'any' ? 'any' : 'all', parts: parts.length ? parts : [newPart()] })
  }
  return (
    <fieldset className="policy-editor__check">
      <legend className="policy__heading">Check {index + 1}</legend>
      {text('question', 'Question')}
      {text('why', 'Why ask this?')}
      {text('suggestion', 'Advice (optional)')}
      <div className="policy-editor__grid">
        <PolicyEditorField id={`${base}.severity`} label="Severity" value={rule.severity} onChange={(severity) => edit({ severity: severity as Severity })}>
          <option value="info">Information</option>
          <option value="warn">Warning</option>
          <option value="high">High</option>
        </PolicyEditorField>
        {rule.appliesTo.map((type, at) => (
          <PolicyEditorField key={at} id={`${base}.target${at}`} label={at ? 'Also applies to' : 'Applies to'} value={type}
            onChange={(value) => {
              const appliesTo = value ? rule.appliesTo.with(at, value) : rule.appliesTo.filter((_, i) => i !== at)
              change({ ...check, rule: { ...rule, appliesTo } }, value ? undefined : `${base}.target0`)
            }}>
            {at > 0 && <option value="">Remove this target</option>}
            {[...targets].map(([key, label]) => <option key={key} value={key} disabled={type !== key && rule.appliesTo.includes(key)}>{label}</option>)}
          </PolicyEditorField>
        ))}
      </div>
      <div className="policy-editor__actions">
        <button type="button" className="link-button" onClick={() => {
          const next = [...targets.keys()].find((type) => !rule.appliesTo.includes(type))
          if (next) change({ ...check, rule: { ...rule, appliesTo: [...rule.appliesTo, next] } }, `${base}.target${rule.appliesTo.length}`)
        }}>Add another target</button>
        <button type="button" className="link-button" onClick={() => edit({ appliesTo: ['node', 'edge'] })}>Apply to everything</button>
      </div>
      {mode === 'kept' ? <p className="dialog__text">This condition cannot be edited here. It will be kept unchanged.</p> : (
        <details open={rule.when !== undefined}>
          <summary>Conditions · {mode === 'always' ? 'Always ask' : 'Ask when…'}</summary>
          <PolicyEditorField id={`${base}.mode`} label="Ask this question" value={match} onChange={setMode}>
            <option value="always">Always</option>
            <option value="all">When all conditions are true</option>
            <option value="any">When any condition is true</option>
          </PolicyEditorField>
          {mode !== 'always' && <>
            {parts.map((part, at) => (
              <Comparison key={at} path={`${base}.part${at}`} part={part} properties={properties} problems={problems}
                change={(next) => change({ ...check, parts: parts.with(at, next) })}
                remove={() => change({ ...check, mode: parts.length === 1 ? 'always' : mode, parts: parts.filter((_, i) => i !== at) }, `${base}.mode`)} />
            ))}
            <button type="button" className="link-button" onClick={() => change({ ...check, mode: match, parts: [...parts, newPart()] }, `${base}.part${parts.length}.prop`)}>Add condition</button>
          </>}
        </details>
      )}
      <PolicyControlEditor check={check} index={index} problems={problems} change={change} />
      <details><summary>Check ID</summary>{text('id', 'Check ID')}</details>
      <button type="button" className="link-button" onClick={remove}>Remove check {index + 1}</button>
    </fieldset>
  )
}

function Comparison({ part, path, properties, change, remove, problems }: {
  part: Part
  path: string
  properties: Map<string, PropField>
  change: (part: Part) => void
  remove: () => void
  problems: Problems
}) {
  const { prop, operator, value, type } = part
  const field = properties.get(prop)
  const presence = operator === 'isEmpty' || operator === 'isSet'
  const options = field?.type === 'enum' ? field.options : []
  const choose = (next: Operator) => {
    if (next === 'isEmpty' || next === 'isSet') change({ ...newPart(), prop, operator: next })
    else if (field?.type === 'boolean') change({ prop, operator: next, type: 'boolean', value: 'true' })
    else if (field?.type === 'number' || (next !== 'eq' && next !== 'ne')) change({ prop, operator: next, type: 'number', value: '' })
    else change({ prop, operator: next, type: 'text', value: options[0]?.value ?? '' })
  }
  const choices = type === 'boolean' ? [{ value: 'true', label: 'Yes' }, { value: 'false', label: 'No' }] : type === 'text' ? options : []
  const input = { id: `${path}.value`, label: presence ? 'Expected result' : 'Value', value, problem: problems[`${path}.value`], onChange: (next: string) => change({ ...part, value: next }) }
  return (
    <div className="policy-editor__part">
      <div className="policy-editor__grid">
        <PolicyEditorField id={`${path}.prop`} label="Property" value={prop} problem={problems[`${path}.prop`]}
          hint={prop === 'owner' ? 'Reads the owner property, separate from Owner in About.' : undefined}
          onChange={(next) => change({ ...newPart(), prop: next })}>
          <option value="">Choose a property</option>
          {prop && !field && <option value={prop}>{prop}</option>}
          {[...properties.values()].map((one) => <option key={one.key} value={one.key}>{one.label}</option>)}
        </PolicyEditorField>
        <PolicyEditorField id={`${path}.operator`} label="Comparison" value={operator} onChange={(next) => choose(next as Operator)}>
          {Object.entries(comparisons).map(([key, label]) => {
            const available = key === operator || key === 'isEmpty' || key === 'isSet' || field?.type === 'number' ||
              (field?.type !== 'multienum' && (key === 'eq' || key === 'ne'))
            return available && <option key={key} value={key}>{label}</option>
          })}
        </PolicyEditorField>
        {choices.length ? (
          <PolicyEditorField {...input}>
            {!choices.some((choice) => choice.value === value) && <option value={value}>{value}</option>}
            {choices.map((choice) => <option key={choice.value} value={choice.value}>{choice.label}</option>)}
          </PolicyEditorField>
        ) : <PolicyEditorField {...input} />}
      </div>
      <button type="button" className="link-button" onClick={remove}>Remove condition</button>
    </div>
  )
}
