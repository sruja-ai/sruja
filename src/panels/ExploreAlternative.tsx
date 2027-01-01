import { useEffect, useRef, useState } from 'react'
import { useDecisionPopover } from '../canvas/decisionPopoverState.ts'
import { SUGGESTION_BASE_UNKNOWN, type AgentSuggestion } from '../io/agentSuggestion.ts'
import type { AskClientInfo } from '../io/agentAsk.ts'
import { exampleProposalFor } from '../io/exampleProposal.ts'
import type { ProposedChange } from '../io/proposedChange.ts'
import type { Model } from '../model/types.ts'
import { openAsk, useAgentAsk } from '../state/agentAsk.ts'
import { clearSuggestion, useAgentLink } from '../state/agentLink.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import type { Selection } from '../state/uiSelection.ts'
import { ownsTurn, planFromExampleProposal, planFromLink, planFromPaste, proposalProblem, type AskedHere } from './exploreAlternative.ts'
import { ProposalReview } from './ProposedChange.tsx'

/*
 * "Explore alternative" on a #1125 marker's explanation: one proposed reroute, opened from wherever it can come.
 * A coding agent that can be asked starts an Ask here, and its suggestion is reviewed here once the link holds it.
 * Otherwise the bundled example proposal is offered on the shipped example alone, and a paste anywhere. The review
 * is the same panel as everywhere, so what it addresses and costs, its ghosts and its one undoable Accept are too.
 * Nothing here writes the drawing: Discard, Edit the drawing, or closing the explanation put the preview away.
 *
 * An Ask started here is known by the id of its turn and the revision its question named, and a suggestion is said to
 * be its own only while the turn held now is that very one and the suggestion was made against that revision: the panel
 * ends that Ask and no other on Edit the drawing and Discard, and closing the explanation ends none. A turn that produced
 * a suggestion has settled by the time the link holds it, so no running turn is ever the suggestion's own when the review
 * goes away. The record lives with the mounted entry: an explanation closed and opened again claims no Ask, which is the
 * safe side, since the only turns a claim could end are other questions.
 */

type Props = {
  /** The decision the connection conflicts with, which the Ask is about. */
  decisionId: string
  connectionId: string
  onEditRoute: () => void
  onShowInReview: () => void
}

/** What a source made of the drawing: a plan, or the reason there is none. */
type Outcome = { plan: ProposedChange } | { problem: string }
/** An outcome kept with what it was made from, so one made for an earlier drawing or suggestion is never shown as the current one. */
type Made<S> = { source: S; live: Model; outcome: Outcome }

/** Closes the explanation of `connectionId`, which takes its review and preview with it. */
const closeExplanation = (connectionId: string) => useDecisionPopover.getState().close(connectionId)

export function ExploreAlternative({ decisionId, connectionId, onEditRoute, onShowInReview }: Props) {
  const client = useAgentLink((state) => state.client)
  const canAsk = useAgentLink((state) => state.status === 'linked' && state.isAllowed)
  const openId = useDiagrams((state) => state.id)
  const linkDiagram = useAgentLink((state) => state.diagramId)
  const suggestion = useAgentLink((state) => state.suggestion)
  // The agent's way when it can be asked from here, or when its suggestion waits for this drawing. A link that is silent,
  // or whose sharing was not allowed, is explained on its own bar; the ways that need no agent stay open here until then.
  const agent = client !== null && (canAsk || (suggestion !== null && linkDiagram === openId))
  return (
    <>
      {agent
        ? <FromAgent client={client} decisionId={decisionId} connectionId={connectionId} />
        : <FromOffline connectionId={connectionId} />}
      <div className="decision-popover__actions">
        <button type="button" className="button" onClick={onEditRoute}>Edit route in Properties</button>
        <button type="button" className="button" onClick={onShowInReview}>Show in Review</button>
      </div>
    </>
  )
}

