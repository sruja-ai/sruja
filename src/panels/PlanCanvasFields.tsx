import { hasPlanReferences } from '../io/planReferences.ts'
import { interactionOf } from '../model/connections.ts'
import { joinsLikeBlock } from '../model/groups.ts'
import { isNote } from '../model/notes.ts'
import { updateBlock, updateEdge } from '../model/ops.ts'
import { isUnknownSetting } from '../model/serviceSettings.ts'
import type { JsonValue, Model, ModelEdge } from '../model/types.ts'
import { packsOfModel } from '../packs/appRegistry.ts'
import { defaultsOfEdge, defaultsOfNode, sectionKeyOf, sectionsOfEdge, sectionsOfNode } from '../packs/properties.ts'
import { EvidenceLine } from './EvidenceLine.tsx'
import { PropertyField } from './fields.tsx'
import { editableConnectionField } from './shared.ts'
import { useDraft } from './useDraft.ts'
import './planCanvasFields.css'

type Props = { model: Model; id: string; change: (model: Model) => void }

// The edge operation trims labels. Keep a space between words while the next word is being typed.
function ConnectionFields({ model, edge, change }: Omit<Props, 'id'> & { edge: ModelEdge }) {
  const pinned = hasPlanReferences(model, [], [edge.id])
  const label = edge.label ?? ''
  const { draft, setDraft } = useDraft(label)
  return <>
    <label className="field">Connection label
      <input name="plan-connection-label" className="text-input" value={draft} onBlur={() => setDraft(label)}
        onChange={event => {
          setDraft(event.target.value)
          change(updateEdge(model, edge.id, { label: event.target.value }))
        }} />
    </label>
    {(['from', 'to'] as const).map(end => {
      const other = end === 'from' ? edge.to : edge.from
      const unavailable = new Set(model.edges.filter(link => link.id !== edge.id &&
        (end === 'from' ? link.to : link.from) === other).map(link => link[end]))
      return <label key={end} className="field">{end === 'from' ? 'From' : 'To'}
        <select className="text-input" name={'plan-connection-' + end} disabled={pinned} value={edge[end]}
          onChange={event => {
            if (!pinned && !unavailable.has(event.target.value)) change(updateEdge(model, edge.id, { [end]: event.target.value }))
          }}>
          {model.nodes.filter(node => node.id !== other && joinsLikeBlock(node)).map(node =>
            <option key={node.id} value={node.id} disabled={node.id !== edge[end] && unavailable.has(node.id)}>{node.name} · {node.id}</option>)}
        </select>
      </label>
    })}
    {pinned && <p>A flow, comment or review record refers to this connection. Resolve it before changing its endpoints.</p>}
  </>
}

/** Only change the account canvas draft. The Library inspector uses a separate store. */
export function PlanCanvasFields({ model, id, change }: Props) {
  const block = model.nodes.find(node => node.id === id)
  const edge = model.edges.find(link => link.id === id)
  const item = block ?? edge
  if (!item) return null
  const packs = packsOfModel(model)
  const sections = block ? sectionsOfNode(packs, block.type) : sectionsOfEdge(packs, edge, model)
  const defaults = block ? defaultsOfNode(packs, block.type) : defaultsOfEdge(packs)
  const set = (key: string, value: JsonValue) => {
    const patch = value === '' || value === null ? { removeProps: [key] } : { props: { [key]: value } }
    change(block ? updateBlock(model, id, patch) : updateEdge(model, id, patch))
  }
  return <div key={id} className="plan-canvas-fields">
    {block && <>
      {isNote(block) ? <label className="field">Note text
        <textarea className="text-input" name="plan-note-text" rows={4} value={block.name}
          onChange={event => change(updateBlock(model, id, { name: event.target.value }))} />
      </label> : <>
        <label className="field">Block name
          <input className="text-input" name="plan-canvas-name" value={block.name}
            onChange={event => change(updateBlock(model, id, { name: event.target.value }))} />
        </label>
        <label className="field">Block notes
          <textarea className="text-input" name="plan-canvas-notes" rows={3} value={block.notes ?? ''}
            onChange={event => change(updateBlock(model, id, { notes: event.target.value }))} />
        </label>
      </>}
      <label className="plan-canvas-lock">
        <input name="plan-canvas-locked" type="checkbox" checked={!!block.locked}
          onChange={event => change(updateBlock(model, id, { locked: event.target.checked }))} />
        Lock in place
      </label>
    </>}
    {edge && <ConnectionFields edge={edge} model={model} change={change} />}
    {sections.length > 0 && !(block && isNote(block)) && <details>
      <summary>Settings</summary>
      {sections.map(section => <section key={sectionKeyOf(section)} className="plan-canvas-section">
        <strong>{section.title}</strong>
        {section.fields.map(field => {
          const key = field.key
          const legacy = edge && key === 'interaction' && edge.props.call !== undefined
          const value = legacy ? interactionOf(edge) : item.props[key]
          const evidence = item.evidence?.[key]
          return <div key={key}>
            <PropertyField field={edge ? editableConnectionField(field) : field}
              value={value ?? defaults[key]} onChange={next => set(key, next)}
              state={{ automatic: value === undefined && defaults[key] !== undefined,
                onReset: value === undefined ? undefined : () => set(key, null) }} />
            {block && isUnknownSetting(packs, block, key) && <span className="field__hint">Unknown. The control shows the suggested default.</span>}
            {evidence && <EvidenceLine entry={evidence} />}
          </div>
        })}
        {section.notice && <span className="field__hint">{section.notice}</span>}
      </section>)}
    </details>}
  </div>
}
