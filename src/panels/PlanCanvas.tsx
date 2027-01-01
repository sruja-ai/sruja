import { ReactFlowProvider, useReactFlow } from '@xyflow/react'
import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { Undo2, Redo2, X, Minus, Plus, Maximize } from 'lucide-react'
import { canJoin, joinsLikeBlock, rectOf } from '../model/groups.ts'
import { alignBlocks } from '../model/arrange.ts'
import { tidyDiagram } from '../model/tidy.ts'
import { isNote } from '../model/notes.ts'
import type { Model } from '../model/types.ts'
import { packsOfModel } from '../packs/appRegistry.ts'
import { groupPalette } from '../packs/resolve.ts'
import { emptyHistory, record, redo, sameDiagram, undo } from '../state/history.ts'
import { downloadDiagram } from '../io/importExport.ts'
import { PlanCanvasSurface } from './PlanCanvasSurface.tsx'
import { PlanCanvasFields } from './PlanCanvasFields.tsx'
import { canvasAdd, canvasConnect, canvasMove, canvasRemove, canvasResize } from './planCanvasOps.ts'
import { useCanvasSaving, type CanvasAccount } from './useCanvasSaving.ts'
import './planCanvas.css'

type Props = {
  initial: Model
  other: Model
  name: string
  side: 'current' | 'target'
  account: CanvasAccount
  leave: () => void
}

export function PlanCanvas(props: Props) {
  return <ReactFlowProvider><Workspace {...props} /></ReactFlowProvider>
}

