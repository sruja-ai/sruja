import { safeHref } from '../model/about.ts'
import { assessment } from '../model/concerns.ts'
import type { Model } from '../model/types.ts'
import { reviewBriefingOf } from '../model/reviewBriefing.ts'
import type { BriefingDecision } from '../model/reviewBriefing.ts'
import { mergeFindings, presentationKey } from '../rules/engine.ts'
import { previewJourney } from '../state/diagramNav.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { FormSection } from './fields.tsx'

/*
 * The review briefing (issue #1551): one read-only view of what a reviewer needs beside the drawing,
 * in the order they ask it — what this is, what it must satisfy, what is settled, what is open, and
 * how it behaves. Everything is assembled from records the file already carries; nothing here
 * writes the model or fetches anything.
 */

/** Selects the block or connection a row names, opening its properties, or the drawing's own settings. */
function jumpTo(target: string): void {
  const model = useDiagram.getState().model
  const ui = useUi.getState()
  if (target === 'diagram') {
    ui.select({})
    ui.setTab('properties')
    return
  }
  if (model.nodes.some((one) => one.id === target)) {
    ui.select({ nodes: [target] })
    return
  }
  if (model.edges.some((one) => one.id === target)) ui.select({ edges: [target] })
}

/** What a comment is pinned to, by name where it still exists. */
function aboutOf(model: Model, target: string): string {
  const node = model.nodes.find((one) => one.id === target)
  if (node) return node.name
  const edge = model.edges.find((one) => one.id === target)
  if (edge) {
    const from = model.nodes.find((one) => one.id === edge.from)?.name ?? edge.from
    const to = model.nodes.find((one) => one.id === edge.to)?.name ?? edge.to
    return `${from} → ${to}`
  }
  if (target.includes(':')) return 'a review question'
  return `${target} · belonging to nothing`
}

function TargetButton({ target, name }: { target: string; name: string }) {
  return (
    <button type="button" className="link-button" aria-label={`Open ${name}`} onClick={() => jumpTo(target)}>
      {name}
    </button>
  )
}

function DecisionItem({ entry }: { entry: BriefingDecision }) {
  const { decision, targetName, supersedes } = entry
  const href = safeHref(decision.link)
  const targetWord = decision.target === 'diagram' ? 'This drawing' : targetName
  return (
    <li className="decisions__one">
      <p className="decisions__statement">
        {decision.statement}
        {decision.status === 'superseded' && <span className="decisions__status"> (superseded, kept for its reasoning)</span>}
      </p>
      {targetWord !== null ? (
        <p className="decisions__words">
          About <TargetButton target={decision.target} name={targetWord} />
        </p>
      ) : (
        <p className="decisions__words">{decision.target} · belonging to nothing</p>
      )}
      {decision.context && <p className="decisions__words">Why: {decision.context}</p>}
      {decision.tradeoffs && <p className="decisions__words">Trade-offs: {decision.tradeoffs}</p>}
      {decision.date && <p className="decisions__words">Decided {decision.date}.</p>}
      {href !== null && (
        <a className="decisions__link" href={href} target="_blank" rel="noopener noreferrer">
          The ADR says more
        </a>
      )}
      {supersedes && (
        <ul className="decisions">
          <DecisionItem entry={supersedes} />
        </ul>
      )}
    </li>
  )
}

const SEVERITY_ORDER = ['high', 'warn', 'info'] as const

