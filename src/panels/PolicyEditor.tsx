import { useImperativeHandle, useLayoutEffect, useState, type Ref } from 'react'
import { downloadBlob } from '../io/importExport.ts'
import { aboutOf, coverageOf, type Policy } from '../io/policy.ts'
import { policiesOf, policyPackId } from '../model/appliedPolicies.ts'
import { useDiagram } from '../state/store.ts'
import { useBundledPacks } from '../state/bundledPacks.ts'
import { useUi } from '../state/ui.ts'
import { PolicyEditorField } from './PolicyEditorField.tsx'
import { PolicyCheckEditor } from './PolicyCheckEditor.tsx'
import { availableId, draftOf, newCheck, readDraft, type PolicyDraft } from './policyDraft.ts'
import { admitPolicy, standard } from './policyImport.ts'
import { policyResultLabels } from './policyStanding.ts'
import './policy-editor.css'

const reserved = standard.offered.map(({ policy }) => policy)

export function PolicyEditor({ source, leave, close, back, initialField }: {
  initialField?: string
  source?: Policy
  leave: Ref<() => void>
  close: () => void
  back: (policy?: Policy) => void
}) {
  const model = useDiagram((state) => state.model)
  const packs = useDiagram((state) => state.packs)
  const bundled = useBundledPacks()
  const imported = useUi((state) => state.importedPolicies)
  const [saved, setSaved] = useState(() => {
    const ids = new Set([...policiesOf(model), ...reserved, ...imported.map(({ policy }) => policy)].map((policy) => policy.id))
    const id = !source ? availableId('team-policy', ids) : reserved.some((item) => item.id === source.id) ? availableId(`${source.id}-copy`, ids) : source.id
    return draftOf(id, source)
  })
  const [draft, setDraft] = useState(saved)
  const [leaving, setLeaving] = useState<'close' | 'back'>()
  const [tried, setTried] = useState(false)
  const [preview, setPreview] = useState<Policy>()
  const [message, setMessage] = useState('')
  const [focus, setFocus] = useState({ id: initialField ?? 'name' })
  const problems = tried ? readDraft(draft, reserved).problems : {}
  const change = (patch: Partial<PolicyDraft>, id?: string) => {
    setDraft({ ...draft, ...patch })
    setPreview(undefined)
    setMessage('')
    if (id) setFocus({ id })
  }
  useLayoutEffect(() => {
    const target = focus.id ? document.getElementById(focus.id) ?? document.getElementById('name') : document.querySelector<HTMLElement>('.policy-editor [aria-invalid="true"]')
    const details = target?.closest('details')
    if (details) details.open = true
    target?.focus()
    target?.scrollIntoView({ block: 'nearest' })
  }, [focus])

  const keep = () => {
    setLeaving(undefined)
    setFocus({ id: 'name' })
  }
  const request = (to: 'close' | 'back') => {
    if (leaving) return keep()
    if (JSON.stringify(saved) === JSON.stringify(draft)) return to === 'close' ? close() : back()
    setLeaving(to)
    setFocus({ id: 'policy-keep' })
  }
  useImperativeHandle(leave, () => () => request('close'))

  const finish = (action: 'preview' | 'download' | 'use') => {
    const { policy } = readDraft(draft, reserved)
    if (!policy) {
      setTried(true)
      setFocus({ id: '' })
      return
    }
    if (action === 'preview') {
      setPreview(policy)
      setFocus({ id: 'policy-preview' })
    } else if (action === 'download') {
      downloadBlob(new Blob([JSON.stringify(policy, null, 2)], { type: 'application/json' }), `${policy.id}.json`)
      setSaved(draft)
      setMessage('Policy file offered for download.')
      setFocus({ id: 'policy-download' })
    } else {
      const result = admitPolicy(policy, 'Written in this session')
      if (result.ok) back(policy)
      else setMessage(result.said)
    }
  }
  if (leaving) return (
    <div role="alert">
      <p className="dialog__text">This policy has unsaved changes.</p>
      <div className="policy-editor__actions">
        <button type="button" className="button button--primary" id="policy-keep" onClick={keep}>Keep editing</button>
        <button type="button" className="button" onClick={() => leaving === 'close' ? close() : back()}>Discard changes</button>
      </div>
    </div>
  )

  const text = (key: 'id' | 'name' | 'maintainer' | 'description' | 'version', label: string) => (
    <PolicyEditorField id={key} label={label} value={draft[key]} problem={problems[key]} onChange={(value) => change({ [key]: value })} />
  )
  const questions = new Map<string, string>()
  for (const pack of packs) {
    if (pack.id === policyPackId(draft.id)) continue
    for (const rule of pack.rules ?? []) {
      if (rule.kind !== 'invariant') questions.set(rule.id, `${pack.name} · ${rule.question}`)
    }
  }
  const off = draft.turnsOff ?? []
  for (const id of off) if (!questions.has(id)) questions.set(id, `${id} (from the original policy)`)
  const existing = imported.find(({ policy }) => policy.id === draft.id)
  return (
    <div className="policy policy-editor">
      <div className="policy-editor__actions">
        <h3 className="policy__heading">{source ? `Change a copy of ${source.name}` : 'New policy'}</h3>
        <button type="button" className="link-button" onClick={() => request('back')}>Back to policies</button>
      </div>
      <div className="policy-editor__grid">
        {text('name', 'Policy name')}
        {text('version', 'Version')}
        {text('maintainer', 'Maintainer')}
      </div>
      {text('description', 'Description')}
      <details>
        <summary>Policy ID · {draft.id}</summary>
        {text('id', 'Policy ID')}
        <p className="field__hint">Keep the ID to update this policy. Choose another to keep both.</p>
      </details>
      {draft.rules.map((check, index) => (
        <PolicyCheckEditor key={index} check={check} index={index} packs={packs} problems={problems}
          change={(next, id) => change({ rules: draft.rules.with(index, next) }, id)}
          remove={() => change({ rules: draft.rules.filter((_, at) => at !== index) }, 'rules')} />
      ))}
      <button id="rules" type="button" className="button policy__view-results" aria-invalid={!!problems.rules} aria-describedby={problems.rules ? 'rules-error' : undefined}
        onClick={() => change({ rules: [...draft.rules, newCheck()] }, `rules[${draft.rules.length}].question`)}>Add check</button>
      {problems.rules && <span id="rules-error" className="field__problem" role="alert">Add at least one check.</span>}
      <details>
        <summary>Turn off advisory questions ({off.length})</summary>
        <p className="field__hint">Select questions to skip when this policy is in the diagram’s review.</p>
        {[...questions].map(([id, question], index) => (
          <label className="choice" key={id}>
            <input type="checkbox" id={`policy-off-${index}`} checked={off.includes(id)}
              onChange={(event) => change({ turnsOff: event.target.checked ? [...off, id] : off.filter((key) => key !== id) }, event.currentTarget.id)} />
            {question}
          </label>
        ))}
      </details>
      <p className="dialog__text">
        {existing && `Using this ID replaces ${existing.policy.name} v${existing.policy.version} in this session. `}
        The diagram changes only when you add or update the policy in its review.
      </p>
      <div className="policy-editor__actions">
        <button type="button" className="button" onClick={() => finish('preview')}>Preview</button>
        <button type="button" id="policy-download" className="button" onClick={() => finish('download')}>Download</button>
        <button type="button" className="button button--primary" onClick={() => finish('use')}>Use in this session</button>
      </div>
      {message && <p role="status">{message}</p>}
      {preview && (
        <section className="policy__result">
          <h3 id="policy-preview" tabIndex={0} className="policy__heading">Preview on this diagram</h3>
          {coverageOf(model, packs, preview, bundled ?? packs).checks.map((check) => (
            <div className="policy__question" key={check.ruleId}>
              <strong>{check.question}</strong>
              <p className="policy__asked">{policyResultLabels[check.status]}{check.status === 'raised' && ` · ${aboutOf(model, check.findings)}`}</p>
              {'missingDetails' in check && <p className="policy__why">{check.missingDetails}</p>}
            </div>
          ))}
        </section>
      )}
    </div>
  )
}
