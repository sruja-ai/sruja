import { AgentHandoff } from './AgentHandoff.tsx'
import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { accountChange, ask, connect, connected, disconnect, validModel } from '../io/openRouter.ts'
import { assistantOptions, hostedAsk, proposalOf, type AssistantOptions, type Provider } from '../io/portalAssistant.ts'
import type { AssistantIntent } from '../io/assistantPrompt.ts'
import { firebaseAuth, ownerOf, type SignedIn } from '../io/firebaseAuth.ts'
import { sharingOn } from '../io/shareRequest.ts'
import { signedInAs, useAccount } from '../state/account.ts'
import { diagramsKept, useDiagrams, useDiagramsKept } from '../state/diagrams.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { usePhoneWindow } from '../state/layout.ts'
import { subscribeTeamLinks } from '../state/teamLinks.ts'
import { example } from '../mcp/example.ts'
import { Preview, type OpenDraft } from '../mcp/DraftPreview.tsx'
import { PersonCheck } from './PersonCheck.tsx'
import { capture, empty, personal, type Options, type Scope } from './assistantSelection.ts'
import '../mcp/access.css'
import './assistant.css'

type Props = { visible: boolean; hide: () => void; close: () => void }
type Turn = { question: string; answer: string; intent: AssistantIntent }
const models = [
  ['anthropic/claude-sonnet-4.6', 'Claude Sonnet 4.6'],
  ['openai/gpt-5.3-codex', 'GPT-5.3 Codex'],
] as const

function notice(error: unknown) {
  const message = error instanceof Error ? error.message : ''
  switch (message) {
    case 'quota': return 'The assistant limit was reached. Try again later.'
    case 'denied': return 'Check account access or repeat verification.'
    case 'changed': return 'The context or account changed. Refresh the preview before sending.'
    case 'credits': return 'Check your OpenRouter credits and spending limit.'
    case 'popup': return 'Allow the OpenRouter pop-up and connect again.'
    case 'draft': return 'The model returned an invalid diagram. Try a smaller design. Nothing was imported.'
    default: return 'No answer received. Check your connection, provider and model before retrying.'
  }
}

export function AssistantPanel(props: Props) {
  const { account } = useAccount()
  const user = signedInAs(account)
  const id = useDiagrams(state => state.id)
  const phone = usePhoneWindow()
  const box = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = box.current
    if (!dialog || !props.visible) return
    if (phone) dialog.showModal()
    else dialog.show()
    dialog.querySelector<HTMLElement>('[data-first]')?.focus()
    return () => dialog.close()
  }, [phone, props.visible])
  const waiting = (account.state === 'unknown' && sharingOn() && firebaseAuth().available) || account.state === 'checking' || account.state === 'unreachable'
  return createPortal(<dialog ref={box} className="assistant" aria-label="Architecture assistant"
    onCancel={event => { event.preventDefault(); props.hide() }}
    onKeyDown={event => {
      event.stopPropagation()
      if (event.key === 'Escape') { event.preventDefault(); props.hide() }
    }}>
    <header>
      <strong>Ask AI</strong>
      <button type="button" className="button" data-first onClick={props.hide}>Minimize</button>
      <button type="button" className="button" onClick={props.close}>End chat</button>
    </header>
    {waiting ? <p role="status">Check your sign-in before using the assistant.</p>
      : <Conversation key={JSON.stringify([id, ownerOf(user)])} user={user} visible={props.visible} close={props.close} />}
  </dialog>, document.body)
}

