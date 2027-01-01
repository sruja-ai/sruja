import { ArrowRight, ArrowUp, ListOrdered, Mail, Minus, ShoppingBag, ShieldCheck, Undo2, Redo2 } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { chatKey, chatWriter, restoreChat, type Turn } from './chatSession.ts'
import { rememberPanel } from '../io/drawingResume.ts'
import { focusNextFrame } from '../panels/focusNextFrame.ts'
import { useUi } from '../state/ui.ts'
import { useNarrowWindow } from '../state/layout.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { firebaseAuth, ownerOf, type SignedIn } from '../io/firebaseAuth.ts'
import { useAccount, signedInAs } from '../state/account.ts'
import { Preview } from '../mcp/DraftPreview.tsx'
import { example } from '../mcp/example.ts'
import { PersonCheck } from '../panels/PersonCheck.tsx'
import { draw, drawingContext, drawingSite, type DrawingAccess } from './drawingRequest.ts'
import '../mcp/access.css'
import './drawing.css'

function notice(error: unknown) {
  if (error instanceof Error && error.message === 'session') return 'Sign in again to continue drawing.'
  if (error instanceof Error && error.message === 'drawing_only') return 'I can only draw or revise software architecture. Describe your system or a change to the diagram.'
  if (error instanceof Error && error.message === 'unsupported') return 'Use a short system description without code, links, credentials or personal data.'
  if (error instanceof Error && error.message === 'quota') return 'The AI limit has been reached. Try later or continue in the editor.'
  if (error instanceof Error && error.message === 'invalid') return 'The assistant couldn’t draw this diagram. Try describing a smaller system.'
  return 'The assistant couldn’t complete this request. You can retry or continue in the editor.'
}

type Writer = ReturnType<typeof chatWriter>

function leave(panel: 'minimized' | 'closed' = 'minimized') {
  if (panel === 'closed') rememberPanel(useDiagrams.getState().id)
  useUi.setState({ drawingChat: panel })
  focusNextFrame(() => document.getElementById('drawing-toggle'))
}

function endChat(writer: Writer) {
  if (!writer.end()) useUi.getState().toast('info', 'Could not clear chat storage. Close this tab to finish.')
  leave('closed')
}