function Workspace({ initial, other, name, side, account, leave }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const closeButton = useRef<HTMLButtonElement>(null)
  const saveButton = useRef<HTMLButtonElement>(null)
  const [typing, setTyping] = useState(false)
  const surface = useRef<HTMLDivElement>(null)
  const rail = useRef<HTMLElement>(null)
  const [{ model, history }, setView] = useState(() => ({ model: initial, history: emptyHistory() }))
  const [selected, pick] = useState<string[]>([])
  const [type, setType] = useState('service')
  const [destination, setDestination] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [arranging, setArranging] = useState(false)
  const busy = arranging || saving
  const [expanded, setExpanded] = useState(true)
  const flow = useReactFlow()
  const [focused, setFocused] = useState(false)
  const { writer, message, problem } = useCanvasSaving(account, side, initial, focused || busy, typing, incoming => {
    setView({ model: incoming, history: emptyHistory() })
    select([])
    setError('')
  })
  const ids = new Set(selected)
  const blocks = model.nodes.filter(node => ids.has(node.id))
  const links = model.edges.filter(edge => ids.has(edge.id))
  const count = blocks.length + links.length
  const block = count === 1 ? blocks[0] : undefined
  const id = count === 1 ? block?.id ?? links[0]?.id : undefined
  const box = block && rectOf(model, block.id)
  const palette = groupPalette(packsOfModel(model))
  const unnamed = model.nodes.find(node => !node.name.trim() && !isNote(node) &&
    !initial.nodes.some(before => before.id === node.id && before.name === node.name))

  useLayoutEffect(() => {
    const card = dialog.current!
    card.showModal()
    return () => card.close()
  }, [])

  function select(values: string[]) {
    pick(values)
    setDestination('')
    if (values.length) setExpanded(true)
    if (rail.current) rail.current.scrollTop = 0
  }
  function change(next: Model) {
    if (saving || sameDiagram(next, model)) return
    writer.edit(next)
    setView({ model: next, history: record(history, model) })
    setError('')
  }
  function step(back: boolean) {
    const result = (back ? undo : redo)(history, model)
    if (!saving && result) {
      writer.edit(result.model)
      setView(result)
      setError('')
      setDestination('')
    }
  }
  async function tidy() {
    setArranging(true)
    try {
      const next = await tidyDiagram(model)
      change(next)
      requestAnimationFrame(() => void flow.fitView({ padding: 24, maxZoom: 1.1 }))
    } catch {
      setError('Could not arrange this diagram. Your layout is unchanged.')
    } finally {
      setArranging(false)
    }
  }
  function find(value: string) {
    select(value ? [value] : [])
    if (!model.nodes.some(node => node.id === value)) return
    const { x, y, w, h } = rectOf(model, value)
    void flow.setCenter(x + w / 2, y + h / 2, { zoom: Math.max(0.85, flow.getZoom()) })
  }
  function add(at?: { x: number; y: number }) {
    const rect = surface.current!.getBoundingClientRect()
    const point = flow.screenToFlowPosition(at ?? { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 })
    const result = canvasAdd(model, other, type, { x: Math.round(point.x - 88), y: Math.round(point.y - 32) })
    change(result.model)
    select([result.id])
    if (!at) {
      const { x, y, w, h } = rectOf(result.model, result.id)
      void flow.setCenter(x + w / 2, y + h / 2, { zoom: Math.max(0.85, flow.getZoom()) })
    }
  }
  function connect(from: string, to: string) {
    const next = canvasConnect(model, other, from, to)
    if (next === model) return setError('Select two different blocks without an existing connection in this direction.')
    change(next)
    select([next.edges.at(-1)!.id])
  }
  function remove() {
    change(canvasRemove(model, selected, selected))
    select([])
  }
  async function submit(discard = false) {
    if (busy) return
    if (discard && (problem || unnamed)) {
      if (window.confirm('Leave without saving the latest changes? Earlier saves will be kept.')) leave()
      return
    }
    if (unnamed) return
    setSaving(true)
    if (await writer.flush()) leave()
    else setSaving(false)
  }
  // Number and pack fields commit on blur. Let React render that edit before
  // checking for unsaved changes or submitting the active version.
  function finishField(button: HTMLButtonElement | null) {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
    requestAnimationFrame(() => button?.click())
  }
  function shortcuts(event: KeyboardEvent) {
    event.stopPropagation()
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
      event.preventDefault()
      if (!busy) finishField(saveButton.current)
      return
    }
    if (busy || (event.target instanceof HTMLElement && event.target.closest('input,textarea,select,[contenteditable]'))) return
    const key = event.key.toLowerCase()
    if ((event.ctrlKey || event.metaKey) && (key === 'z' || key === 'y')) {
      event.preventDefault()
      step(key === 'z' && !event.shiftKey)
    } else if ((key === 'delete' || key === 'backspace') && count) {
      event.preventDefault()
      remove()
    }
  }
  return <dialog ref={dialog} className="plan-canvas" aria-label="Edit account diagram"
    onFocus={event => setFocused(event.target.matches('input,textarea,select'))}
    onChange={event => {
      const field = event.target
      if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) setTyping(!field.name.startsWith('plan-'))
    }} onBlurCapture={() => { setTyping(false); setFocused(false) }}
    onKeyDown={shortcuts} onCancel={event => { event.preventDefault(); finishField(closeButton.current) }}>
    <header className="plan-canvas-bar">
      <strong title={name}>{side === 'current' ? 'Current' : 'Target'} · {name}</strong>
      <button type="button" className="button" aria-label="Undo" title="Undo" disabled={!history.past.length || busy} onClick={() => step(true)}><Undo2 size={16} /></button>
      <button type="button" className="button" aria-label="Redo" title="Redo" disabled={!history.future.length || busy} onClick={() => step(false)}><Redo2 size={16} /></button>
      <button ref={saveButton} type="button" className="button button--primary" disabled={!!unnamed || busy} onClick={() => void submit()}>
        {saving ? 'Saving…' : problem ? 'Retry' : 'Done'}
      </button>
      <button ref={closeButton} type="button" className="button" aria-label="Close canvas" title="Close canvas" disabled={busy} onClick={() => void submit(true)}><X size={16} /></button>
    </header>
    <div className="plan-canvas-tools" inert={busy}>
      <select name="canvas-type" aria-label="Block type" className="text-input" value={type} onChange={event => setType(event.target.value)}>
        {palette.map(([label, entries]) => <optgroup key={label} label={label}>
          {entries.map(entry => <option key={entry.type} value={entry.type}>{entry.label}</option>)}
        </optgroup>)}
        {!palette.some(([, entries]) => entries.some(entry => entry.type === 'group')) && <option value="group">Group</option>}
        {!palette.some(([, entries]) => entries.some(entry => entry.type === 'note')) && <option value="note">Note</option>}
      </select>
      <button type="button" className="button" draggable onDragStart={event => event.dataTransfer.setData('application/x-sruja-plan-block', type)}
        onClick={() => add()}>Add block</button>
      <button type="button" className="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>Details</button>
    </div>
    <div className="plan-canvas-main" inert={busy}>
      <div className="plan-surface" ref={surface}>
        <PlanCanvasSurface model={model} selected={selected} select={select} change={change} add={add} connect={connect} />
      </div>
      {expanded && <aside className="plan-canvas-rail" ref={rail} aria-label="Diagram details">
        <select name="canvas-selection" className="text-input" aria-label="Selected item" value={id ?? ''}
          onChange={event => find(event.target.value)}>
          <option value="">{count > 1 ? count + ' selected' : 'Select a block or connection'}</option>
          <optgroup label="Blocks">{model.nodes.map(node => <option key={node.id} value={node.id}>{node.name || node.type} · {node.id}</option>)}</optgroup>
          <optgroup label="Connections">{model.edges.map(link => <option key={link.id} value={link.id}>{link.from} → {link.to} · {link.id}</option>)}</optgroup>
        </select>
        {!count && <p>Drag blocks to move them. Drag from the right dot to the left dot of another block to connect them. Shift-click to select several blocks.</p>}
        {id && <PlanCanvasFields key={id} model={model} id={id} change={change} />}
        {block && joinsLikeBlock(block) && <div className="plan-canvas-link">
          <select name="canvas-connect" aria-label="Connect to" className="text-input" value={destination}
            onChange={event => setDestination(event.target.value)}>
            <option value="">Connect to…</option>
            {model.nodes.filter(node => canJoin(model, block.id, node.id)).map(node =>
              <option key={node.id} value={node.id}>{node.name} · {node.id}</option>)}
          </select>
          <button type="button" className="button" disabled={!destination} onClick={() => connect(block.id, destination)}>Connect</button>
        </div>}
        {box && block && !block.locked && <details>
          <summary>Position and size</summary>
          <div className="plan-canvas-box">
            {(['x', 'y', 'w', 'h'] as const).map(field => <label key={field}>
              {({ x: 'X', y: 'Y', w: 'Width', h: 'Height' })[field]}
              <input type="number" name={'canvas-' + field} className="text-input" key={box[field]} defaultValue={box[field]}
                onBlur={event => {
                  const value = event.target.valueAsNumber
                  if (!Number.isFinite(value) || Math.abs(value) > 100000 || ((field === 'w' || field === 'h') && value < 1)) {
                    event.target.value = String(box[field])
                    return
                  }
                  if (value === box[field]) return
                  const rect = { ...box, [field]: Math.round(value) }
                  change(field === 'w' || field === 'h' ? canvasResize(model, block.id, rect.w, rect.h)
                    : canvasMove(model, [{ id: block.id, x: rect.x, y: rect.y }]))
                }} />
            </label>)}
          </div>
        </details>}
        {blocks.length > 1 && <div className="plan-canvas-link">
          <button type="button" className="button" onClick={() => change(alignBlocks(model, selected, 'left'))}>Align left</button>
          <button type="button" className="button" onClick={() => change(alignBlocks(model, selected, 'top'))}>Align top</button>
        </div>}
        {count > 0 && <button type="button" className="button" disabled={!links.length && blocks.every(node => node.locked)}
          onClick={remove}>Delete selection</button>}
        <button type="button" className="button" disabled={arranging || !model.nodes.length} onClick={() => void tidy()}>
          {arranging ? 'Arranging…' : 'Auto layout'}
        </button>
        <button type="button" className="button" onClick={() => downloadDiagram(model, name)}>Download diagram</button>
      </aside>}
    </div>
    <footer className="plan-canvas-foot">
      <div className="plan-canvas-link">
        <button type="button" className="button" aria-label="Zoom out" title="Zoom out" onClick={() => void flow.zoomOut()}><Minus size={16} /></button>
        <button type="button" className="button" aria-label="Zoom in" title="Zoom in" onClick={() => void flow.zoomIn()}><Plus size={16} /></button>
        <button type="button" className="button" aria-label="Fit all" title="Fit all" onClick={() => void flow.fitView({ padding: 24, maxZoom: 1.1 })}><Maximize size={16} /></button>
      </div>
      {error || problem || unnamed ? <span role="alert">{error || problem || 'Name the new block before saving.'}</span> :
        <span role="status">{message}</span>}
    </footer>
  </dialog>
}
