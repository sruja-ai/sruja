import { addBlock, addConnection, moveBlocks, removeElements } from '../model/ops.ts'
import type { Model } from '../model/types.ts'
import { storedOf, isGroup } from '../model/groups.ts'
import { packsOfModel } from '../packs/appRegistry.ts'
import { useReactFlow } from '@xyflow/react'
import { useState } from 'react'

export type Edit = (base: Model, next: Model) => void

export function EditLive({ model, edit, pick, choose }: { model: Model; edit: Edit; pick: string; choose(id: string): void }) {
  const flow = useReactFlow()
  const packs = packsOfModel(model)
  const node = model.nodes.find(n => n.id === pick)
  const line = model.edges.find(e => e.id === pick)
  const [error, warn] = useState('')
  const submit = (next: Model) => {
    if (next === model) return warn('These blocks cannot be connected or already have this connection.')
    warn('')
    edit(model, next)
  }
  return <div className="live-tools">
    <form onSubmit={event => {
      event.preventDefault()
      const form = new FormData(event.currentTarget)
      const rect = document.querySelector('.live-view__canvas')!.getBoundingClientRect()
      const at = flow.screenToFlowPosition({ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 })
      const next = addBlock(model, String(form.get('kind')), at, packs)
      // Reusing a deleted owner's id could attach private records to a new block.
      const added = next.nodes.find(n => !Object.hasOwn(model.layout, n.id))
      if (!added) return
      const id = 'live-' + crypto.randomUUID()
      const layout = { ...next.layout, [id]: next.layout[added.id]! }
      delete layout[added.id]
      submit({ ...next, layout, nodes: next.nodes.map(n => n === added ? { ...n, id } : n) })
      choose(id)
    }}>
      <select aria-label="Block type" name="kind" className="text-input">
        <option value="service">Service</option><option value="database">Database</option><option value="queue">Queue</option>
      </select>
      <button className="button" type="submit">Add block</button>
    </form>
    {node && !node.locked && <>
      <form onSubmit={event => {
        event.preventDefault()
        const name = String(new FormData(event.currentTarget).get('name')).trim()
        if (name) submit({ ...model, nodes: model.nodes.map(n => n === node ? { ...n, name } : n) })
      }}>
        <input className="text-input" name="name" aria-label="Block name" defaultValue={node.name} maxLength={120} required />
        <button className="button">Rename</button>
      </form>
      <div className="live-turn">{([['Left', -32, 0], ['Up', 0, -32], ['Down', 0, 32], ['Right', 32, 0]] as const).map(([label, dx, dy]) =>
        <button key={label} className="button" onClick={() => {
          const { x, y } = storedOf(model, pick)
          submit(moveBlocks(model, [{ id: pick, x: x + dx, y: y + dy }]))
        }}>{label}</button>)}</div>
      <form onSubmit={event => {
        event.preventDefault()
        const next = addConnection(model, pick, String(new FormData(event.currentTarget).get('target')), packs)
        if (next === model) return submit(next)
        const edges = next.edges.map(edge => model.edges.some(e => e.id === edge.id) ? edge : { ...edge, id: 'line-' + crypto.randomUUID() })
        submit({ ...next, edges })
      }}>
        <select aria-label="Connect to" name="target" className="text-input" required defaultValue="">
          <option value="" disabled>Connect to…</option>
          {model.nodes.filter(n => n !== node && !isGroup(n)).map(n => <option key={n.id} value={n.id}>{n.name}</option>)}
        </select>
        <button className="button">Connect</button>
      </form>
    </>}
    {(line || (node && !node.locked && !isGroup(node))) && <button className="button" onClick={() => {
      submit(removeElements(model, node ? [pick] : [], line ? [pick] : []))
      choose('')
    }}>{node ? 'Delete block' : 'Delete connection'}</button>}
    {error && <p role="alert">{error}</p>}
  </div>
}