function FromAgent({ client, decisionId, connectionId }: { client: AskClientInfo; decisionId: string; connectionId: string }) {
  const suggestion = useAgentLink((state) => state.suggestion)
  const base = useAgentLink((state) => state.base)
  const linkDiagram = useAgentLink((state) => state.diagramId)
  const openId = useDiagrams((state) => state.id)
  const live = useDiagram((state) => state.model)
  const packs = useDiagram((state) => state.packs)
  /** The turn the page holds now, running or settled: the review owns an Ask only while this is the one it started. */
  const turn = useAgentAsk((state) => state.turn)
  const [checks, setChecks] = useState(0)
  const [made, setMade] = useState<Made<AgentSuggestion> | null>(null)
  const source = suggestion !== null && linkDiagram === openId ? suggestion : null

  useEffect(() => {
    if (source === null) return
    let current = true
    void planFromLink(live, { suggestion: source, base, diagramId: linkDiagram }, openId).then(
      // Null with a suggestion for this drawing is a link that no longer holds the drawing the agent read, which is no doing of the person's.
      // The agent bar resizes as the reply arrives. Let the canvas finish that resize before
      // opening the review, which also changes the available height on a phone.
      (plan) => requestAnimationFrame(() => requestAnimationFrame(() => {
        if (current) setMade({ source, live, outcome: plan ? { plan } : { problem: SUGGESTION_BASE_UNKNOWN } })
      })),
      (reason: unknown) => { if (current) setMade({ source, live, outcome: { problem: proposalProblem(reason) } }) },
    )
    return () => { current = false }
  }, [source, base, linkDiagram, openId, live, checks])

  const shown = made !== null && made.source === source && made.live === live ? made.outcome : null
  const reviewing = shown !== null && 'plan' in shown

  // Picking the connection for the Ask is the explanation's doing, so closing the explanation gives back what it replaced.
  // Only while nobody has picked since: the selection is compared with the very object the Ask left, so Edit route in
  // Properties and Show in Review, which pick anew as they close this, keep theirs.
  const askSelection = useRef<{ before: Selection; picked: Selection } | null>(null)
  /** The Ask the entry started, once it sent a question: the turn's id and the revision it was sent against. The record `ownsTurn` goes by, which the review's props read, so it is state and not a ref. */
  const [asked, setAsked] = useState<AskedHere>(null)
  const watching = useRef<(() => void) | null>(null)
  useEffect(() => () => {
    watching.current?.()
    const ask = askSelection.current
    if (ask && useUi.getState().selected === ask.picked) useUi.getState().select(ask.before, { keepTab: true })
  }, [])

  /**
   * Starts the Ask about this connection: the Ask is scoped to the selection, so the connection is picked first. Its
   * dialog is the agent bar's own, so the question it sends is recognised by watching for it: a running turn other than
   * the one held when the dialog opened was sent from here, and is remembered by its id and the revision it names; a
   * dialog closed without one sent nothing from here.
   */
  function startAsk() {
    const ui = useUi.getState()
    const before = ui.selected
    ui.select({ edges: [connectionId] }, { keepTab: true })
    askSelection.current = { before, picked: useUi.getState().selected }
    // The record is of the latest Ask opened here: one closed without a question sent leaves nothing to own.
    setAsked(null)
    const held = useAgentAsk.getState().turn?.requestId
    const stop = useAgentAsk.subscribe((state) => {
      const turn = state.turn
      if (turn && turn.requestId !== held && turn.state === 'running') {
        setAsked({ requestId: turn.requestId, baseRevision: turn.baseRevision })
        stop()
      } else if (!state.isOpen) stop()
    })
    watching.current = stop
    openAsk()
  }

  function applied() {
    void clearSuggestion()
    useUi.getState().toast('info', 'The suggestion is on your diagram. Undo takes it back, and Save writes it to the file.')
    closeExplanation(connectionId)
  }

  if (source === null) {
    return (
      <div className="decision-popover__actions">
        <button type="button" className="button button--primary" onClick={startAsk}>
          {decisionId === '' ? `Ask ${client.name}` : `Ask ${client.name} about decision ${decisionId}`}
        </button>
      </div>
    )
  }
  if (shown === null) return <p role="status">Checking the suggestion…</p>
  if (!reviewing) {
    return (
      <>
        <p role="alert">{shown.problem}</p>
        <div className="decision-popover__actions">
          <button type="button" className="button" onClick={() => void clearSuggestion()}>Discard</button>
        </div>
      </>
    )
  }
  return (
    <ProposalReview
      plan={shown.plan}
      packs={packs}
      recheck={() => setChecks(checks + 1)}
      onApplied={applied}
      onEdit={() => closeExplanation(connectionId)}
      onDiscard={() => void clearSuggestion()}
      ownsAsk={ownsTurn(asked, turn, source)}
    />
  )
}

