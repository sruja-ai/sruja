import { useEffect, useRef, useState } from 'react'
import type { HostedDraft } from '../io/hostedDraft.ts'
import { useUi } from '../state/ui.ts'
import { useNarrowWindow } from '../state/layout.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { useAccount, signedInAs } from '../state/account.ts'
import { Preview } from '../mcp/DraftPreview.tsx'
import { example } from '../mcp/example.ts'
import { PersonCheck } from '../panels/PersonCheck.tsx'
import { draw, drawingContext, drawingSite } from './drawingRequest.ts'
import { localFlow } from './localFlow.ts'
import '../mcp/access.css'
import './drawing.css'

type Turn = { message: string; draft: HostedDraft }

function notice(error: unknown) {
  if (error instanceof Error && error.message === 'quota') return 'The AI limit has been reached. Try later or continue in the editor.'
  if (error instanceof Error && error.message === 'invalid') return 'The assistant couldn’t draw this diagram. Try describing a smaller system.'
  return 'The assistant couldn’t complete this request. You can retry or continue in the editor.'
}

function leave(end: boolean) {
  useUi.setState({ drawingChat: end ? 'closed' : 'minimized' })
  requestAnimationFrame(() => document.getElementById('drawing-toggle')?.focus())
}

export function DrawingChat({ visible }: { visible: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const narrow = useNarrowWindow()
  const { account } = useAccount()
  useEffect(() => {
    const panel = dialog.current
    if (!panel || !visible) return
    if (narrow) panel.showModal()
    else panel.show()
    if (!narrow) panel.querySelector('textarea')?.focus()
    return () => panel.close()
  }, [visible, narrow])
  return <dialog ref={dialog} className="drawing-chat" aria-label="Drawing chat"
    onCancel={event => { event.preventDefault(); leave(false) }}
    onKeyDown={event => {
      event.stopPropagation()
      if (event.key === 'Escape') { event.preventDefault(); leave(false) }
    }}>
    <header><strong>Drawing chat</strong>
      <button type="button" className="drawing-link" onClick={() => leave(false)}>Minimize</button>
      <button type="button" className="drawing-link" onClick={() => leave(true)}>End chat</button>
    </header>
    <Conversation key={signedInAs(account)?.uid ?? 'guest'} />
  </dialog>
}

function Conversation() {
  const id = useDiagrams(state => state.id)
  const [sample, setSample] = useState(false)
  const [site, setSite] = useState<string>()
  const [message, setMessage] = useState('')
  const [turns, setTurns] = useState<Turn[]>([])
  const [verify, setVerify] = useState(false)
  const [proof, setProof] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const active = useRef<AbortController | null>(null)
  const preview = useRef<HTMLDivElement>(null)
  const field = useRef<HTMLTextAreaElement>(null)
  const previous = turns.at(-1)?.draft

  useEffect(() => {
    const controller = new AbortController()
    void drawingSite(controller.signal).then(setSite, () => {
      if (!controller.signal.aborted) setSite('')
    })
    return () => {
      controller.abort()
      active.current?.abort()
      active.current = null
    }
  }, [])

  useEffect(() => {
    if (!sample && !previous) return
    preview.current?.focus({ preventScroll: true })
    preview.current?.scrollIntoView({ block: 'start' })
  }, [sample, previous])

  const actions = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (verify || error) actions.current?.scrollIntoView({ block: 'nearest' })
  }, [verify, error, proof])

  useEffect(() => {
    const input = field.current
    if (site !== undefined && input && window.matchMedia('(width >= 900px)').matches &&
        document.activeElement === input.closest('dialog')?.querySelector('header button')) input.focus()
  }, [site])

  function resetProof() {
    setProof(null)
    setVerify(false)
  }

  function revise(next: Turn[]) {
    setSample(false)
    setTurns(next)
    setError('')
    resetProof()
    field.current?.focus()
  }

  function stop() {
    active.current?.abort()
    active.current = null
    setPending(false)
    resetProof()
    setError('Stopped. An interaction already sent can still count toward the daily limit.')
  }

  async function submit() {
    if (!site || !proof || active.current || !message.trim()) return
    const controller = new AbortController()
    active.current = controller
    setError('')
    setPending(true)
    try {
      const draft = await draw({ message, previous, proof }, controller.signal)
      if (controller.signal.aborted) return
      setTurns([...turns.slice(-5), { message, draft }])
      setMessage('')
    } catch (reason) {
      if (!controller.signal.aborted) setError(notice(reason))
    } finally {
      if (active.current === controller) {
        active.current = null
        setPending(false)
        resetProof()
      }
    }
  }

  return <div className="drawing-body">
    <div className="drawing-history">
      {!previous && <>
        {!sample && (site === '' ? <>
          <h2>What should we draw?</h2>
          <p role="status">The drawing assistant is unavailable here. Connect blocks with arrows to draw locally.</p>
          {!message && <button className="button" onClick={() => {
            setMessage('Web → Orders API → Postgres')
            field.current?.focus()
          }}>Try a flow</button>}{' '}
        </> : <>
          <h2>What are you building?</h2>
          <p>Describe your system for a diagram and a risk to check. Your canvas stays private.</p>
        </>)}
        {site && !sample && !message && <button type="button" className="button" onClick={() => {
            setMessage('Draw a store, orders API and Stripe. Check payment retries.')
            field.current?.focus()
          }}>Try a store prompt</button>}{' '}
        <button type="button" className="drawing-link" disabled={pending} onClick={() => setSample(!sample)}>{sample ? 'Hide sample' : 'Preview a sample'}</button>
      </>}
      {turns.length > 1 && <details><summary>Earlier turns ({turns.length - 1})</summary>
          {turns.slice(0, -1).map(({ message, draft }, i) => <div key={i}><p className="drawing-message">{message}</p><p>{draft.proposal}</p></div>)}
        </details>}
      {previous && <>
          <p className="drawing-message">{turns.at(-1)!.message}</p>
          <button type="button" className="drawing-link" disabled={pending} onClick={() => revise(turns.slice(0, -1))}>Undo last turn</button>
          {turns.length > 1 && <button type="button" className="drawing-link" disabled={pending} onClick={() => { setMessage(''); revise([]) }}>Start over</button>}
        </>}
      {(previous || sample) && <div className="drawing-preview mcp-page" tabIndex={-1} ref={preview}>
        {!previous && <strong>Sample · No AI request</strong>}
        {!previous && site && <button className="button" disabled={pending} onClick={() => revise([{ message: 'Start with the receipts sample.', draft: example }])}>Use this sample</button>}
        <Preview inChat key={JSON.stringify(previous ?? example)} draft={previous ?? example} open={draft => {
          if (active.current) stop()
          void useDiagrams.getState().importModel(draft.model, draft.title, () => useDiagrams.getState().id !== id)
            .then(ok => { if (ok) leave(true) })
        }} />
      </div>}
    </div>
    <section className="drawing-compose">
        {site === undefined && <p role="status">Checking assistant availability…</p>}
          <textarea ref={field} id="draw-message" aria-label={previous ? 'What would you change?' : 'What should we draw?'} autoComplete="off" maxLength={2000} rows={2} disabled={pending}
            value={message} onChange={event => setMessage(event.target.value)}
            placeholder={site === '' ? (previous ? 'Add a flow, e.g. Orders API → Queue' : 'Web → Orders API → Postgres') : previous ? 'What would you change?' : 'A store calls an orders API backed by PostgreSQL.'} />
          {site === '' ? <>
            <small>Local mode · Nothing is sent</small>
            <div ref={actions}>
              <button className="button button--primary" disabled={!message.trim()} onClick={() => {
                const draft = localFlow(message, previous)
                if (!draft) {
                  setError('Use arrows to add a new connection, like API → Database. Keep the diagram to 16 blocks.')
                  return
                }
                revise([...turns.slice(-5), { message, draft }])
                setMessage('')
              }}>{previous ? 'Add flow' : 'Draw flow'}</button>
              {!previous && <button className="drawing-link" onClick={() => { leave(false); useUi.getState().setDescribing(true) }}>Draw from an outline</button>}
              {error && <p role="alert">{error}</p>}
            </div>
          </> : site && <>
          <small>Sending shares your message{previous ? ' and the current draft' : ''} with OpenAI. Omit secrets and personal data. Everyone shares 100 messages per day.</small>
          {previous && <details><summary>Review draft before sending</summary><pre>{JSON.stringify(drawingContext(previous), null, 2)}</pre></details>}
          <div ref={actions}>
            {pending ? <><p role="status">Drawing your proposal…</p><button className="button" onClick={stop}>Stop</button></>
            : verify ? <>
              <PersonCheck site={site} action="drawing" onProof={setProof} askAgain={0} />
              <button className="button button--primary" disabled={!proof || !message.trim()} onClick={() => void submit()}>Send message</button>
              {' '}<button className="button" onClick={resetProof}>Cancel</button>
            </> : <button className="button button--primary" disabled={!message.trim()} onClick={() => setVerify(true)}>Verify with Cloudflare</button>}
            {error && <p role="alert">{error} Your diagram is unchanged.</p>}
          </div>
        </>}
    </section>
  </div>
}
