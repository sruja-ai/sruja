import { useState } from 'react'
import type { AskClientInfo, AskTurn } from '../io/agentAsk.ts'
import type { ViolatedBinding } from '../io/askScope.ts'
import type { Model } from '../model/types.ts'
import { ask, cancelAsk, closeAsk, openAsk, useAgentAsk } from '../state/agentAsk.ts'
import { useAgentLink } from '../state/agentLink.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { askScope } from '../io/askScope.ts'
import { askedAbout, outcomeOf, WHAT_THE_CLIENT_RECEIVES } from './askedAbout.ts'
import { Dialog } from './Dialog.tsx'
import './agentLink.css'

/*
 * The deliberate Ask: a button on the agent bar, and the dialog that says what will leave the
 * page before the person sends. Selecting or dragging sends nothing; only Send does. Drawn only
 * when the link was started with a client and the person allowed sharing.
 */

/** A violated binding as the person reads it: the decision, the one permitted caller and this connection, by the names on the drawing and then by the ids that travel. */
function violatedAbout(model: Model, one: ViolatedBinding): string {
  const name = (id: string) => model.nodes.find((node) => node.id === id)?.name ?? id
  return `Decision ${one.decisionId}: only ${name(one.serviceId)} (${one.serviceId}) may reach ${name(one.databaseId)} (${one.databaseId}) directly; this connection is ${name(one.callerId)} (${one.callerId}) → ${name(one.databaseId)}`
}

/** The Ask button, and the dialog while it is open. */
export function AgentAsk() {
  const { status, isAllowed, client, fileName, diagramId } = useAgentLink()
  const { isOpen, turn } = useAgentAsk()
  const openId = useDiagrams((state) => state.id)
  if (status !== 'linked' || !isAllowed || client === null) return null
  // An answer stays with the diagram it was asked of; elsewhere the button only offers to ask.
  const settledHere = turn !== null && turn.diagramId === openId && turn.state !== 'running' && turn.state !== 'cancelled'
  return (
    <>
      <button type="button" className="button" aria-haspopup="dialog" aria-expanded={isOpen} onClick={openAsk}>
        {settledHere ? 'See the answer' : 'Ask'}
      </button>
      {isOpen && <AgentAskDialog client={client} fileName={fileName} diagramId={diagramId} />}
    </>
  )
}

function AgentAskDialog({ client, fileName, diagramId }: { client: AskClientInfo; fileName: string; diagramId: string | null }) {
  const openId = useDiagrams((state) => state.id)
  const { turn, refusal, isSending } = useAgentAsk()
  const model = useDiagram((state) => state.model)
  const selected = useUi((state) => state.selected)
  const [question, setQuestion] = useState('')

  // The answer is never shown over another diagram: the person is offered the one it was asked of.
  if (diagramId === null || openId !== diagramId) {
    return (
      <Dialog title={`Ask ${client.name}`} onClose={closeAsk}>
        <p className="dialog__text">The question is for {fileName}. Open it to ask, or to read an answer there.</p>
        <button type="button" className="button button--primary" onClick={() => void useDiagrams.getState().open(diagramId ?? '')}>Open {fileName}</button>
      </Dialog>
    )
  }

  const mine: AskTurn | null = turn !== null && turn.diagramId === diagramId ? turn : null

  if (mine?.state === 'running') {
    return (
      <Dialog title={`Ask ${client.name}`} onClose={closeAsk}>
        <div className="agent-ask">
          <p role="status">{client.name} is thinking… You can keep drawing.</p>
          {refusal !== null && <p role="alert">{refusal}</p>}
          {mine.progress.length > 0 && (
            <ol className="agent-ask__progress" aria-label="What the client did">
              {mine.progress.map((line, at) => <li key={at}>{line}</li>)}
            </ol>
          )}
          <div className="agent-link__actions">
            <button type="button" className="button" onClick={() => void cancelAsk()}>Stop</button>
          </div>
        </div>
      </Dialog>
    )
  }

  if (mine !== null) {
    const outcome = mine.state === 'answered' ? null : mine.state === 'cancelled' && mine.reason ? mine.reason : outcomeOf(mine.state, client.name)
    return (
      <Dialog title={`Ask ${client.name}`} onClose={closeAsk}>
        <div className="agent-ask">
          {outcome !== null && <p role="status">{outcome}</p>}
          {mine.answer !== null && <p className="agent-ask__answer">{mine.answer}</p>}
          {mine.reason !== null && mine.reason !== outcome && <p>{mine.reason}</p>}
          {mine.usage !== null && <p className="agent-ask__used">Used {mine.usage.inputTokens.toLocaleString()} input and {mine.usage.outputTokens.toLocaleString()} output tokens.</p>}
          <div className="agent-link__actions">
            <button type="button" className="button" onClick={() => useAgentAsk.setState({ turn: null, refusal: null })}>Ask again</button>
          </div>
        </div>
      </Dialog>
    )
  }

  const about = askedAbout(model, selected)
  const { decisions, uncertain, violated } = askScope(model, selected)
  return (
    <Dialog title={`Ask ${client.name}`} onClose={closeAsk}>
      <div className="agent-ask">
        <dl className="agent-suggestion">
          <dt>Client</dt>
          <dd>{client.name}</dd>
          <dt>You selected</dt>
          <dd>{about.length > 0 ? about.join(', ') : 'Nothing yet. Select a block or connection first.'}</dd>
          {uncertain.length > 0 && <>
            <dt>Needs verification</dt>
            <dd>{uncertain.map(item => [item.id, item.property, item.status].filter(Boolean).join(' · ')).join(', ')}</dd>
          </>}
          <dt>Selected IDs</dt>
          <dd>{[...selected.nodes, ...selected.edges].join(', ') || 'None'}</dd>
          <dt>Decision</dt>
          <dd>{decisions.length > 0 ? decisions.map((decision) => `${decision.target} · ${decision.statement} (${decision.status}${decision.date ? `, ${decision.date}` : ''})`).join(' ') : 'No decision is recorded on the selection.'}</dd>
          {violated.length > 0 && <>
            <dt>Violates a decision</dt>
            <dd>{violated.map((one) => violatedAbout(model, one)).join(' ')}</dd>
          </>}
          <dt>Linked diagram</dt>
          <dd>{fileName}, with your unsaved changes</dd>
          <dt>{client.name} receives</dt>
          <dd>{WHAT_THE_CLIENT_RECEIVES}</dd>
          <dt>Beyond the diagram</dt>
          <dd>{client.access}</dd>
        </dl>
        <p className="form__notice">Each Send is one turn of the client, billed to its account. A question is never sent again on its own.</p>
        <label className="field">
          <span className="field__label">Question</span>
          <textarea id="agent-ask-question" name="agent-ask-question" className="text-input" rows={3} maxLength={1000} value={question} onChange={(event) => setQuestion(event.target.value)} />
        </label>
        {refusal !== null && <p role="alert">{refusal}</p>}
        <div className="agent-link__actions">
          <button type="button" className="button button--primary" disabled={question.trim() === '' || isSending} onClick={() => void ask(question)}>Send</button>
        </div>
      </div>
    </Dialog>
  )
}
