import { useEffect, useMemo, useRef, useState } from 'react'
import { copyText } from '../io/systemClipboard.ts'
import { currentEditValue, editableFieldsOf, prepareEditRequest, targetTitleOf, type EditAsk, type EditRequest, type EditScope } from '../io/proposedChangeRequest.ts'
import type { Model } from '../model/types.ts'
import type { PackManifest } from '../packs/types.ts'
import { useUi } from '../state/ui.ts'

/** How long the Copy button says the copy worked. */
const COPIED_FOR = 2000

/** A request as it was prepared: what was asked, what it said, and the snapshot it came from. */
type Prepared = { ask: EditAsk; request: EditRequest; from: Model }

/**
 * The first half of a scoped round trip with a chat model (#1082): from a selected block or
 * connection, one press prepares the text of a request for a single property edit. The exact text
 * is shown before anything is copied, with what would leave the editor named beside it. Nothing is
 * sent anywhere — the clipboard is the whole of it — and when the browser refuses the copy, the
 * text stays on screen to be selected by hand.
 */
export function ScopedEditRequest({ mine, packs, onScope }: { mine: Model; packs: readonly PackManifest[]; onScope: (scope: EditScope | undefined) => void }) {
  const [ask, setAsk] = useState<EditAsk | null>(() => firstAsk(mine))
  const [prepared, setPrepared] = useState<Prepared>()
  const [notice, setNotice] = useState('')
  const [copying, setCopying] = useState<'idle' | 'copied' | 'refused'>('idle')
  const preparing = useRef(0)
  const kind = ask?.target
  const id = ask?.id
  const fields = useMemo(() => (kind && id ? editableFieldsOf(packs, mine, { target: kind, id }) : []), [packs, mine, kind, id])

  useEffect(() => {
    if (copying !== 'copied') return
    const timer = setTimeout(() => setCopying('idle'), COPIED_FOR)
    return () => clearTimeout(timer)
  }, [copying])

  async function prepare(next: EditAsk) {
    const token = ++preparing.current
    setNotice('')
    setCopying('idle')
    const snapshot = mine
    try {
      const request = await prepareEditRequest(snapshot, packs, next)
      if (token !== preparing.current) return
      if (!request) {
        setNotice('That block, connection or property is not in this diagram any more. Choose another.')
        return
      }
      setPrepared({ ask: next, request, from: snapshot })
      onScope(request.scope)
    } catch {
      if (token === preparing.current) setNotice('This browser could not read the diagram, so no request was prepared.')
    }
  }

  async function copyRequest() {
    if (!prepared) return
    setCopying('idle')
    try {
      setCopying(await copyText(prepared.request.text) ? 'copied' : 'refused')
    } catch {
      setCopying('refused')
    }
  }

  function retarget(value: string) {
    const split = value.indexOf(':')
    const target = value.slice(0, split) === 'block' ? 'block' as const : 'connection' as const
    setAsk({ target, id: value.slice(split + 1), field: target === 'block' ? 'name' : 'label', task: ask?.task ?? '' })
  }

  if (!ask) return <p className="dialog__text">Draw a block or connection first, then prepare a request here.</p>
  if (prepared) {
    const stale = prepared.from !== mine
    const key = prepared.ask.field.startsWith('props.') ? prepared.ask.field.slice('props.'.length) : prepared.ask.field
    return (
      <div className="proposal__request">
        <h4>Your request</h4>
        <p className="proposal__leaves">The request contains your task, the {prepared.ask.target}’s name and ID{prepared.ask.target === 'connection' ? ' or the names of its two ends' : ''}, the current {key} value, and a code for this version of the diagram. Nothing else.</p>
        {stale && <p role="status" className="proposal__stale">This request is from an earlier revision of the diagram.</p>}
        <label className="field">Request text
          <textarea
            id="proposal-request-text"
            className="text-input text-area"
            readOnly
            rows={8}
            value={prepared.request.text}
            onFocus={(event) => event.currentTarget.select()}
          />
        </label>
        <div className="proposal__actions">
          <button type="button" className="button button--primary" onClick={() => void copyRequest()}>Copy the request</button>
          {stale && <button type="button" className="button" onClick={() => void prepare(prepared.ask)}>Refresh the request</button>}
          <button type="button" className="button" onClick={() => { setPrepared(undefined); onScope(undefined) }}>Change the request</button>
        </div>
        {copying === 'copied' && <p role="status">Copied. Paste the reply below to preview it.</p>}
        {copying === 'refused' && <p role="status">The browser would not allow the copy. Select the text above and copy it yourself.</p>}
        {notice && <p role="alert">{notice}</p>}
      </div>
    )
  }
  return (
    <div className="proposal__request">
      <h4>Ask for one change</h4>
      <p className="proposal__leaves">Choose what to change and say what you want. Sruja sends nothing: you copy the request yourself.</p>
      <label className="field">Block or connection
        <select id="proposal-target" className="text-input" value={`${ask.target}:${ask.id}`} onChange={(event) => retarget(event.target.value)}>
          {mine.nodes.length > 0 && <optgroup label="Blocks">
            {mine.nodes.map((node) => <option key={node.id} value={`block:${node.id}`}>Block: {node.name}</option>)}
          </optgroup>}
          {mine.edges.length > 0 && <optgroup label="Connections">
            {mine.edges.map((one) => <option key={one.id} value={`connection:${one.id}`}>Connection: {targetTitleOf(mine, { target: 'connection', id: one.id })}</option>)}
          </optgroup>}
        </select>
      </label>
      <label className="field">Property to change
        <select id="proposal-field" className="text-input" value={ask.field} onChange={(event) => setAsk({ ...ask, field: event.target.value })}>
          {fields.map((one) => <option key={one.field} value={one.field}>{one.label}</option>)}
        </select>
        <span className="field__hint">Current value: {currentEditValue(mine, ask)}</span>
      </label>
      <label className="field">What do you want?
        <input
          id="proposal-task"
          className="text-input"
          maxLength={240}
          value={ask.task}
          placeholder="Set the retries to zero…"
          onChange={(event) => setAsk({ ...ask, task: event.target.value })}
        />
      </label>
      <button type="button" className="button" disabled={!ask.task.trim() || fields.length === 0} onClick={() => void prepare(ask)}>Prepare the request</button>
      {notice && <p role="alert">{notice}</p>}
    </div>
  )
}

/** What the form starts on: the one thing selected on the canvas, or the first block or connection. */
function firstAsk(mine: Model): EditAsk | null {
  const selection = useUi.getState().selected
  const node = selection.nodes.length === 1 && selection.edges.length === 0 ? mine.nodes.find((one) => one.id === selection.nodes[0]) : undefined
  const edge = selection.edges.length === 1 && selection.nodes.length === 0 ? mine.edges.find((one) => one.id === selection.edges[0]) : undefined
  const start = node ? { target: 'block' as const, id: node.id, field: 'name' } :
    edge ? { target: 'connection' as const, id: edge.id, field: 'label' } :
    mine.nodes[0] ? { target: 'block' as const, id: mine.nodes[0]!.id, field: 'name' } :
    mine.edges[0] ? { target: 'connection' as const, id: mine.edges[0]!.id, field: 'label' } : null
  return start && { ...start, task: '' }
}