export function DrawingChat({ visible }: { visible: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const narrow = useNarrowWindow()
  const { account } = useAccount()
  const user = signedInAs(account)
  const id = useDiagrams(state => state.id)
  const panelState = useUi(state => state.drawingChat)
  const ready = !!user || account.state === 'signed-out' || !firebaseAuth().available
  const storageKey = ready ? chatKey(id, ownerOf(user)) : undefined
  const writer = useMemo(() => storageKey ? chatWriter(storageKey) : undefined, [storageKey])
  useEffect(() => {
    if (panelState !== 'closed') rememberPanel(id, panelState)
  }, [id, panelState])
  useEffect(() => {
    const panel = dialog.current
    if (!panel || !visible) return
    if (narrow) panel.showModal()
    else panel.show()
    if (narrow) panel.querySelector<HTMLElement>('strong')?.focus()
    else panel.querySelector('textarea')?.focus()
    return () => panel.close()
  }, [visible, narrow])
  return <dialog ref={dialog} className="drawing-chat" aria-label="Drawing chat"
    onCancel={event => { event.preventDefault(); leave() }}
    onKeyDown={event => {
      event.stopPropagation()
      if (event.key === 'Escape') { event.preventDefault(); leave() }
    }}>
    <header><img src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" width="24" height="24" /><strong tabIndex={-1}>Sruja chat</strong>
      <button type="button" className="drawing-link" aria-label="Minimize" title="Minimize" onClick={() => leave()}><Minus size={18} /></button>
      <button type="button" className="drawing-link" disabled={!writer} onClick={() => { if (writer) endChat(writer) }}>End chat</button>
    </header>
    {writer ? <Conversation key={writer.key} writer={writer} user={user} />
      : <p role="status">{account.state === 'unreachable' ? 'Reconnect to restore your chat.' : 'Checking sign-in…'}</p>}
  </dialog>
}

function Conversation({ user: initialUser, writer }: { user: SignedIn | null; writer: Writer }) {
  // The parent keys the conversation by owner. Token refreshes for the same
  // owner must not cancel an in-flight drawing.
  const [user] = useState(initialUser)
  const id = useDiagrams(state => state.id)
  const [sample, setSample] = useState(false)
  const [site, setSite] = useState<DrawingAccess | null>()
  const [restored] = useState(() => restoreChat(writer.key))
  const [message, setMessage] = useState(restored.message)
  const [turns, setTurns] = useState(restored.turns)
  const [undone, setUndone] = useState(restored.undone)
  const [saved, setSaved] = useState(true)
  useLayoutEffect(() => {
    const release = writer.track()
    const flush = () => { writer.flush() }
    window.addEventListener('pagehide', flush)
    return () => {
      window.removeEventListener('pagehide', flush)
      flush()
      release()
    }
  }, [writer])
  useLayoutEffect(() => {
    if (writer.isEnded()) return
    writer.stage({ message, turns, undone })
    const timer = window.setTimeout(() => {
      const result = writer.flush()
      if (result !== undefined) setSaved(result)
    }, 180)
    return () => window.clearTimeout(timer)
  }, [message, turns, undone, writer])
  const [verify, setVerify] = useState(false)
  const [proof, setProof] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const active = useRef<AbortController | null>(null)
  const preview = useRef<HTMLDivElement>(null)
  const field = useRef<HTMLTextAreaElement>(null)
  const previous = turns.at(-1)?.draft
  const [attempt, setAttempt] = useState(0)

  function retryConnection() {
    setError('')
    setSite(undefined)
    setAttempt(count => count + 1)
    field.current?.focus({ preventScroll: true })
  }

  useEffect(() => {
    const controller = new AbortController()
    void drawingSite(controller.signal, user).then(access => {
      if (!controller.signal.aborted) setSite(access)
    }, reason => {
      if (!controller.signal.aborted) {
        setSite(null)
        if (reason instanceof Error && reason.message === 'session') setError(notice(reason))
      }
    })
    return () => {
      controller.abort()
      active.current?.abort()
      active.current = null
    }
  }, [user, attempt])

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

  function revise(next: Turn[], future: Turn[] = []) {
    setUndone(future)
    setSample(false)
    setTurns(next)
    setError('')
    resetProof()
    field.current?.focus()
  }

  const stop = useCallback(() => {
    active.current?.abort()
    active.current = null
    setPending(false)
    resetProof()
    setError('Stopped. An interaction already sent can still count toward the daily limit.')
  }, [])

  async function submit() {
    if (!site || (!user && !proof) || active.current || !message.trim()) return
    const controller = new AbortController()
    active.current = controller
    setError('')
    setPending(true)
    try {
      const draft = await draw({ message, previous, proof: proof ?? undefined }, controller.signal, user)
      if (controller.signal.aborted || writer.isEnded()) return
      setUndone([])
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

  // Keep the message with this diagram, even if Open beats the debounced write.
  const hasMessage = !!message
  const renderedPreview = useMemo(() => <Preview inChat key={JSON.stringify(previous ?? example)} draft={previous ?? example} open={draft => {
    if (hasMessage && writer.flush() === false) {
      setSaved(false)
      field.current?.focus()
      return
    }
    if (active.current) stop()
    void useDiagrams.getState().importModel(draft.model, draft.title, () => writer.isEnded() || useDiagrams.getState().id !== id)
      .then(ok => { if (ok) leave('closed') })
  }} />, [previous, id, stop, writer, hasMessage])
  const review = useMemo(() => previous && JSON.stringify(drawingContext(previous), null, 2), [previous])

  const redo = undone.length > 0 && <button type="button" className="drawing-link" disabled={pending}
    onClick={() => revise([...turns, undone[0]!], undone.slice(1))}><Redo2 size={14} />Redo</button>

  return <div className="drawing-body">
    <div className="drawing-history">
      {!previous && !sample && <div className="drawing-welcome">
        <div className="drawing-path" aria-hidden="true">
          <span><ShoppingBag size={18} />Orders</span><ArrowRight size={16} />
          <span><ListOrdered size={18} />Queue</span><ArrowRight size={16} />
          <span><Mail size={18} />Worker</span>
        </div>
        <h2>What are you building?</h2>
        <p>{site === null ? 'Explore how an order becomes an email receipt and where retries can go wrong.' : 'Describe your system to get an editable diagram and a risk to check.'}</p>
        <div className="drawing-starters">
          <button type="button" className="drawing-link" disabled={pending} onClick={() => setSample(true)}>Preview a sample</button>
          {redo || (site && !message && <button type="button" className="drawing-link" onClick={() => {
            setMessage('We run an online store. Draw how an order goes through checkout and payment.')
            field.current?.focus()
          }}>Try a store prompt</button>)}
        </div>
      </div>}
      {turns.length > 1 && <details><summary>Earlier turns ({turns.length - 1})</summary>
          {turns.slice(0, -1).map(({ message, draft }, i) => <div key={i}><p className="drawing-message">{message}</p><p>{draft.proposal}</p></div>)}
        </details>}
      {previous && <>
          <p className="drawing-message">{turns.at(-1)!.message}</p>
          <button type="button" className="drawing-link" disabled={pending} onClick={() => revise(turns.slice(0, -1), [turns.at(-1)!, ...undone])}><Undo2 size={14} />Undo last turn</button>
          {turns.length > 1 && <button type="button" className="drawing-link" disabled={pending} onClick={() => { setMessage(''); revise([]) }}>Start over</button>}
        </>}
      {previous && redo}
      {(previous || sample) && <div className="drawing-preview mcp-page" tabIndex={-1} ref={preview}>
        {!previous && <div className="drawing-sample-actions">
          <button className="drawing-link" disabled={pending} onClick={() => setSample(false)}>Hide sample</button>
          {site && <button className="button" disabled={pending} onClick={() => revise([{ message: 'Start with the receipts sample.', draft: example }])}>Continue in chat</button>}
        </div>}
        {hasMessage && saved && <small>Reopen Drawing chat in the original diagram to finish your message.</small>}
        {renderedPreview}
      </div>}
    </div>
    <section className="drawing-compose">
        {!saved && <small role="status">Chat can’t be saved in this tab. {hasMessage && (sample || previous)
          ? 'Copy and clear your message before opening the diagram.'
          : 'Reloading may lose your changes.'}</small>}
        {site && previous && <details><summary>Review draft before sending</summary><pre>{review}</pre></details>}
        <div className="drawing-input">
          <textarea ref={field} id="draw-message" aria-label={previous ? 'What would you change?' : 'What should we draw?'}
            autoComplete="off" maxLength={2000} rows={2} disabled={pending}
            value={message} onChange={event => setMessage(event.target.value)}
            aria-describedby={site ? 'draw-privacy' : undefined}
            onKeyDown={event => {
              if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) && !event.nativeEvent.isComposing) {
                event.preventDefault()
                void submit()
              }
            }}
            placeholder={previous ? 'What would you change?' : 'Describe your product or workflow…'} />
          {site === undefined ? <small role="status">Connecting to chat…</small> : site === null ? <>
            <div className="drawing-send">
              <small role="status">{error || 'Chat offline · Nothing is sent'}</small>
              <button type="button" className="button" onClick={retryConnection}>Retry</button>
              <button className="button" aria-label="Send message" disabled><ArrowUp size={18} /></button>
            </div>
          </> : <>
            <div ref={actions} className="drawing-actions">
              {pending ? <div className="drawing-send"><small role="status">Drawing your diagram…</small><button className="button" onClick={stop}>Stop</button></div>
              : 'limit' in site ? <div className="drawing-send">
                <small>Up to {site.limit} messages a day</small>
                <button className="button button--primary" disabled={!message.trim()} aria-keyshortcuts="Meta+Enter Control+Enter" title="Send message (⌘ or Ctrl + Enter)" onClick={() => void submit()}>Send message <ArrowUp size={16} /></button>
              </div> : verify ? <>
                <PersonCheck site={site.turnstile} action="drawing" onProof={setProof} askAgain={0} />
                <div className="drawing-send">
                  <button className="drawing-link" onClick={resetProof}>Cancel</button>
                  <button className="button button--primary" disabled={!proof || !message.trim()} onClick={() => void submit()}>Send message</button>
                </div>
              </> : <div className="drawing-send">
                <small>20 per IP · 100 total daily</small>
                <button className="button button--primary" onClick={() => setVerify(true)}><ShieldCheck size={16} />Verify you’re human</button>
              </div>}
              {error && <p role="alert">{error} Your diagram is unchanged.</p>}
            </div>
          </>}
        </div>
        {site && <small id="draw-privacy">Sruja sends your message{previous ? ' and current draft' : ''} via its share service to OpenAI Responses. Leave out secrets and personal data. <a href={`${import.meta.env.BASE_URL}privacy.html#drawing-chat`} target="_blank" rel="noreferrer">Privacy details</a></small>}
    </section>
  </div>
}
