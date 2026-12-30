import { useEffect, useRef, useState } from 'react'
import { accountChange, ask, connect, connected, disconnect, validModel } from '../io/openRouter.ts'
import { openRouterPreview } from '../io/openRouterPreview.ts'
import { firebaseAuth } from '../io/firebaseAuth.ts'
import { sharingOn } from '../io/shareRequest.ts'
import { useAccount } from '../state/account.ts'
import { personal } from './assistantSelection.ts'
import { diagramsKept, useDiagrams } from '../state/diagrams.ts'
import { useDiagram } from '../state/store.ts'
import './openRouter.css'

function messageFor(error: unknown, connecting: boolean): string {
  if (error instanceof Error) {
    if (error.message === 'popup') return 'Allow pop-ups for Sruja and try connecting again.'
    if (error.message === 'unsupported') return 'Open Sruja directly over HTTPS or on localhost in a browser that supports BroadcastChannel.'
    if (error.message === 'credits') return 'Check your credits and key limit in OpenRouter before sending again.'
    if (error.name === 'TimeoutError') return 'OpenRouter timed out. Check your account before retrying.'
  }
  return connecting
    ? 'Could not connect. Check your connection and authorize Sruja in the OpenRouter window.'
    : 'No answer received. Check the model ID, key and OpenRouter activity before retrying.'
}

