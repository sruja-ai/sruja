import { currentAgentContext } from './currentAgentContext.ts'
import { openProperties, showOnCanvas } from './findingActions.ts'
import { BookOpen, ChevronDown, ChevronRight, Lightbulb, MessageCircleQuestionMark, RotateCcw, X } from 'lucide-react'
import { Suspense, useEffect, useRef, useState } from 'react'
import { useReactFlow } from '@xyflow/react'
import type { Comment } from '../model/types.ts'
import type { TargetInputs } from '../packs/core/deployment.ts'
import { presentationKey, questionKey } from '../rules/engine.ts'
import type { Question } from '../rules/engine.ts'
import { findingKey, type Finding } from '../rules/types.ts'
import { blockingLabel, severityLabel } from '../rules/severity.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { AnswerForm } from './AnswerForm.tsx'
import { answeredButBlocking } from './answerEffect.ts'
import { CommentTime } from './CommentTime.tsx'
import { TextField } from './fields.tsx'
import { FindingInputsList } from './FindingInputsList.tsx'
import { QuestionRecords } from './QuestionRecords.tsx'
import { ReviewTerms } from './ReviewTerms.tsx'
import { PolicyControl } from './PolicyControl.tsx'
import { accountWords } from './reviewReturn.ts'
import { CopyAgentContext } from './CopyAgentContext.tsx'
import { lazyPart } from './lazyPart.ts'
import type { LinkToFinding } from './useFindingLinks.ts'
import type { ReturnAccount } from '../state/uiReview.ts'
import './finding-details.css'

// Fetched with the links it copies: a card draws it only where the version asks the finding, so the review of a diagram
// that came from no link, or of one whose version says nothing, never loads it.
const CopyFindingLink = lazyPart(() => import('./CopyFindingLink.tsx').then(({ CopyFindingLink }) => ({ default: CopyFindingLink })))

/** The way to copy a link to one finding of the published version. Nothing stands in its place until it is there, nor where it could not be fetched: a row of actions has no room for the notice. */
function FindingLink({ link, label, compact = false }: { link: string; label: string; compact?: boolean }) {
  return (
    <Suspense fallback={null}>
      <CopyFindingLink link={link} label={label} compact={compact} renderUnavailable={() => null} />
    </Suspense>
  )
}

