import { BookOpen, ChevronDown, ChevronRight, Lightbulb, MessageCircleQuestionMark, RotateCcw, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useReactFlow } from '@xyflow/react'
import type { ReactFlowInstance } from '@xyflow/react'
import { revealTarget } from '../canvas/focus.ts'
import type { Comment, Model } from '../model/types.ts'
import { presentationKey, questionKey } from '../rules/engine.ts'
import type { Question } from '../rules/engine.ts'
import { findingKey } from '../rules/types.ts'
import type { Finding } from '../rules/types.ts'
import { blockingLabel, severityLabel } from '../rules/severity.ts'
import { phoneWindow } from '../state/layout.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { TextAreaField, TextField } from './fields.tsx'
import { openFindingProperties } from './reviewFocus.ts'
import './finding-details.css'

/**
 * Shows what a question is about on the canvas, picked out as a press on the canvas picks it. In a phone window the review
 * covers the whole canvas, so a press with a pointer puts the review away first, and the bar's Review panel brings it back.
 * The keys keep it: the card they pressed is in the review, and would go with it, the focus with that.
 */
function showOnCanvas(targetId: string, pressedByPointer: boolean, flow: ReactFlowInstance, model: Model): void {
  const ui = useUi.getState()
  if (pressedByPointer && phoneWindow() && ui.panelOpen) ui.togglePanel()
  revealTarget(targetId, flow, model)
}

/** Opens the way to the properties of what the way is for. Where nothing is picked out on the canvas, the properties would
    open with nothing to show, so the way picks its own out first; the tab is kept, since the way goes on to set it. */
function openProperties(about: Finding, pressedByPointer: boolean, model: Model): void {
  const edge = model.edges.some((one) => one.id === about.targetId)
  useUi.getState().select(edge ? { edges: [about.targetId] } : { nodes: [about.targetId] }, { keepTab: true })
  openFindingProperties(about, !pressedByPointer)
}