export function ReviewContext() {
  const model = useDiagram((state) => state.model)
  const packs = useDiagram((state) => state.packs)
  const findings = useDiagram((state) => state.findings)
  const briefing = reviewBriefingOf(model, packs)
  const openQuestions = mergeFindings(findings).toSorted(
    (a, b) => SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity),
  )
  const high = openQuestions.filter((one) => one.severity === 'high').length
  const consider = openQuestions.filter((one) => one.severity === 'warn').length
  const info = openQuestions.filter((one) => one.severity === 'info').length
  const noOpen = openQuestions.length === 0 && briefing.unresolvedConcerns.length === 0 && briefing.comments.length === 0
  return (
    <div className="review-context">
      <FormSection title="What this is">
        {briefing.purpose !== undefined ? <p className="decisions__statement">{briefing.purpose}</p> : <p className="decisions__empty">No purpose recorded yet.</p>}
        {briefing.journeys.length > 0 && (
          <ul className="decisions">
            {briefing.journeys.map((journey) =>
              journey.flowName !== null ? (
                <li key={journey.flowId} className="decisions__one">
                  <button type="button" className="link-button" aria-label={`Play ${journey.label}`}
                    onClick={() => previewJourney(useDiagrams.getState().id, journey.flowId)}>
                    {journey.label}
                  </button>
                </li>
              ) : (
                <li key={journey.flowId} className="decisions__one">
                  <p className="decisions__words">{journey.label} · not in this drawing</p>
                </li>
              ),
            )}
          </ul>
        )}
        <p className="decisions__words">{briefing.freshness.length > 0 ? briefing.freshness.join(' · ') : 'Never reviewed.'}</p>
      </FormSection>

      <FormSection title="What it must satisfy">
        {briefing.requirements.length === 0 ? (
          <p className="decisions__empty">No requirements recorded yet.</p>
        ) : (
          <ul className="decisions">
            {briefing.requirements.map((excerpt) => {
              const href = safeHref(excerpt.sourceUrl)
              return (
                <li key={excerpt.id} className="decisions__one">
                  <p className="decisions__statement">{excerpt.text}</p>
                  {excerpt.sourceUrl === undefined && excerpt.sourceLabel === undefined ? (
                    <p className="decisions__words">
                      {excerpt.copiedAt !== undefined ? `Source not recorded · copied ${excerpt.copiedAt}` : 'Source not recorded.'}
                    </p>
                  ) : (
                    <p className="decisions__words">
                      From{' '}
                      {href !== null ? (
                        <a className="decisions__link" href={href} target="_blank" rel="noopener noreferrer">
                          {excerpt.sourceLabel ?? 'the source document'}
                          <span className="visually-hidden">(opens in a new tab)</span>
                        </a>
                      ) : (
                        excerpt.sourceLabel ?? 'the source document'
                      )}
                      {' · '}
                      {excerpt.copiedAt !== undefined ? `copied ${excerpt.copiedAt}` : 'revision not recorded'}
                    </p>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </FormSection>

      <FormSection title="What is settled">
        <h4 className="decisions__words">Decisions</h4>
        {briefing.decisions.length === 0 ? (
          <p className="decisions__empty">Nothing decided here yet.</p>
        ) : (
          <ul className="decisions">
            {briefing.decisions.map((entry) => (
              <DecisionItem key={entry.decision.id} entry={entry} />
            ))}
          </ul>
        )}
        <h4 className="decisions__words">Put aside with a reason</h4>
        {briefing.putAside.length === 0 ? (
          <p className="decisions__empty">Nothing put aside with a reason.</p>
        ) : (
          <ul className="decisions">
            {briefing.putAside.map((entry) => (
              <li key={entry.key} className="decisions__one">
                {entry.targetName !== null ? (
                  <p className="decisions__words">
                    About <TargetButton target={entry.target} name={entry.targetName} />
                  </p>
                ) : (
                  <p className="decisions__words">{entry.target} · belonging to nothing</p>
                )}
                <p className="decisions__statement">{entry.note ?? 'No reason recorded.'}</p>
              </li>
            ))}
          </ul>
        )}
      </FormSection>

      <FormSection title="What is open">
        {noOpen && <p className="decisions__empty">Nothing open.</p>}
        {openQuestions.length > 0 && (
          <>
            <p className="decisions__words">
              {openQuestions.length} {openQuestions.length === 1 ? 'question stands' : 'questions stand'} ({high} high / {consider} consider / {info} info)
            </p>
            <ul className="decisions">
              {openQuestions.slice(0, 3).map((question) => (
                <li key={presentationKey(question)} className="decisions__one">
                  <button type="button" className="link-button" onClick={() => useUi.getState().setTab('review')}>
                    {question.question}
                  </button>
                </li>
              ))}
            </ul>
            <button type="button" className="button" onClick={() => useUi.getState().setTab('review')}>
              Open the review
            </button>
          </>
        )}
        {briefing.unresolvedConcerns.length > 0 && (
          <>
            <h4 className="decisions__words">Unresolved concerns</h4>
            <ul className="decisions">
              {briefing.unresolvedConcerns.map((concern, index) => (
                <li key={index} className="decisions__one">
                  <p className="decisions__statement">{concern.impact}</p>
                  <p className="decisions__words">{concern.category} · {concern.status} · {assessment(concern)}</p>
                  {concern.owner && <p className="decisions__words">Owner: {concern.owner}</p>}
                </li>
              ))}
            </ul>
          </>
        )}
        {briefing.comments.length > 0 && (
          <>
            <h4 className="decisions__words">Discussion</h4>
            <ul className="decisions">
              {briefing.comments.map((comment) => (
                <li key={comment.id} className="decisions__one">
                  <p className="decisions__statement">{comment.text}</p>
                  <p className="decisions__words">{comment.author} · {comment.at} · {aboutOf(model, comment.target)}</p>
                </li>
              ))}
            </ul>
          </>
        )}
      </FormSection>

      <FormSection title="How it behaves">
        {briefing.flows.length === 0 ? (
          <p className="decisions__empty">No scenarios recorded.</p>
        ) : (
          <ul className="decisions">
            {briefing.flows.map((flow) => (
              <li key={flow.id} className="decisions__one">
                <button type="button" className="link-button" aria-label={`Play ${flow.name}`}
                  onClick={() => previewJourney(useDiagrams.getState().id, flow.id)}>
                  {flow.name}
                </button>
              </li>
            ))}
          </ul>
        )}
      </FormSection>
    </div>
  )
}