/** The two sources that need no agent. The example proposal is offered only while the drawing is the shipped example. */
function FromOffline({ connectionId }: { connectionId: string }) {
  const live = useDiagram((state) => state.model)
  const packs = useDiagram((state) => state.packs)
  const [example, setExample] = useState(false)
  const [pasting, setPasting] = useState(false)
  const [text, setText] = useState('')
  const [made, setMade] = useState<{ source: 'example' | 'paste'; outcome: Outcome } | null>(null)
  const attempt = useRef(0)

  useEffect(() => {
    let current = true
    void exampleProposalFor(live).then((proposal) => { if (current) setExample(proposal !== null) })
    return () => { current = false }
  }, [live])

  /** Plans from one source. A later plan or edit of the paste leaves an earlier answer unshown. */
  async function plan(source: 'example' | 'paste', make: () => Promise<ProposedChange>) {
    const token = ++attempt.current
    try {
      const plan = await make()
      if (token === attempt.current) setMade({ source, outcome: { plan } })
    } catch (reason) {
      if (token === attempt.current) setMade({ source, outcome: { problem: proposalProblem(reason) } })
    }
  }
  const again = () => (made?.source === 'example' ? plan('example', () => planFromExampleProposal(live, live)) : plan('paste', () => planFromPaste(live, text, packs)))

  if (made && 'plan' in made.outcome) {
    return (
      <ProposalReview
        plan={made.outcome.plan}
        packs={packs}
        recheck={() => void again()}
        onApplied={() => {
          setMade(null)
          useUi.getState().toast('info', 'Local draft updated. Review the questions before publishing.')
          closeExplanation(connectionId)
        }}
        onEdit={() => closeExplanation(connectionId)}
        onDiscard={() => setMade(null)}
      />
    )
  }
  const problem = made && 'problem' in made.outcome ? made.outcome.problem : ''
  return (
    <>
      <div className="decision-popover__actions">
        {example && <button type="button" className="button button--primary" onClick={() => void plan('example', () => planFromExampleProposal(live, live))}>Use the example proposal</button>}
        <button type="button" className="button" aria-expanded={pasting} onClick={() => setPasting(!pasting)}>Paste a proposal</button>
      </div>
      <p className="decision-popover__agent">To ask Codex here, <a href="https://github.com/sruja-ai/sruja/blob/main/docs/cli.md#ask-from-the-canvas" target="_blank" rel="noreferrer">open a linked local editor</a>.</p>
      {pasting && (
        <>
          <label className="field">
            <span className="field__label">Reply from the chat or agent</span>
            <textarea id="explore-proposal" className="text-input" rows={5} maxLength={150000} value={text} onChange={(event) => { attempt.current++; setText(event.target.value); setMade(null) }} />
          </label>
          <div className="decision-popover__actions">
            <button type="button" className="button" disabled={!text.trim()} onClick={() => void plan('paste', () => planFromPaste(live, text, packs))}>Check proposal</button>
          </div>
        </>
      )}
      {problem !== '' && <p role="alert">{problem}</p>}
    </>
  )
}