export function FindingCard({
  open,
  onToggle,
  question,
  about,
  pack,
  putAside = false,
  nameOf,
  marked = false,
  markedRow,
  answer,
}: {
  /** Whether the list of what it is about is open. */
  open: boolean
  onToggle: () => void
  question: Question
  /** What it says it is about: the one block or connection, or how many. */
  about: string
  pack?: string
  putAside?: boolean
  nameOf: (id: string) => string
  /** Whether a badge on the canvas was pressed for it, so that it is marked until the mark goes. */
  marked?: boolean
  /** What that badge is on, when the question is about several things: its row is the one marked. */
  markedRow?: string
  /** The comment that answers this question, when there is one. */
  answer?: Comment
}) {
  const flow = useReactFlow()
  const model = useDiagram((state) => state.model)
  // Why it was put aside: one reason per question, kept with the diagram and said in the design notes.
  const note = useDiagram((state) => state.model.dismissalNotes?.[questionKey(question)] ?? '')
  // A question asked of several things opens to list them. One put aside starts open, so each can be brought back.
  const several = question.findings.length > 1
  const shown = putAside || open
  const { setDismissed, setDismissalNote, addComment, removeComment } = useDiagram.getState()
  const { toast } = useUi.getState()
  // The answer being written: opened by the Answer button, kept until it is given or given up.
  const [answering, setAnswering] = useState(false)
  const [answerWords, setAnswerWords] = useState('')
  const remembered = useUi((state) => state.author)
  const [answerWho, setAnswerWho] = useState(remembered)
  const answerForm = useRef<HTMLDivElement>(null)
  // Opening the form puts the focus in the answer, where the words go. It is done when the form opens and not on every draw, so
  // the focus stays where the person carries it in the form: to their name, or to the button that saves.
  useEffect(() => {
    if (answering) answerForm.current?.querySelector('textarea')?.focus()
  }, [answering])
  // The why and the suggestion of the question, opened on demand and put away again.
  const [whyOpen, setWhyOpen] = useState(false)
  const keys = question.findings.map(findingKey)
  // What the question is about that is picked on the canvas, if any. The review stays open while it is shown there, so the
  // way to its properties is offered from the card.
  const picked = useUi((state) =>
    question.findings.find((finding) => state.selected.nodes.includes(finding.targetId) || state.selected.edges.includes(finding.targetId)),
  )
  // The way to the properties is offered for what is picked, and, once the why is open, for the one thing the question is
  // about: the reason is read, and the properties are the next thing asked of. A question about several things is not about
  // the first of them, so there the way waits for the pick.
  const propertiesOf = picked ?? (!several && whyOpen ? question.findings[0] : undefined)

  // The words answer the question: they are kept as a comment pinned to it, so the question leaves
  // the open ones, sits under Answered, and its answer goes with the file, the design notes, the map
  // and the block's own panel. An answer belongs to the question, however the card came out.
  const saveAnswer = () => {
    const said = answerWords.trim()
    if (said === '') return
    addComment(questionKey(question), answerWho.trim() === '' ? 'Someone' : answerWho.trim(), said)
    useUi.getState().setAuthor(answerWho.trim())
    setAnswering(false)
    setAnswerWords('')
  }

  // Putting the whole question aside is one step, so one undo brings the whole of it back.
  const putAsideAll = () => {
    setDismissed(keys, true)
    toast('info', several ? `${question.findings.length} questions put aside.` : 'Question put aside.', {
      action: { label: 'Undo', run: () => setDismissed(keys, false) },
    })
  }

  return (
    // What the card is asked is what it is found by, when a badge on the canvas names it.
    <li className={`finding is-${question.severity}${putAside ? ' is-aside' : ''}${marked ? ' is-marked' : ''}`} data-question={presentationKey(question)}>
      <button
        type="button"
        className="finding__main"
        onClick={(event) => (several ? onToggle() : showOnCanvas(question.findings[0]!.targetId, event.detail > 0, flow, model))}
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
        {/* Whether it blocks a check and what kind it is. It is said here, where a screen reader names the button from what it
            holds, because the severity does not stand in for it; and a put-aside invariant still blocks, so its card says so. */}
        <span className="finding__kind">{blockingLabel(question)}</span>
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
                  onClick={() => setAnswering(!answering)}
                >
                  <MessageCircleQuestionMark size={14} aria-hidden="true" />
                  Answer
                </button>
                <button
                  type="button"
                  className="finding__action"
                  aria-label={several ? `Put these ${question.findings.length} questions aside` : 'Put this question aside'}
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
          <TextAreaField label="The answer" value={answerWords} placeholder="The decision, for the design notes" onChange={setAnswerWords} />
          <TextField label="Your name" value={answerWho} placeholder="Who is answering" onChange={setAnswerWho} />
          <button type="button" className="link-button" onClick={saveAnswer}>
            Answer with these words
          </button>
        </div>
      )}
      {whyOpen && (
        <div className="finding__details">
          <span className="finding__why">{question.why}</span>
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
        </div>
      )}
      {several && shown && <QuestionTargets question={question} nameOf={nameOf} putAside={putAside} marked={marked ? markedRow : undefined} />}
      {putAside && (
        <TextField
          label="Why was this put aside?"
          value={note}
          placeholder="The answer that kept it, for the design notes"
          onChange={(said) => setDismissalNote(questionKey(question), said)}
        />
      )}
      {propertiesOf && (
        <button type="button" className="link-button finding__open" onClick={(event) => openProperties(propertiesOf, event.detail > 0, model)}>
          Open the properties of {nameOf(propertiesOf.targetId)}
        </button>
      )}
      {answer && (
        <div className="finding__answer">
          <p className="finding__answer-words">{answer.text}</p>
          <span className="comments__meta">
            <span className="comments__author">{answer.author}</span>
            <span className="comments__when">{answer.at}</span>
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

/**
 * The things a question is about when there are several: each by name, to be chosen on the canvas,
 * and each with its own way to be put aside, or brought back.
 */
export function QuestionTargets({ question, nameOf, putAside, marked }: { question: Question; nameOf: (id: string) => string; putAside: boolean; marked?: string }) {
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
            <button type="button" className="finding__target-name" aria-label={`Show ${name} on the canvas`} onClick={(event) => showOnCanvas(finding.targetId, event.detail > 0, flow, model)}>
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
