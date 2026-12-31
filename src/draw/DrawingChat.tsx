import { useEffect, useRef, useState } from 'react'
import type { HostedDraft } from '../io/hostedDraft.ts'
import { Preview, type OpenDraft } from '../mcp/DraftPreview.tsx'
import { example } from '../mcp/example.ts'
import { PersonCheck } from '../panels/PersonCheck.tsx'
import { draw, drawingContext, drawingSite } from './luna.ts'
import '../mcp/access.css'
import './drawing.css'

type Turn = { message: string; draft: HostedDraft }

function notice(error: unknown) {
  if (error instanceof Error && error.message === 'quota') return 'The AI limit has been reached. Try later or continue in the editor.'
  if (error instanceof Error && error.message === 'invalid') return 'Luna did not return a usable diagram. Try describing a smaller system.'
  return 'Luna could not complete this request. You can retry or continue in the editor.'
}

export function DrawingChat({ open }: { open: OpenDraft }) {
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
    const title = document.title
    document.title = 'Draw with Luna · Sruja'
    void drawingSite(controller.signal).then(setSite, () => {
      if (!controller.signal.aborted) setSite('')
    })
    return () => {
      document.title = title
      controller.abort()
      active.current?.abort()
    }
  }, [])

  function resetProof() {
    setProof(null)
    setVerify(false)
  }

  function revise(next: Turn[]) {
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
      requestAnimationFrame(() => preview.current?.focus())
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

  return <main className="drawing-chat">
    <header><a href="./"><img width="28" height="28" src="./favicon.svg" alt="" /> Sruja</a>
      <a href="?check=1">Check a deployment →</a></header>
    <div className="drawing-grid">
      <section className="drawing-compose">
        <b>GPT-6 Luna</b>
        <h1>{previous ? 'Refine your diagram' : 'Describe your system'}</h1>
        {turns.length === 0 && <p>Tell Luna what connects to what. Review the diagram, ask for changes and open it in Sruja when you’re ready.</p>}
        {turns.length > 1 && <details><summary>Earlier turns ({turns.length - 1})</summary>
          {turns.slice(0, -1).map(({ message, draft }, i) => <div key={i}><p className="drawing-message">{message}</p><p>{draft.proposal}</p></div>)}
        </details>}
        {previous && <>
          <p className="drawing-message">{turns.at(-1)!.message}</p>
          <p>{previous.proposal}</p>
          {previous.questions?.[0] && <p><strong>{previous.questions[0]}</strong></p>}
          <button type="button" className="button" disabled={pending} onClick={() => revise(turns.slice(0, -1))}>Undo last turn</button>
          {' '}<button type="button" className="button" disabled={pending} onClick={() => { setMessage(''); revise([]) }}>Start over</button>
        </>}
        {site === undefined ? <p role="status">Checking Luna availability…</p> : site ? <>
          <label htmlFor="draw-message">{previous ? 'What would you change?' : 'What should we draw?'}</label>
          <textarea ref={field} id="draw-message" autoComplete="off" maxLength={2000} rows={4} disabled={pending}
            value={message} onChange={event => setMessage(event.target.value)}
            placeholder={previous ? 'Add a dead letter queue for undelivered receipts.' : 'A React store calls an orders API that uses PostgreSQL and Stripe.'} />
          {!message && !previous && <button type="button" className="button" onClick={() => {
            setMessage('Draw a React store with a Node.js orders API, PostgreSQL and Stripe. Show a risk around payment retries.')
            field.current?.focus()
          }}>Try a store prompt</button>}
          <small>Sending shares your message{previous ? ' and the current draft' : ''} with OpenAI. Leave out secrets and personal data. Up to 100 interactions are available each day across all visitors.</small>
          {previous && <details><summary>Draft sent with this message</summary><pre>{JSON.stringify(drawingContext(previous), null, 2)}</pre></details>}
          {pending ? <><p role="status">Drawing your proposal…</p><button className="button" onClick={stop}>Stop</button></>
            : verify ? <>
              <PersonCheck site={site} action="drawing" onProof={setProof} askAgain={0} />
              <button className="button button--primary" disabled={!proof || !message.trim()} onClick={() => void submit()}>Send to Luna</button>
              {' '}<button className="button" onClick={resetProof}>Cancel</button>
            </> : <button className="button button--primary" disabled={!message.trim()} onClick={() => setVerify(true)}>Verify with Cloudflare</button>}
        </> : <p role="status">Luna is unavailable here. Explore the sample or choose Describe your system in the editor to draw from an outline locally.</p>}
        {error && <p role="alert">{error} Your diagram is unchanged.</p>}
        {previous && <button className="button" onClick={() => preview.current?.focus()}>View current diagram ↓</button>}
        <p><a href="./">Open editor →</a></p>
      </section>
      <div className="drawing-preview mcp-page" tabIndex={-1} ref={preview}>
        <strong>{previous ? 'Your draft' : 'Sample · No AI request'}</strong>
        {!previous && site && <button className="button" onClick={() => revise([{ message: 'Start with the receipts sample.', draft: example }])}>Use this sample</button>}
        <Preview key={JSON.stringify(previous ?? example)} draft={previous ?? example} open={draft => {
          active.current?.abort()
          open(draft)
        }} />
        {previous && <button className="button" onClick={() => field.current?.focus()}>Ask for changes ↑</button>}
      </div>
    </div>
  </main>
}
