import { Suspense, useMemo, useState } from 'react'
import { BookmarkPlus } from 'lucide-react'
import { decisionsAbout } from '../model/decisions.ts'
import type { Decision, DecisionInput } from '../model/decisions.ts'
import { safeHref } from '../model/about.ts'
import { useDiagram } from '../state/store.ts'
import { useDecisionPopover } from '../canvas/decisionPopoverState.ts'
import { lazyPart } from './lazyPart.ts'
import { FormSection, TextField, TextAreaField } from './fields.tsx'

const DecisionBinding = lazyPart(() => import('./DecisionBinding.tsx').then((part) => ({ default: part.DecisionBinding })))

/*
 * The decisions kept beside what they are about (roadmap #172): one sentence, or a link to the ADR
 * that says more, with the context and trade-offs whoever decides chooses to leave. A later decision
 * supersedes an earlier one; the earlier words stand for their reasoning.
 */

/** The decisions of one target — a block or connection id, or `diagram` for the drawing itself. */
export function DecisionsSection({ target }: { target: string }) {
  // The store is asked only for the list it holds; the filter runs beside the render. A selector that
  // filtered handed React a fresh array on every read, which never settles (the whole-branch review).
  const stored = useDiagram((state) => state.model.decisions)
  const edges = useDiagram((state) => state.model.edges)
  const decisionEdgeReturn = useDecisionPopover((state) => state.edgeReturn)
  const canReturnToEdge = decisionEdgeReturn !== null && edges.some((one) => one.id === decisionEdgeReturn.edgeId && one.from === decisionEdgeReturn.from && one.to === decisionEdgeReturn.to)
  const decisions = useMemo(() => decisionsAbout({ decisions: stored } as Parameters<typeof decisionsAbout>[0], target), [stored, target])
  const [recording, setRecording] = useState(false)
  const [superseding, setSuperseding] = useState<string | null>(null)
  const [draft, setDraft] = useState<DecisionInput>({ statement: '' })

  const decide = () => {
    if (draft.statement.trim() === '') return
    const { addDecision, supersedeDecision } = useDiagram.getState()
    if (superseding !== null) supersedeDecision(superseding, draft)
    else addDecision(target, draft)
    setDraft({ statement: '' })
    setRecording(false)
    setSuperseding(null)
  }

  return (
    <FormSection title="Decisions">
      {canReturnToEdge && (
        <button type="button" className="link-button decisions__return" onClick={() => useDecisionPopover.getState().requestReturn()}>
          Return to connection
        </button>
      )}
      {decisions.length === 0 && <p className="decisions__empty">Nothing decided here yet.</p>}
      <ul className="decisions">
        {decisions.map((decision) => (
          <DecisionRow key={decision.id} decision={decision} onSupersede={() => { setSuperseding(decision.id); setRecording(true); setDraft({ statement: '' }) }} superseding={superseding === decision.id} />
        ))}
      </ul>
      {!recording && (
        <button type="button" className="button" onClick={() => { setRecording(true); setDraft({ statement: '' }) }}>
          <BookmarkPlus size={14} aria-hidden="true" />
          Record a decision
        </button>
      )}
      {recording && (
        <div className="decisions__form">
          {superseding !== null && (
            <p className="form__notice">This supersedes the decision above; its words stay for their reasoning.</p>
          )}
          <TextField label="What was decided" value={draft.statement} onChange={(statement) => setDraft({ ...draft, statement })} placeholder="One sentence, or the ADR says it and this names it." />
          <TextAreaField label="Why" value={draft.context ?? ''} onChange={(context) => setDraft({ ...draft, context })} placeholder="What was known when it was made." />
          <TextAreaField label="Trade-offs" value={draft.tradeoffs ?? ''} onChange={(tradeoffs) => setDraft({ ...draft, tradeoffs })} placeholder="What this choice gives up." />
          <TextField label="Link to the ADR" value={draft.link ?? ''} onChange={(link) => setDraft({ ...draft, link })} placeholder="https://example.com/adr/7" />
          <TextField label="Decided on" value={draft.date ?? ''} onChange={(date) => setDraft({ ...draft, date })} placeholder="2026-12-10" />
          <div className="decisions__actions">
            <button type="button" className="button" onClick={decide}>
              Keep it
            </button>
            <button type="button" className="button" onClick={() => { setRecording(false); setSuperseding(null); setDraft({ statement: '' }) }}>
              Put it away
            </button>
          </div>
        </div>
      )}
    </FormSection>
  )
}

function DecisionRow({ decision, onSupersede, superseding }: { decision: Decision; onSupersede: () => void; superseding: boolean }) {
  const href = safeHref(decision.link)
  return (
    <li className="decisions__one">
      <p className="decisions__statement">
        {decision.statement}
        {decision.status === 'superseded' && <span className="decisions__status"> (superseded, kept for its reasoning)</span>}
      </p>
      {decision.context && <p className="decisions__words">Why: {decision.context}</p>}
      {decision.tradeoffs && <p className="decisions__words">Trade-offs: {decision.tradeoffs}</p>}
      {href && (
        <a className="decisions__link" href={href} target="_blank" rel="noopener noreferrer">
          The ADR says more
        </a>
      )}
      {decision.date && <p className="decisions__words">Decided {decision.date}.</p>}
      {decision.status === 'accepted' && !superseding && (
        <button type="button" className="link-button decisions__supersede" onClick={onSupersede}>
          Supersede this
        </button>
      )}
      <Suspense fallback={null}>
        <DecisionBinding decision={decision} />
      </Suspense>
    </li>
  )
}