export function FindingCard({
  open,
  onToggle,
  question,
  about,
  pack,
  putAside = false,
  quietAdvisory = false,
  nameOf,
  inputs,
  marked = false,
  markedRow,
  revealReason,
  reason,
  answer,
  leave,
  account,
  linkTo,
}: {
  /** Whether the list of what it is about is open. */
  open: boolean
  onToggle: () => void
  question: Question
  /** What it says it is about: the one block or connection, or how many. */
  about: string
  pack?: string
  putAside?: boolean
  /** When the review has no invariants (`broken + toConfirm === 0`), hide the repeated CI prefix visually. */
  quietAdvisory?: boolean
  nameOf: (id: string) => string
  /** Triggering inputs and provenance notes shown when "Why this question" is open. */
  inputs?: readonly TargetInputs[]
  /** Whether a badge on the canvas was pressed for it, so that it is marked until the mark goes. */
  marked?: boolean
  /** What that badge is on, when the question is about several things: its row is the one marked. */
  markedRow?: string
  /** Monotonic token set when jumping from the CI blocker count so the reason and properties link open once. */
  revealReason?: number
  reason?: { open: boolean; setOpen: (open: boolean) => void }
  /** The comment that answers this question, when there is one. */
  answer?: Comment
  /**
   * Leaves the word of this card behind for `finding`, the one the way was followed for, so that coming back to the
   * review lands on what became of its question and says so. For showing what it is about on the canvas, which puts the
   * review away where it covers the canvas, and for the way to the properties, which goes over to another tab.
   */
  leave: (finding: Finding) => void
  /** What is said at the head of the card of what became of the question the review left from, where the review lands on this card. */
  account?: ReturnAccount
  /** The link to one finding of the published version the diagram came from: given for a finding the version asks, null for one it does not. Left out where the diagram came from no team link. */
  linkTo?: LinkToFinding
}) {
  const flow = useReactFlow()
  const model = useDiagram((state) => state.model)
  const packs = useDiagram((state) => state.packs)
  const label = blockingLabel(question)
  const quiet = quietAdvisory && question.kind !== 'invariant'
  const impact = question.kind === 'invariant'
    ? question.outcome === 'unverified' ? 'Needs confirmation · blocks checks' : 'Rule broken · blocks checks'
    : quiet ? 'Suggestion' : 'Suggestion · does not block checks'
  // Why it was put aside: one reason per question, kept with the diagram and said in the design notes.
  const note = useDiagram((state) => state.model.dismissalNotes?.[questionKey(question)] ?? '')
  // A question asked of several things opens to list them. One put aside starts open, so each can be brought back.
  const several = question.findings.length > 1
  const shown = putAside || open
  // The link to this finding of the published version: a card about several things offers it on each row instead, for a link names one.
  const link = several ? null : linkTo?.(question.findings[0]!) ?? null
  const stillBlocks = answeredButBlocking(question)
  const { setDismissed, setDismissalNote, removeComment } = useDiagram.getState()
  const { toast } = useUi.getState()
  // The answer being written is kept in the review's store, so it survives the review closing on a phone and the form closing.
  const draft = useUi((state) => state.reviewDrafts[questionKey(question)])
  const answering = draft?.answering ?? false
  const hasDraft = !answering && (draft?.words ?? '').trim() !== ''
  // The why and the suggestion of the question, opened on demand and put away again.
  const [localOpen, setLocalOpen] = useState(revealReason !== undefined)
  const whyOpen = reason?.open ?? localOpen
  const setWhyOpen = reason?.setOpen ?? setLocalOpen
  const lastRevealed = useRef<number | undefined>(undefined)
  useEffect(() => {
    if (revealReason !== undefined && lastRevealed.current !== revealReason) {
      lastRevealed.current = revealReason
      setWhyOpen(true)
    }
  }, [revealReason, setWhyOpen])
  const keys = question.findings.map(findingKey)
  // What the question is about that is picked on the canvas, if any. The review stays open while it is shown there, so the
  // way to its properties is offered from the card.
  const picked = useUi((state) =>
    question.findings.find((finding) => state.selected.nodes.includes(finding.targetId) || state.selected.edges.includes(finding.targetId)),
  )
  // The way to the properties is offered for what is picked, and, once the why is open, for the one thing the question is
  // about: the reason is read, and the properties are the next thing asked of. A question about several things is not
  // about the first of them, so there the ways wait in its why, one for each of them by name — the picked one among them
  // keeps its own way on the card, and the why offers the rest, so any of them is reached from here and not by a detour
  // over the canvas. An answer does not change the design, so the way to change it is also offered beside one.
  const propertiesOf = picked ?? (!several && (whyOpen || (answering && !putAside) || answer) ? question.findings[0] : undefined)
  const whyOffers = several && whyOpen ? question.findings.filter((finding) => finding !== picked) : []
  // Putting the whole question aside is one step, so one undo brings the whole of it back.
  const putAsideAll = () => {
    setDismissed(keys, true)
    toast('info', several ? `Question put aside in ${question.findings.length} places.` : 'Question put aside.', {
      action: { label: 'Undo', run: () => setDismissed(keys, false) },
    })
  }

  return (
    // What the card is asked is what it is found by, when a badge on the canvas names it.
    <li className={`finding is-${question.severity}${putAside ? ' is-aside' : ''}${marked ? ' is-marked' : ''}`} data-question={presentationKey(question)}>
      {account && <AccountStatus account={account} />}
      <button
        type="button"
        className="finding__main"
        onClick={(event) => (several ? onToggle() : showOnCanvas(question.findings[0]!.targetId, event.detail > 0, flow, model, () => leave(question.findings[0]!)))}
        title={several ? 'Show the blocks it is about' : 'Select it on the canvas'}
        aria-expanded={several ? shown : undefined}
      >
        <span className="finding__top">
          <span className="finding__severity">{severityLabel(question.severity)}</span>
          {/* What it is about, and the chevron of a card that opens, are one part: beside the severity where they fit on
              its line, and under it where they do not, never squeezed into the corner beside it. */}
          <span className="finding__subject">
            <span className="finding__target">
              {pack ? <span className="finding__block">{about}</span> : about}
              {pack && <span className="finding__pack"> · {pack}</span>}
            </span>
            {several && (shown ? <ChevronDown size={14} className="finding__chevron" aria-hidden="true" /> : <ChevronRight size={14} className="finding__chevron" aria-hidden="true" />)}
          </span>
        </span>
        <span className="finding__kind" title={label}>{impact}</span>
        <span className="finding__question">{question.question}</span>
        {/* The card says what it is about, and then what pressing it does. Nothing is covered over with a name of its own. */}
        {several ? (
          <span className="visually-hidden">{shown ? 'Hide the blocks it is about.' : 'Show the blocks it is about.'}</span>
        ) : (
          <span className="visually-hidden">Show it on the canvas.</span>
        )}
      </button>
      {question.findings[0]?.ruleId === 'core-retry-amplification' && !putAside && (
        <button type="button" className="link-button finding__open"
          onClick={() => useUi.getState().setExporting(true, { target: question.findings[0]!.targetId })}>
          Animate this finding
        </button>
      )}
      {/* The way into the why and the suggestion stands under the question, so a list of questions reads as a list of questions,
          and the actions stand beside it in the same row. They are there at rest, since a finger has no hover to show them with,
          and in the row they never stand over the head, which keeps its whole width. */}
      <div className="finding__row">
        <button type="button" className="link-button finding__why-toggle" aria-expanded={whyOpen} onClick={() => setWhyOpen(!whyOpen)}>
          {whyOpen ? <ChevronDown size={14} className="finding__chevron" aria-hidden="true" /> : <ChevronRight size={14} className="finding__chevron" aria-hidden="true" />}
          {/* The words on the page stay as they are, so the row does not move; which way the button goes is said for a screen
              reader, as the card's own button says it. */}
          <span className="visually-hidden">{whyOpen ? 'Hide' : 'Show'}</span>
          Why this question
        </button>
        {!answer && (
          <div className="finding__actions">
            {link !== null && <FindingLink link={link} label="Copy link to this finding" />}
            <CopyAgentContext
              words="Copy context"
              gather={async () => {
                const current = await currentAgentContext(model)
                return current ? current.context.questionAgentContext(model, packs, question, current.above) : null
              }}
            />
            {putAside ? (
              <button
                type="button"
                className="finding__action"
                aria-label={several ? `Bring these ${question.findings.length} questions back` : 'Bring this question back'}
                title="Bring back"
                onClick={() => setDismissed(keys, false)}
              >
                <RotateCcw size={14} aria-hidden="true" />
                Bring back
              </button>
            ) : (
              <>
                <button
                  type="button"
                  className="finding__action finding__action--answer"
                  aria-label={hasDraft ? 'Continue your answer' : several ? 'Answer these with a comment' : 'Answer with a comment'}
                  title={hasDraft ? 'Continue answer' : 'Answer'}
                  aria-expanded={answering}
                  onClick={() => {
                    // Closing the form keeps the words. Only Cancel gives them up.
                    const kept = useUi.getState().reviewDrafts[questionKey(question)]
                    const { author, setReviewDraft } = useUi.getState()
                    setReviewDraft(questionKey(question), { words: kept?.words ?? '', who: kept?.who ?? author, answering: !answering })
                  }}
                >
                  <MessageCircleQuestionMark size={14} aria-hidden="true" />
                  {hasDraft ? 'Continue answer' : 'Answer'}
                </button>
                <button
                  type="button"
                  className="finding__action"
                  aria-label={several ? `Put this question aside in ${question.findings.length} places` : 'Put this question aside'}
                  title={several ? 'Put aside, for every block' : 'Put aside'}
                  onClick={putAsideAll}
                >
                  <X size={14} aria-hidden="true" />
                  Put aside
                </button>
              </>
            )}
          </div>
        )}
      </div>
      {/* The answer is written where Answer stands: the form opens under the row, and the why and what else the card
          holds follow it. */}
      {!answer && answering && !putAside && <AnswerForm question={question} />}
      {whyOpen && (
        <div className="finding__details">
          <span className="finding__kind-detail">{label}</span>
          <span className="finding__why">{question.why}</span>
          {inputs && inputs.length > 0 && <FindingInputsList entries={inputs} />}
          {question.suggestion && (
            <span className="finding__suggestion">
              <Lightbulb size={12} aria-hidden="true" />
              {question.suggestion}
            </span>
          )}
          <ReviewTerms question={question} />
          {question.ref && (
            <span className="finding__ref">
              <BookOpen size={12} aria-hidden="true" />
              {question.ref}
            </span>
          )}
          {question.control && <PolicyControl control={question.control} />}
          {/* A question about several things is not about the first of them: with the why open, each of them is offered by
              name, the one already picked out excepted, since its way stands on the card above and is not said twice. */}
          {whyOffers.map((finding) => (
            <div className="finding__opens" key={finding.targetId}>
              <button type="button" className="link-button finding__open" onClick={() => { leave(finding); openProperties(finding, model) }}>
                Open the properties of {nameOf(finding.targetId)}
              </button>
            </div>
          ))}
        </div>
      )}
      <QuestionRecords question={question} />
      {several && shown && <QuestionTargets question={question} nameOf={nameOf} putAside={putAside} marked={marked ? markedRow : undefined} leave={leave} linkTo={linkTo} />}
      {putAside && (
        <TextField
          label="Why was this put aside?"
          value={note}
          placeholder="The answer that kept it, for the design notes"
          onChange={(said) => setDismissalNote(questionKey(question), said)}
        />
      )}
      {propertiesOf && (
        <button
          type="button"
          className="link-button finding__open"
          onClick={() => {
            // The way goes over to the properties, where the review's scroll and focus are not: the card it left from is said.
            leave(propertiesOf)
            openProperties(propertiesOf, model)
          }}
        >
          Open the properties of {nameOf(propertiesOf.targetId)}
        </button>
      )}
      {answer && (
        <div className="finding__answer">
          {stillBlocks !== null && <p className="finding__answer-blocks">{stillBlocks}</p>}
          <p className="finding__answer-words">{answer.text}</p>
          <span className="comments__meta">
            <span className="comments__author">{answer.author}</span>
            <CommentTime at={answer.at} />
          </span>
          <div className="finding__answer-actions">
            <button type="button" className="link-button" onClick={() => removeComment(answer.id)}>
              Take the answer away
            </button>
            {!several && question.findings[0] !== undefined && (
              <button
                type="button"
                className="link-button"
                onClick={() => useDiagram.getState().addDecision(question.findings[0]!.targetId, { statement: answer.text, context: question.question })}
              >
                Keep this answer as a decision
              </button>
            )}
          </div>
        </div>
      )}
    </li>
  )
}

