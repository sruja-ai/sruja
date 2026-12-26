import { BookOpen, ChevronDown, ChevronRight, Lightbulb, MessageCircleQuestionMark, RotateCcw, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useReactFlow } from '@xyflow/react'
import type { ReactFlowInstance } from '@xyflow/react'
import { revealTarget } from '../canvas/focus.ts'
import type { Comment, Model } from '../model/types.ts'
import type { TargetInputs } from '../packs/core/deployment.ts'
import { presentationKey, questionKey } from '../rules/engine.ts'
import type { Question } from '../rules/engine.ts'
import { findingKey, type Finding } from '../rules/types.ts'
import { blockingLabel, severityLabel } from '../rules/severity.ts'
import { compactReviewWindow } from '../state/layout.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { CommentTime } from './CommentTime.tsx'
import { TextAreaField, TextField } from './fields.tsx'
import { FindingInputsList } from './FindingInputsList.tsx'
import { QuestionRecords } from './QuestionRecords.tsx'
import { openFindingProperties } from './reviewFocus.ts'
import { PolicyControl } from './PolicyControl.tsx'
import { accountWords } from './reviewReturn.ts'
import { CopyAgentContext } from './CopyAgentContext.tsx'
import type { ReturnAccount } from '../state/uiReview.ts'
import './finding-details.css'

/**
 * Shows what a question is about on the canvas, picked out as a press on the canvas picks it. In a phone window the review
 * covers the whole canvas, so a press with a pointer puts the review away first, and the bar's Review panel brings it back.
 * The keys keep it: the card they pressed is in the review, and would go with it, the focus with that.
 */
function showOnCanvas(targetId: string, pressedByPointer: boolean, flow: ReactFlowInstance, model: Model, leaving?: () => void): void {
  const ui = useUi.getState()
  if (pressedByPointer && compactReviewWindow() && ui.panelOpen) {
    ui.togglePanel()
    leaving?.()
  }
  revealTarget(targetId, flow, model, { fromReview: true })
}

/** Opens the way to the properties of what the way is for. Where nothing is picked out on the canvas, the properties would
    open with nothing to show, so the way picks its own out first; the tab is kept, since the way goes on to set it. */
