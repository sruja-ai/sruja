import { useEffect, useState } from 'react'
import { planSuggestion } from '../io/agentSuggestion.ts'
import type { ProposedChange } from '../io/proposedChange.ts'
import { allowSharing, clearSuggestion, stopAgentLink, useAgentLink } from '../state/agentLink.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { Dialog } from './Dialog.tsx'
import { AgentAsk } from './AgentAsk.tsx'
import { ProposalReview } from './ProposedChange.tsx'
import { SingleChangeReview } from './SingleChangeReview.tsx'
import './agentLink.css'

/** Shows that a coding agent is linked, the suggestion that waits, and the way to stop. Draws nothing without a link. */
export function AgentLinkBar() {
  const { status, isAllowed, fileName, isStopConfirmed, withdrawalPending, suggestion, diagramId, isReviewing } = useAgentLink()
  const openId = useDiagrams((state) => state.id)
  if (status === 'off') return null

  if (status === 'ended') {
    return (
      <section className="agent-link" aria-label="Coding agent">
        <p role="status">The link to your coding agent has ended. Your diagram is still here, but this page can no longer save to the file.
          {!isStopConfirmed && ' The command did not confirm it. End the command too, or the agent may still read the diagram as it was last shared.'}</p>
        <div className="agent-link__actions">
          <button type="button" className="button" onClick={() => useDiagrams.getState().saveAs()}>Download a copy</button>
          <button type="button" className="button" onClick={() => useAgentLink.setState({ status: 'off' })}>Hide</button>
        </div>
      </section>
    )
  }

  if (!isAllowed && status === 'linked') {
    return (
      <section className="agent-link" aria-label="Coding agent">
        <p role="status">Let your coding agent see {fileName}? It sees your changes as you draw, before you save, and can suggest changes.</p>
        <div className="agent-link__actions">
          <button type="button" className="button button--primary" onClick={allowSharing}>Allow</button>
          <button type="button" className="button" onClick={() => void stopAgentLink()}>Stop</button>
        </div>
      </section>
    )
  }

  async function review() {
    if (diagramId !== null && openId !== diagramId) await useDiagrams.getState().open(diagramId)
    if (useDiagrams.getState().id === diagramId) useAgentLink.setState({ isReviewing: true })
  }

  return (
    <section className="agent-link" aria-label="Coding agent">
      <p role="status">
        {withdrawalPending ? `Your coding agent may still see an earlier copy of ${fileName}. Retrying…`
          : status === 'silent' ? 'The link to your coding agent does not answer. Keep drawing: this page keeps trying. If you ended the command, download a copy.'
          : openId !== diagramId ? `This diagram is not linked to your coding agent. Open ${fileName} to resume sharing.`
          : suggestion ? 'Your coding agent suggests a change.'
          : 'Linked to your coding agent. It can read this diagram and suggest changes.'}
      </p>
      <div className="agent-link__actions">
        {status === 'silent' && <button type="button" className="button" onClick={() => useDiagrams.getState().saveAs()}>Download a copy</button>}
        <AgentAsk />
        {suggestion && <button type="button" className="button button--primary" onClick={() => void review()}>Review</button>}
        <button type="button" className="button" onClick={() => void stopAgentLink()}>Stop</button>
      </div>
      {suggestion && isReviewing && openId === diagramId && <SuggestionReview />}
    </section>
  )
}

function SuggestionReview() {
  const suggestion = useAgentLink((state) => state.suggestion)
  const base = useAgentLink((state) => state.base)
  const live = useDiagram((state) => state.model)
  const packs = useDiagram((state) => state.packs)
  const [plan, setPlan] = useState<ProposedChange>()
  const [problem, setProblem] = useState('')
  const [checks, setChecks] = useState(0)

  useEffect(() => {
    if (!suggestion) return
    let isCurrent = true
    planSuggestion(suggestion, base, live).then((next) => {
      if (!isCurrent) return
      setPlan(next)
      setProblem('')
    }, (reason: unknown) => {
      if (!isCurrent) return
      setPlan(undefined)
      setProblem(reason instanceof Error ? reason.message : 'This suggestion could not be checked.')
    })
    return () => { isCurrent = false }
  }, [suggestion, base, live, checks])

  if (!suggestion) return null
  const { file, line } = suggestion.source
  function applied() {
    void clearSuggestion()
    useUi.getState().toast('info', 'The suggestion is on your diagram. Undo takes it back, and Save writes it to the file.')
  }
  return (
    <Dialog title="Suggestion from your coding agent" onClose={() => useAgentLink.setState({ isReviewing: false })}>
      <div className="agent-suggestion">
        <dl>
          <dt>Why</dt>
          <dd>{suggestion.reason}</dd>
          <dt>Source</dt>
          <dd><code>{line === undefined ? file : `${file}:${line}`}</code></dd>
        </dl>
        {problem && <p role="alert">{problem}</p>}
        {!plan && !problem && <p role="status">Checking the suggestion…</p>}
        {plan?.items.length === 1 && <SingleChangeReview plan={plan} packs={packs} onApplied={applied} onDiscard={() => void clearSuggestion()} />}
        {plan && plan.items.length !== 1 && <ProposalReview plan={plan} packs={packs} recheck={() => setChecks(checks + 1)} onApplied={applied} />}
        {plan?.items.length !== 1 && <button type="button" className="button" onClick={() => void clearSuggestion()}>Discard suggestion</button>}
      </div>
    </Dialog>
  )
}