/** The chat itself, apart from the dialog that holds it, so tests can draw it without a portal. */
export function Conversation({ user, visible, close }: { user: SignedIn | null; visible: boolean; close: () => void }) {
  const [session] = useState(accountChange)
  const [service, setService] = useState<AssistantOptions>()
  const [loaded, setLoaded] = useState(!sharingOn())
  const [provider, setProvider] = useState<string>(() => !sharingOn() && !user?.hd ? 'manual' : '')
  const [custom, setCustom] = useState('')
  const [active, setActive] = useState(connected)
  const [verify, setVerify] = useState(false)
  const [proof, setProof] = useState<string | null>(null)
  const [intent, setIntent] = useState<AssistantIntent>('ask')
  const [question, setQuestion] = useState('')
  const [turns, setTurns] = useState<Turn[]>([])
  const [history, setHistory] = useState(false)
  const [sample, setSample] = useState(false)
  const [status, setStatus] = useState('')
  const [pending, setPending] = useState(false)
  const [options, setOptions] = useState<Options>(empty)
  const [preview, setPreview] = useState(() => capture(empty))
  const request = useRef<AbortController | null>(null)
  const answer = useRef<HTMLDivElement>(null)
  const proposal = useRef<HTMLElement>(null)
  const model = useDiagram(state => state.model)
  const id = useDiagrams(state => state.id)
  const selected = useUi(state => state.selected.nodes)
  const saved = useDiagramsKept()
  const [external, update] = useState<{ base: typeof saved; items: typeof saved }>()
  const diagrams = external?.base === saved ? external.items : saved
  const workspace = !!(user?.hd || user?.sessionFailed || user?.provider === 'unknown')
  const eligible = personal(id, model, diagrams)
  const other = useMemo(() => eligible ? diagrams.filter(d => d.id !== id && personal(d.id, d.model, diagrams)) : [],
    [eligible, diagrams, id])
  const hosted = service?.providers.find(item => item.id === provider)
  const manual = !workspace && provider === 'manual'
  const router = !manual && !workspace && !hosted && !!provider
  const modelId = provider === 'custom' ? custom.trim() : provider
  const temporary = hosted && service?.mode === 'temporary'
  const previous = turns.at(-1)
  const context = [preview?.text, history && previous && 'Previous question and answer\n' + JSON.stringify(previous)].filter(Boolean).join('\n\n')
  const current = () => {
    if (!preview || preview.id !== useDiagrams.getState().id || session.aborted) return false
    const now = capture(options)
    return !!now && now.text === preview.text && now.partial === preview.partial
  }
  const live = capture(options, diagrams)
  const fresh = !!preview && live?.text === preview.text && live.partial === preview.partial
  const prepared = fresh && context.length <= 16000 && !!question.trim()
  const ready = prepared && (hosted ? !temporary || proof : router && active && connected() && validModel(modelId))

  useEffect(() => {
    const changed = () => update({ base: saved, items: [...diagramsKept()] })
    const off = subscribeTeamLinks(changed)
    window.addEventListener('storage', changed)
    return () => {
      off()
      window.removeEventListener('storage', changed)
    }
  }, [saved])
  useEffect(() => () => {
    request.current?.abort()
    request.current = null
  }, [])
  useEffect(() => {
    if (session.aborted) close()
    else session.addEventListener('abort', close, { once: true })
    return () => session.removeEventListener('abort', close)
  }, [session, close])
  useEffect(() => {
    const controller = new AbortController()
    if (sharingOn()) void assistantOptions(user, controller.signal).then(value => {
      setService(value)
      setProvider(value.providers[0]?.id ?? (workspace ? '' : 'manual'))
    }, () => {
      if (!controller.signal.aborted && !workspace) setProvider('manual')
    }).finally(() => { if (!controller.signal.aborted) setLoaded(true) })
    return () => controller.abort()
  }, [user, workspace])
  useEffect(() => {
    if (visible && (turns.length || sample || status)) answer.current?.scrollIntoView({ block: 'nearest' })
  }, [turns, sample, status, visible])

  function choose(next: Options) {
    setOptions(next)
    setPreview(capture(next))
    setStatus('')
  }
  function refresh() {
    const library = diagramsKept()
    const related = library.find(d => d.id === options.related && d.id !== id)
    const keep = related && personal(related.id, related.model, library)
    choose(personal(id, model, library) ? { ...options, related: keep ? options.related : '' } : empty)
  }
  function reset(clearPrompt = true) {
    setTurns([])
    setHistory(false)
    setSample(false)
    if (clearPrompt) setQuestion('')
    setStatus('')
    setVerify(false)
    setProof(null)
    if (clearPrompt) choose(empty)
  }
  function stop() {
    request.current?.abort()
    request.current = null
    setPending(false)
    setProof(null)
    setVerify(false)
    setStatus('Stopped. Requests already sent may still be billed.')
  }
  const open: OpenDraft = ({ model, title }) => {
    void useDiagrams.getState().importModel(model, title, () => session.aborted || useDiagrams.getState().id !== id)
      .then(ok => { if (ok) close() })
  }
  async function run(connecting = false) {
    if (request.current || session.aborted) return
    if (!connecting && (!ready || !current())) { setStatus(notice(new Error('changed'))); return }
    const controller = new AbortController()
    request.current = controller
    setPending(true)
    setStatus('')
    try {
      if (connecting) {
        await connect(controller.signal)
        if (!controller.signal.aborted) setActive(connected())
        return
      }
      const reply = hosted
        ? await hostedAsk(user, { intent, provider: provider as Provider, question, context, ...(temporary && proof ? { proof } : {}) }, controller.signal, current)
        : await ask(modelId, question, context, controller.signal, intent)
      if (controller.signal.aborted || !current()) throw new Error('changed')
      if (intent === 'draft' && !proposalOf(reply)) throw new Error('draft')
      setTurns(last => [...last.slice(-5), { question, answer: reply, intent }])
      setQuestion('')
      setHistory(false)
      setSample(false)
    } catch (error) {
      if (!controller.signal.aborted) setStatus(connecting ? 'Could not connect. Allow the OpenRouter pop-up and try again.' : notice(error))
    } finally {
      if (request.current === controller) {
        setActive(connected())
        setPending(false)
        request.current = null
        setProof(null)
        setVerify(false)
      }
    }
  }
  // Parse once per turn, not once per keystroke: a fresh draft object for the same answer would
  // bring the proposal back into view every time the question or the scope is edited.
  const draft = useMemo(() => sample ? example : previous?.intent === 'draft' && proposalOf(previous.answer), [sample, previous])
  // A new proposal or the sample is the thing to look at, so it takes the focus and comes into view
  // where it stands. The draft keeps its identity while the question is typed or the scope is
  // changed, so nothing here takes the focus back.
  useEffect(() => {
    if (visible && draft) {
      proposal.current?.focus({ preventScroll: true })
      proposal.current?.scrollIntoView({ block: 'start' })
    }
  }, [draft, visible])
  return <div className="assistant__body">
    <p className="assistant__intro">Draft a new system or ask about the one open. You choose who answers and what context is sent — by default none. Only you can add a draft to your library.</p>
    <fieldset disabled={pending} className="assistant__form">
      {!loaded ? <p role="status">Checking available models…</p> : !provider ?
        <p role="status">No model is enabled for this workspace. Ask an administrator to configure a provider.</p> : <>
        <label>Model
          <select name="assistant-model" value={provider} onChange={e => { reset(false); setProvider(e.target.value) }}>
            {service?.providers.map(p => <option key={p.id} value={p.id}>{p.id === 'openai' ? 'OpenAI' : 'Claude'} · {p.model}</option>)}
            {!workspace && <option value="manual">Use Claude or Codex by copy and paste</option>}
            {!workspace && <optgroup label="Your OpenRouter account">
              {models.map(([value, name]) => <option key={value} value={value}>{name} · OpenRouter</option>)}
              <option value="custom">Other OpenRouter model</option>
            </optgroup>}
          </select>
        </label>
        {manual ? <p>Use your own AI app. Check for secrets before copying. Your clipboard may sync across devices. <a href="?mcp=1#setup" target="_blank" rel="noreferrer">Connect via MCP</a> for direct agent access.</p> : router ? <>
          {provider === 'custom' && <label>OpenRouter model ID<input name="assistant-custom" placeholder="provider/model" maxLength={150} value={custom} onChange={e => { reset(false); setCustom(e.target.value) }} /></label>}
          <div className="assistant__row">
            <span>Uses your OpenRouter credits. Your question and chosen context go to OpenRouter and its model provider. Your key stays in this tab.</span>
            <button type="button" className="button" onClick={() => {
              if (active && connected()) { disconnect(); setActive(false); reset() }
              else void run(true)
            }}>{active && connected() ? 'Disconnect' : 'Connect OpenRouter'}</button>
          </div>
        </> : <p>{temporary ? 'Limited temporary access. Use sample data only.' : 'Your workspace pays for requests.'} Sruja sends your question and chosen context to {provider === 'openai' ? 'OpenAI' : 'Anthropic'}.</p>}
        <div className="assistant__tabs" role="group" aria-label="Response">
          <button type="button" aria-pressed={intent === 'ask'} onClick={() => setIntent('ask')}>Ask a question</button>
          <button type="button" aria-pressed={intent === 'draft'} onClick={() => setIntent('draft')}>Draft a diagram</button>
        </div>
        <label>{intent === 'draft' ? 'What should we design?' : 'Your question'}
          <textarea name="assistant-question" rows={3} maxLength={2000} autoComplete="off" value={question} onChange={e => setQuestion(e.target.value)}
            placeholder={intent === 'draft' ? 'An order service that queues receipts for an email worker' : 'Where could this design lose a message?'} />
        </label>
        {eligible ? <>
          <label>Diagram context
            <select name="assistant-scope" value={options.scope} onChange={e => choose({ ...options, scope: e.target.value as Scope })}>
              <option value="none">Exclude current diagram</option>
              <option value="selection">Selected blocks ({selected.length})</option>
              <option value="diagram">Current diagram</option>
            </select>
          </label>
          {options.scope === 'none' && <p>
            The current diagram is excluded. The previous question and answer, if included, can still carry details from it.
            {selected.length > 0 && ` To include the ${selected.length === 1 ? 'selected block' : `${selected.length} selected blocks`}, choose Selected blocks or Current diagram.`}
          </p>}
          {other.length > 0 && <label>Compare with
            <select name="assistant-related" value={options.related} onChange={e => choose({ ...options, related: e.target.value })}>
              <option value="">No other diagram</option>
              {other.map(d => <option value={d.id} key={d.id}>{d.name}</option>)}
            </select>
          </label>}
          {(options.scope !== 'none' || options.related) && <label className="assistant__check">
            <input name="assistant-decisions" type="checkbox" checked={options.decisions} onChange={e => choose({ ...options, decisions: e.target.checked })} />
            Include accepted decisions in scope
          </label>}
          {(options.scope !== 'none' || options.related) && <label className="assistant__check">
            <input name="assistant-references" type="checkbox" checked={options.references} onChange={e => choose({ ...options, references: e.target.checked })} />
            Include documentation and schema URLs. Check paths for secrets.
          </label>}
        </> : <p>Team-linked diagrams aren’t shared here. Use the <a href="?mcp=1#setup" target="_blank" rel="noreferrer">approved MCP connection</a> for team context.</p>}
        {previous && <label className="assistant__check"><input name="assistant-history" type="checkbox" checked={history} onChange={e => setHistory(e.target.checked)} />Include the last question and answer</label>}
        {!fresh ? <div role="alert">
          <p>{preview ? 'Your selection or diagram changed.' : 'No eligible blocks. Select blocks or change the context.'}</p>
          <button type="button" className="button" onClick={refresh}>Refresh preview</button>
        </div> : context ? <section className="assistant__preview">
          <strong>{manual ? 'Context to copy' : 'Context to send'}</strong>
          {preview?.partial && <p>Partial preview. Some content was omitted or shortened.</p>}
          <pre tabIndex={0}>{context}</pre>
          {context.length > 16000 && <p role="alert">Reduce context to 16,000 characters or less.</p>}
        </section> : <p>No diagram context included. Leave out secrets.</p>}
        {temporary && service?.turnstile && (verify
          ? <PersonCheck site={service.turnstile} action="assistant" onProof={setProof} askAgain={0} />
          : <button className="button" type="button" onClick={() => setVerify(true)}>Verify with Cloudflare</button>)}
        {manual ? fresh && <div hidden={sample}><AgentHandoff intent={intent} question={question} context={context} ready={prepared} current={current} open={open} /></div> :
        <button type="button" className="button button--primary" disabled={!ready} onClick={() => void run()}>{intent === 'draft' ? 'Generate proposal' : 'Send question'}</button>}
      </>}
    </fieldset>
    {pending && <button type="button" className="button" onClick={stop}>Stop</button>}
    <div ref={answer} role="status">{pending ? 'Waiting for a response…' : status}</div>
    {turns.length > 1 && <details>
      <summary>Earlier turns ({turns.length - 1})</summary>
      {turns.slice(0, -1).map((turn, index) => <div key={index}><strong>{turn.question}</strong><p>{turn.intent === 'ask' ? turn.answer : proposalOf(turn.answer)?.proposal}</p></div>)}
    </details>}
    {previous && !sample && <section className="assistant__answer">
      <strong>{previous.question}</strong>
      {previous.intent === 'ask' && <p>{previous.answer}</p>}
    </section>}
    {draft && <section ref={proposal} tabIndex={-1} aria-label={sample ? 'Sample proposal' : 'Proposed diagram'}>
      <strong>{sample ? 'Sample proposal · no AI request' : 'Proposed diagram · check before opening'}</strong>
      {sample && <p>A built-in example to look at here. Open in Sruja adds it as a separate system and leaves your diagram unchanged.</p>}
      <div className="mcp-page"><Preview key={JSON.stringify(draft)} draft={draft} open={open} /></div>
    </section>}
    <footer>
      <button type="button" className="button" disabled={pending} onClick={() => setSample(!sample)}>{sample ? 'Hide sample' : 'Try sample draft'}</button>
      {turns.length > 0 && <button type="button" className="button" disabled={pending} onClick={() => reset()}>Clear chat</button>}
      {!manual && <p>You can also work from Claude or Codex directly: <a href="?mcp=1#setup" target="_blank" rel="noreferrer">Connect via MCP</a>.</p>}
      <p>Review AI answers before acting. Up to six turns stay in this tab until you end the chat, switch diagrams or reload.</p>
    </footer>
  </div>
}
