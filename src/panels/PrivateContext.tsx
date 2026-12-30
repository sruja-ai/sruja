import { useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { browserReviewActive, stopBrowserReview, subscribeBrowserReview } from './browserReview.ts'
import { browserTools, choices, current, selectedContext, shareOnce, watchContext, type Selection, type Snapshot } from './selectedContext.ts'
import './privateContext.css'

type Props = { snapshot: Snapshot; close: (value: null) => void }

export function PrivateContext(props: Props) {
  if (!current(props.snapshot)) return (
    <p className="dialog__text">Choose a local diagram or an encrypted link opened in this browser. Team diagrams require the team’s access policy.</p>
  )
  return <PersonalSelection {...props} />
}

function PersonalSelection({ snapshot, close }: Props) {
  const [selection, select] = useState<Selection>(() => ({ blocks: new Set(), decisions: new Set(), connections: false }))
  const [notice, say] = useState('')
  const [waiting, wait] = useState(false)
  const grant = useRef<AbortController | null>(null)
  const reviewing = useSyncExternalStore(subscribeBrowserReview, browserReviewActive, () => false)
  useLayoutEffect(() => {
    const unwatch = watchContext(snapshot, () => {
      grant.current?.abort()
      close(null)
    })
    return () => {
      unwatch()
      grant.current?.abort()
    }
  }, [snapshot, close])

  const available = choices(snapshot.model)
  const text = selectedContext(snapshot.model, selection)
  const tooLarge = text.length > 16_000
  const api = browserTools()
  function toggle(field: 'blocks' | 'decisions', id: string) {
    const ids = new Set(selection[field])
    if (ids.has(id)) ids.delete(id)
    else ids.add(id)
    select({ ...selection, [field]: ids, connections: selection.connections && (field !== 'blocks' || ids.size >= 2) })
    say('')
  }

  async function copy() {
    if (!current(snapshot) || !text || tooLarge) return
    try {
      await navigator.clipboard.writeText(text)
      say('Copied. Paste into Claude or Codex when ready.')
    } catch {
      say('Could not copy. Select and copy the preview.')
    }
  }

  function allow() {
    if (!api || !current(snapshot) || !text || tooLarge || grant.current) return
    const controller = new AbortController()
    grant.current = controller
    wait(true)
    say('Any browser agent can read this preview once within 60 seconds. Ask it to call read_selected_context.')
    controller.signal.addEventListener('abort', () => {
      grant.current = null
      wait(false)
      say('Browser access ended.')
    }, { once: true })
    void shareOnce(api, snapshot, text, controller, () => say('Preview read once. Browser access ended.'))
      .catch(() => say('Browser access unavailable. You can still copy the preview.'))
  }

  if (reviewing) return <>
    <p className="dialog__text">Browser agents already have access to the whole diagram. Stop that review before choosing a smaller selection.</p>
    <button className="button" type="button" onClick={stopBrowserReview}>Stop browser agent review</button>
  </>

  return <>
    <p className="dialog__text">Choose what to share from this diagram. Check names and decisions for sensitive information. The receiving app may keep a copy.</p>
    <fieldset className="private-context" disabled={waiting}>
      <legend>Blocks and accepted decisions</legend>
      {available.blocks.map(node => <label key={'b' + node.id} className="choice">
        <input type="checkbox" name="block" checked={selection.blocks.has(node.id)} onChange={() => toggle('blocks', node.id)} />
        {node.name} ({node.type})
      </label>)}
      <label className="choice">
        <input type="checkbox" name="connections" disabled={selection.blocks.size < 2} checked={selection.connections}
          onChange={() => { select({ ...selection, connections: !selection.connections }); say('') }} />
        Include connections between selected blocks
      </label>
      {available.decisions.map(d => <label key={'d' + d.id} className="choice">
        <input type="checkbox" name="decision" checked={selection.decisions.has(d.id)} onChange={() => toggle('decisions', d.id)} />
        {d.statement}
      </label>)}
    </fieldset>
    <small>Notes, groups, links, key-like strings and long or unsupported text are excluded.</small>
    <label className="dialog__form">Exact preview
      <textarea name="preview" className="private-preview" readOnly spellCheck={false} rows={8}
        value={tooLarge ? '' : text} placeholder={tooLarge ? 'Choose fewer items to stay under 16,000 characters.' : 'Choose a block or decision to preview it here.'} />
    </label>
    {api && !waiting && <small>Allowing a read lets any browser agent retrieve this preview once through WebMCP in the next 60 seconds.</small>}
    {notice && <p className="dialog__text" role="status">{notice}</p>}
    <div className="dialog__actions">
      <button type="button" className="button" data-first onClick={() => { grant.current?.abort(); close(null) }}>Close</button>
      {waiting ? <button type="button" className="button" onClick={() => grant.current?.abort()}>Stop access</button> : <>
        {api && <button type="button" className="button" disabled={!text || tooLarge} onClick={allow}>Allow one browser agent read</button>}
        <button type="button" className="button button--primary" disabled={!text || tooLarge} onClick={() => void copy()}>Copy for Claude or Codex</button>
      </>}
    </div>
  </>
}