export function OpenRouterAsk({ onClose }: { onClose: () => void }) {
  const [account] = useState(accountChange)
  useEffect(() => {
    if (account.aborted) onClose()
    else account.addEventListener('abort', onClose, { once: true })
    return () => account.removeEventListener('abort', onClose)
  }, [account, onClose])

  // Preview a fixed snapshot. Edits, reloads or switching diagrams must never silently replace the data being sent.
  const [snapshot] = useState(() => {
    const model = useDiagram.getState().model
    return { diagram: useDiagrams.getState().id, model, preview: openRouterPreview(model) }
  })
  const [modelId, setModelId] = useState('')
  const [question, setQuestion] = useState('')
  const [active, setActive] = useState(connected)
  const [pending, setPending] = useState<'connect' | 'send' | null>(null)
  const [answer, setAnswer] = useState('')
  const [notice, setNotice] = useState('')
  const request = useRef<AbortController | null>(null)
  const result = useRef<HTMLDivElement>(null)
  const stale = useDiagrams(state => state.id !== snapshot.diagram)
  const edited = useDiagram(state => state.model !== snapshot.model)
  const { account: identity } = useAccount()
  const allowed = () => {
    const user = firebaseAuth().current()
    return identity.state !== 'checking' && identity.state !== 'unreachable'
      && !(identity.state === 'unknown' && sharingOn() && firebaseAuth().available)
      && !user?.hd && !user?.sessionFailed && user?.provider !== 'unknown'
      && personal(snapshot.diagram, snapshot.model, diagramsKept())
  }
  const ready = validModel(modelId.trim()) && question.trim() && snapshot.preview.text && !stale && !edited

  useEffect(() => {
    if (answer || notice) result.current?.scrollIntoView({ block: 'nearest' })
  }, [answer, notice])

  const stop = () => {
    request.current?.abort()
    request.current = null
    setPending(null)
    setNotice(pending === 'connect' ? 'Connection stopped.' : 'Stopped. OpenRouter may still charge for requests already sent.')
  }
  const forget = () => {
    stop()
    disconnect()
    setActive(false)
    setNotice('Disconnected from this tab. Revoke the key at OpenRouter to disable it everywhere.')
    setAnswer('')
    setQuestion('')
    setModelId('')
  }

  useEffect(() => {
    const hide = () => {
      request.current?.abort()
      disconnect()
      setPending(null)
      setActive(false)
      setAnswer('')
      setQuestion('')
    }
    window.addEventListener('pagehide', hide)
    return () => {
      window.removeEventListener('pagehide', hide)
      request.current?.abort()
    }
  }, [])

  const run = async (action: 'connect' | 'send') => {
    if (!allowed() || account.aborted || request.current || (action === 'send' && (!ready || !connected() ||
        snapshot.diagram !== useDiagrams.getState().id || snapshot.model !== useDiagram.getState().model))) return
    const controller = new AbortController()
    request.current = controller
    setPending(action)
    setNotice('')
    setAnswer('')
    try {
      if (action === 'connect') await connect(controller.signal)
      else {
        const response = await ask(modelId.trim(), question.trim(), snapshot.preview.text, controller.signal)
        if (!account.aborted && !controller.signal.aborted) setAnswer(response)
      }
    } catch (error) {
      if (!account.aborted && !controller.signal.aborted) setNotice(messageFor(error, action === 'connect'))
    } finally {
      if (request.current === controller) {
        request.current = null
        setPending(null)
        setActive(connected())
      }
    }
  }

  if (!allowed()) return <p>Personal OpenRouter access is unavailable for this account or diagram. Use Ask AI to see approved options.</p>
  return (
    <div className="open-router dialog__form">
      <p>
        OpenRouter charges your account. <strong>Send</strong> shares your question and the preview below with OpenRouter and a model provider.
        They may retain this data. Omit secrets and private information.
      </p>
      <div className="open-router__account">
        {active
          ? <><strong>OpenRouter connected</strong><button type="button" className="button" onClick={forget}>Disconnect</button></>
          : !pending && <button type="button" className="button" onClick={() => void run('connect')}>Connect OpenRouter</button>}
        <a href="https://openrouter.ai/settings/keys" target="_blank" rel="noreferrer">Revoke keys</a>
      </div>
      <p className="field__hint">
        {active ? 'The key stays in this tab until you disconnect, reload or change Sruja accounts.' : 'Approve a new key in the popup. Check the suggested $1 limit and one-hour expiry.'}
        {' '}Disconnecting forgets the key here. You can delete it in OpenRouter.
      </p>
      <label className="field">
        <span className="field__label">OpenRouter model ID</span>
        <input id="openrouter-model" type="text" className="text-input" autoComplete="off" autoCapitalize="none" spellCheck={false} maxLength={150}
          placeholder="provider/model" disabled={!!pending} value={modelId} onChange={e => setModelId(e.target.value)} />
      </label>
      <div className="field__hint">
        <a href="https://openrouter.ai/models" target="_blank" rel="noreferrer">Browse models and prices</a>
        {modelId.trim() && !validModel(modelId.trim()) && ' · Enter an ID in provider/model format.'}
      </div>
      <label className="field">
        <span className="field__label">Your question</span>
        <textarea id="openrouter-question" rows={3} maxLength={2000} autoComplete="off" className="text-input" placeholder="What could interrupt checkout?"
          disabled={!!pending} value={question} onChange={e => setQuestion(e.target.value)} />
      </label>
      <section aria-label="Diagram preview">
        <strong>Diagram preview</strong>
        {stale || edited ? <p role="alert">The drawing changed. Reopen this sheet to review the new preview.</p>
          : !snapshot.preview.text ? <p>Add a block to the diagram first.</p> : <>
            {snapshot.preview.partial && <p>Partial preview with up to 30 blocks, 50 connections and shortened labels.</p>}
            <pre tabIndex={0}>{snapshot.preview.text}</pre>
          </>}
      </section>
      <div className="dialog__actions">
        {pending ? <button type="button" className="button" onClick={stop}>Stop</button>
          : <button type="button" className="button button--primary" disabled={!active || !ready} onClick={() => void run('send')}>Send</button>}
      </div>
      <div role="status" ref={result}>
        {pending === 'connect' ? 'Waiting for OpenRouter. If you closed the popup, choose Stop.' : pending === 'send' ? 'Waiting for an answer…' : notice}
        {answer && <section><strong>AI answer</strong><p className="open-router__answer">{answer}</p><p className="field__hint">Check the answer before acting on it. Your diagram is unchanged.</p></section>}
      </div>
      <p className="field__hint">
        <a href="?mcp=1#setup" target="_blank" rel="noreferrer">Connect your AI assistant</a>
        {' '}without OpenRouter.
      </p>
    </div>
  )
}