function openProperties(about: Finding, model: Model): void {
  const edge = model.edges.some((one) => one.id === about.targetId)
  useUi.getState().select(edge ? { edges: [about.targetId] } : { nodes: [about.targetId] }, { keepTab: true })
  openFindingProperties(about)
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
  answer,
  leave,
  account,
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
}) {
  const flow = useReactFlow()
  const model = useDiagram((state) => state.model)
  const packs = useDiagram((state) => state.packs)
  const label = blockingLabel(question)
  const quiet = quietAdvisory && question.kind !== 'invariant'
  // Why it was put aside: one reason per question, kept with the diagram and said in the design notes.
  const note = useDiagram((state) => state.model.dismissalNotes?.[questionKey(question)] ?? '')
  // A question asked of several things opens to list them. One put aside starts open, so each can be brought back.
  const several = question.findings.length > 1
  const shown = putAside || open
  const { setDismissed, setDismissalNote, addComment, removeComment } = useDiagram.getState()
  const { toast } = useUi.getState()
  // The words being written are kept in the review's store, by the key the comment would be kept under: in a phone window
  // the review of a card's own press goes away while the words are still unsaid, and they are to come back with it, not
  // to be lost without warning. They are given up when the answer is saved, or drawn back out of the form.
  const draft = useUi((state) => state.reviewDrafts[questionKey(question)])
  const answering = draft?.answering ?? false
  const answerWords = draft?.words ?? ''
  const remembered = useUi((state) => state.author)
  const answerWho = draft?.who ?? remembered
  const answerForm = useRef<HTMLDivElement>(null)
  // Opening the form puts the focus in the answer, where the words go. It is done when the form opens and not on every draw, so
  // the focus stays where the person carries it in the form: to their name, or to the button that saves.
  useEffect(() => {
    if (answering) answerForm.current?.querySelector('textarea')?.focus()
  }, [answering])
  // The why and the suggestion of the question, opened on demand and put away again.
  const [whyOpen, setWhyOpen] = useState(revealReason !== undefined)
  const lastRevealed = useRef<number | undefined>(revealReason)
  useEffect(() => {
    if (revealReason !== undefined && lastRevealed.current !== revealReason) {
      lastRevealed.current = revealReason
      setWhyOpen(true)
    }
  }, [revealReason])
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
  // over the canvas.
  const propertiesOf = picked ?? (!several && whyOpen ? question.findings[0] : undefined)
  const whyOffers = several && whyOpen ? question.findings.filter((finding) => finding !== picked) : []
  // The words go into the kept draft as they are written; drawing the form back out of the row gives them up.
  const writeDraft = (words: string, who: string, open: boolean) =>
    useUi.getState().setReviewDraft(questionKey(question), open || words !== '' || who !== '' ? { words, who, answering: open } : undefined)

  // The words answer the question: they are kept as a comment pinned to it, so the question leaves
  // the open ones, sits under Answered, and its answer goes with the file, the design notes, the map
  // and the block's own panel. An answer belongs to the question, however the card came out.
  const saveAnswer = () => {
    // Read from the fields: they update the draft on blur, and a tap in Firefox does not blur them before the click.
    const said = (answerForm.current?.querySelector('textarea')?.value ?? answerWords).trim()
    const who = (answerForm.current?.querySelector('input')?.value ?? answerWho).trim()
    if (said === '') return
    addComment(questionKey(question), who === '' ? 'Someone' : who, said)
    useUi.getState().setAuthor(who)
    useUi.getState().setReviewDraft(questionKey(question), undefined)
  }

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
          <span className="finding__target">
            {pack ? <span className="finding__block">{about}</span> : about}
            {pack && <span className="finding__pack"> · {pack}</span>}
          </span>
          {several && (shown ? <ChevronDown size={14} className="finding__chevron" aria-hidden="true" /> : <ChevronRight size={14} className="finding__chevron" aria-hidden="true" />)}
        </span>
        {/* Whether it blocks a check and what kind it is (kept in full for screen readers and hover; quieted visually when no invariants exist). */}
        <span className="finding__kind" title={quiet ? label : undefined}>{quiet ? <><span className="visually-hidden">Does not block CI · </span>advisory</> : label}</span>
        <span className="finding__question">{question.question}</span>
        {/* The card says what it is about, and then what pressing it does. Nothing is covered over with a name of its own. */}
        {several ? (
          <span className="visually-hidden">{shown ? 'Hide the blocks it is about.' : 'Show the blocks it is about.'}</span>
        ) : (
          <span className="visually-hidden">Show it on the canvas.</span>
        )}
      </button>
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
            <CopyAgentContext
              gather={async () => {
                const { questionAgentContext } = await import('../io/agentContext.ts')
                return questionAgentContext(model, packs, question)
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
                  aria-label={several ? 'Answer these with a comment' : 'Answer with a comment'}
                  title="Answer"
                  aria-expanded={answering}
                  onClick={() => {
                    // Drawing the form back out of the row gives the words up: nothing is left half-kept without the form.
                    if (answering) useUi.getState().setReviewDraft(questionKey(question), undefined)
                    else writeDraft(answerWords, answerWho, true)
                  }}
                >
                  <MessageCircleQuestionMark size={14} aria-hidden="true" />
                  Answer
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
      {!answer && answering && !putAside && (
        <div className="finding__answer-form" ref={answerForm}>
          <TextAreaField label="The answer" value={answerWords} placeholder="The decision, for the design notes" onChange={(said) => writeDraft(said, answerWho, true)} />
          <TextField label="Your name" value={answerWho} placeholder="Who is answering" onChange={(said) => writeDraft(answerWords, said, true)} />
          <button type="button" className="link-button" onClick={saveAnswer}>
            Save answer
          </button>
        </div>
      )}
      {whyOpen && (
        <div className="finding__details">
          <span className="finding__why">{question.why}</span>
          {inputs && inputs.length > 0 && <FindingInputsList entries={inputs} />}
          {question.suggestion && (
            <span className="finding__suggestion">
              <Lightbulb size={12} aria-hidden="true" />
              {question.suggestion}
            </span>
          )}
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
      {several && shown && <QuestionTargets question={question} nameOf={nameOf} putAside={putAside} marked={marked ? markedRow : undefined} leave={leave} />}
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
          <p className="finding__answer-words">{answer.text}</p>
          <span className="comments__meta">
            <span className="comments__author">{answer.author}</span>
            <CommentTime at={answer.at} />
          </span>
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
export function QuestionTargets({ question, nameOf, putAside, marked, leave }: { question: Question; nameOf: (id: string) => string; putAside: boolean; marked?: string; leave: (finding: Finding) => void }) {
  const flow = useReactFlow()
  const model = useDiagram((state) => state.model)
  const { setDismissed } = useDiagram.getState()
  const { toast } = useUi.getState()

  return (
    <ul className="finding__targets" aria-label="What the question is about">
      {question.findings.map((finding) => {
        const name = nameOf(finding.targetId)
        const key = findingKey(finding)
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
