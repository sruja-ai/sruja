import { questionWords, reviewCounts, blockerWords } from '../io/reviewCounts.ts'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { useReactFlow } from '@xyflow/react'
import { revealTarget } from '../canvas/focus.ts'
import { presentationKey } from '../rules/engine.ts'
import type { Question } from '../rules/engine.ts'
import type { Finding } from '../rules/types.ts'
import { severityLabel } from '../rules/severity.ts'
import { reviewQuestionKey } from '../io/systemReview.ts'
import type { DiagramReview, SystemReview } from '../io/systemReview.ts'
import type { ReviewFocus } from '../state/ui.ts'
import { useDiagram } from '../state/store.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { useUi } from '../state/ui.ts'
import { followTo } from './followTo.ts'
import { toggled } from './reviewWords.ts'
import { EmptyReview } from './EmptyReview.tsx'

/**
 * The questions of the whole system, grouped diagram by diagram in the order the tree hangs: the
 * diagram's name, the way to it from the top in muted text, and what it asks on its own. A diagram
 * asking nothing is not listed. What is put aside, answered or edited about a question stays with
 * the diagram it is asked in: from here, a question is followed there.
 */
export function WholeSystem({ system, focus }: { system: SystemReview; focus: ReviewFocus | null }) {
  return (
    <>
      <p className="review__summary">
        {questionWords(system.counts)} in system
        {system.counts.proven + system.counts.unverified > 0 && <span>CI blockers · {blockerWords(system.counts)}</span>}
      </p>
      {system.diagrams.length === 0 && <EmptyReview text="No open questions in this system." />}
      {system.diagrams.map((group) => (
        <section key={group.diagramId} className="review__group" aria-label={group.name}>
          <div className="review__pack">
            <h3 className="review__pack-name">{group.name}</h3>
            <span className="review__pack-count">
              {questionWords(reviewCounts(group.questions))}
            </span>
          </div>
          {group.path.length > 0 && <p className="review__path">{group.path.join(' › ')}</p>}
          <ul className="review__list">
            {group.questions.map((question) => (
              <SystemQuestionRow
                key={reviewQuestionKey(group.diagramId, question)}
                group={group}
                question={question}
                marked={focus?.keys.includes(presentationKey(question)) === true}
              />
            ))}
          </ul>
        </section>
      ))}
    </>
  )
}

/**
 * One question of another diagram, or of this one, in the whole-system review. Following it opens
 * the diagram it is asked in and looks at the block it is about, the way a card does within one
 * diagram. Nothing is put aside, answered or edited from here: that stays with the diagram.
 */
function SystemQuestionRow({ group, question, marked = false }: { group: DiagramReview; question: Question; marked?: boolean }) {
  const flow = useReactFlow()
  // A question of several things opens to name each one, the way a card does here; the choice of
  // what is open is kept, by the diagram the question is asked in, for when the review is come back to.
  const rowKey = reviewQuestionKey(group.diagramId, question)
  const reviewOpen = useUi((state) => state.reviewOpen)
  const several = question.findings.length > 1
  const shown = reviewOpen.includes(rowKey)

  const follow = (finding: Finding) => {
    // The diagram on screen needs only the view moved; nothing is written to the browser's history.
    if (useDiagrams.getState().id === group.diagramId) {
      revealTarget(finding.targetId, flow, useDiagram.getState().model, { fromReview: true })
      return
    }
    void followTo(group.diagramId, finding.targetId, flow)
  }

  return (
    <li className={`finding is-${question.severity}${marked ? ' is-marked' : ''}`} data-question={rowKey}>
      <button
        type="button"
        className="finding__main"
        {...(several ? {} : { 'aria-label': `Open this question in ${group.name}` })}
        onClick={() => (several ? useUi.getState().setReviewOpen(toggled(reviewOpen, rowKey)) : follow(question.findings[0]!))}
        title={several ? 'Show the blocks it is about' : `Show it in ${group.name}`}
        aria-expanded={several ? shown : undefined}
      >
        <span className="finding__top">
          <span className="finding__severity">{severityLabel(question.severity)}</span>
          {several && (shown ? <ChevronDown size={14} className="finding__chevron" aria-hidden="true" /> : <ChevronRight size={14} className="finding__chevron" aria-hidden="true" />)}
        </span>
        <span className="finding__question">{question.question}</span>
        <span className="visually-hidden">{several ? (shown ? 'Hide the blocks it is about.' : 'Show the blocks it is about.') : `in ${group.name}`}</span>
      </button>
      {several && shown && (
        <ul className="finding__targets" aria-label="What the question is about">
          {question.findings.map((finding) => (
            <li key={finding.targetId} className="finding__target-row">
              <button
                type="button"
                className="finding__target-name"
                aria-label={`Show ${group.nameOf(finding.targetId)} in ${group.name}`}
                onClick={() => follow(finding)}
              >
                {group.nameOf(finding.targetId)}
              </button>
            </li>
          ))}
        </ul>
      )}
    </li>
  )
}
