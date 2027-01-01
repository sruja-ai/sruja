import { useState } from 'react'
import { sameValue } from '../io/designDiff.ts'
import { updateBlock } from '../model/blockOps.ts'
import { joinsLikeBlock } from '../model/groups.ts'
import { isNote } from '../model/notes.ts'
import type { Model } from '../model/types.ts'
import { packsOfModel } from '../packs/appRegistry.ts'
import { groupPalette } from '../packs/resolve.ts'
import { appendPlanBlock, connectPlanBlocks } from './planDrawingChanges.ts'

type Props = {
  model: Model
  original: Model
  other: Model
  change(model: Model): void
  save(): Promise<void>
  cancel(): void
}

export function PlanDrawingEditor({ model, original, other, change, save, cancel }: Props) {
  const [selected, select] = useState(model.nodes[0]?.id)
  const [type, setType] = useState('service')
  const [to, setTo] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const block = model.nodes.find(node => node.id === selected)
  const connected = new Set(model.edges.filter(edge => edge.from === selected).map(edge => edge.to))
  const targets = block && joinsLikeBlock(block)
    ? model.nodes.filter(node => node !== block && joinsLikeBlock(node) && !connected.has(node.id)) : []
  const unnamed = model.nodes.find(node => !node.name.trim() && !isNote(node) &&
    !original.nodes.some(before => before.id === node.id && before.name === node.name))
  function choose(id: string) {
    select(id)
    setTo('')
  }
  async function submit() {
    setSaving(true)
    setError('')
    try {
      await save()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not save this diagram. Download your changes before leaving.')
      setSaving(false)
    }
  }
  return <fieldset className="plan-editor" disabled={saving}>
    <legend>Diagram edits</legend>
    {block && <>
      <label>Block
        <select name="plan-block" className="text-input" value={block.id} onChange={event => choose(event.target.value)}>
          {model.nodes.map(node => <option key={node.id} value={node.id}>{node.name} · {node.id}</option>)}
        </select>
      </label>
      <label>Block name
        <input name="plan-block-name" className="text-input" value={block.name}
          onChange={event => change(updateBlock(model, block.id, { name: event.target.value }))} />
      </label>
      <label>Block notes
        <textarea name="plan-block-notes" className="text-input" rows={3} value={block.notes ?? ''}
          onChange={event => change(updateBlock(model, block.id, { notes: event.target.value }))} />
      </label>
      {targets.length > 0 && <div className="plan-editor-row">
        <label>Connect to
          <select name="plan-destination" className="text-input" value={to} onChange={event => setTo(event.target.value)}>
            <option value="">Choose a destination</option>
            {targets.map(node => <option key={node.id} value={node.id}>{node.name} · {node.id}</option>)}
          </select>
        </label>
        <button type="button" className="button" disabled={!to} onClick={() => {
          change(connectPlanBlocks(model, block.id, to))
          setTo('')
        }}>Add connection</button>
      </div>}
    </>}
    <div className="plan-editor-row">
      <label>New block type
        <select name="plan-block-type" className="text-input" value={type} onChange={event => setType(event.target.value)}>
          {groupPalette(packsOfModel(model)).map(([category, entries]) => <optgroup key={category} label={category}>
            {entries.map(entry => <option value={entry.type} key={entry.type}>{entry.label}</option>)}
          </optgroup>)}
        </select>
      </label>
      <button type="button" className="button" onClick={() => {
        const added = appendPlanBlock(model, type, other)
        change(added.model)
        choose(added.id)
      }}>Add block</button>
    </div>
    <p>Saving stores both diagrams and history on this device and syncs them to your account automatically. Implementation statuses start fresh. Earlier statuses stay in plan history.</p>
    {unnamed && <p role="alert">Enter a name for block {unnamed.id}.</p>}
    {error && <p role="alert">{error}</p>}
    <div className="target-tools">
      <button type="button" className="button button--primary" disabled={!!unnamed || sameValue(model, original)}
        onClick={() => void submit()}>{saving ? 'Saving…' : 'Save diagram'}</button>
      <button type="button" className="button" onClick={cancel}>Cancel editing</button>
    </div>
  </fieldset>
}