/** What became of the question the review left from, at the head of the card it is said in, or at the top of the review where no card is landed on. A status, so that it is heard as it appears. */
export function AccountStatus({ account }: { account: ReturnAccount }) {
  return <p className="review__account" role="status">{accountWords(account)}</p>
}

/**
 * The things a question is about when there are several: each by name, to be chosen on the canvas,
 * and each with its own way to be put aside, or brought back.
 */
export function QuestionTargets({ question, nameOf, putAside, marked, leave, linkTo }: { question: Question; nameOf: (id: string) => string; putAside: boolean; marked?: string; leave: (finding: Finding) => void; linkTo?: LinkToFinding }) {
  const flow = useReactFlow()
  const model = useDiagram((state) => state.model)
  const { setDismissed } = useDiagram.getState()
  const { toast } = useUi.getState()

  return (
    <ul className="finding__targets" aria-label="What the question is about">
      {question.findings.map((finding) => {
        const name = nameOf(finding.targetId)
        const key = findingKey(finding)
        const link = linkTo?.(finding) ?? null
        return (
          <li key={finding.targetId} className={marked === finding.targetId ? 'finding__target-row is-marked' : 'finding__target-row'}>
            <button
              type="button"
              className="finding__target-name"
              aria-label={`Show ${name} on the canvas`}
              onClick={(event) => showOnCanvas(finding.targetId, event.detail > 0, flow, model, () => leave(finding))}
            >
              {name}
            </button>
            {link !== null && <FindingLink link={link} label={`Copy link to the question about ${name}`} compact />}
            {putAside ? (
              <button
                type="button"
                className="finding__row-action"
                aria-label={`Bring the question about ${name} back`}
                title="Bring back"
                onClick={() => setDismissed(key, false)}
              >
                <RotateCcw size={14} />
              </button>
            ) : (
              <button
                type="button"
                className="finding__row-action"
                aria-label={`Put the question about ${name} aside`}
                title="Put aside"
                onClick={() => {
                  setDismissed(key, true)
                  toast('info', 'Question put aside.', { action: { label: 'Undo', run: () => setDismissed(key, false) } })
                }}
              >
                <X size={14} />
              </button>
            )}
          </li>
        )
      })}
    </ul>
  )
}
