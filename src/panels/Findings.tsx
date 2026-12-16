import { BookOpen, ChevronDown, ChevronRight, Info, Lightbulb, MessageCircleQuestionMark, RotateCcw, TriangleAlert, X } from 'lucide-react'
import { useReactFlow } from '@xyflow/react'
import type { ReactFlowInstance } from '@xyflow/react'
import { useEffect, useMemo, useState } from 'react'
import { revealTarget } from '../canvas/focus.ts'
import type { Model } from '../model/types.ts'
import { overlappingIds, separateOverlaps } from '../model/overlaps.ts'
import { questionKey, groupFindings, mergeFindings, runRules } from '../rules/engine.ts'
import type { Question } from '../rules/engine.ts'
import { findingKey } from '../rules/types.ts'
import type { Comment } from '../model/types.ts'
import type { Finding, Severity } from '../rules/types.ts'
import { severityLabel } from '../rules/severity.ts'
import { loadSaved } from '../io/storage.ts'
import type { StoredDiagram } from '../io/storage.ts'
import type { PackManifest } from '../packs/types.ts'
import { packRegistry } from '../packs/registry.ts'
import { downloadReviewStats, reviewStatsOf } from '../state/reviewStats.ts'
import { useDiagram } from '../state/store.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { downloadDesignNotes } from '../io/designNotes.ts'
import { moveApart, useOverlaps } from '../state/overlaps.ts'
import { useUi } from '../state/ui.ts'
import { LIMITS } from './reviewLimits.ts'
import { Segmented, TextAreaField, TextField } from './fields.tsx'
import { useSystemReview } from '../state/systemReview.ts'
import { reviewQuestionKey } from '../io/systemReview.ts'
import type { DiagramReview, SystemReview } from '../io/systemReview.ts'
import type { ReviewFocus, ReviewScope } from '../state/ui.ts'

/** How long the cards a badge on the canvas stands for stay marked. */
const MARK_HOLDS = 5000

/**
 * The review: the questions the rules raise about the diagram, grouped by the pack that raised
 * them and most serious first within each group. A rule that asks the same thing of several blocks
 * gives one card, which opens to list them: the question is read once, and each block is still
 * found and put aside on its own.
 */
export function Findings() {
  const model = useDiagram((state) => state.model)
  const reviewOpen = useUi((state) => state.reviewOpen)
  const packs = useDiagram((state) => state.packs)
  const open = useDiagram((state) => state.findings)
  const overlaps = useOverlaps()
  const [showAside, setShowAside] = useState(false)
  // What a badge on the canvas was pressed for, while its cards are marked.
  const focus = useUi((state) => state.reviewFocus)
  // What the review looks at: the diagram on screen, or every diagram of the system it belongs to.
  // The walk behind both is one and the same, cached; only what is drawn differs by the scope.
  const scope = useUi((state) => state.reviewScope)
  const system = useSystemReview(true)

  // The store keeps the open questions. The ones put aside are worked out here, only to offer them back, and the ones
  // answered with a comment (spec 15) are gathered to show what was answered. Each finding is known by the card the
  // review groups it into, which is the key an answer is kept under.
  // The store keeps the open questions. The ones put aside are worked out here, only to offer them back, and the ones
  // answered with a comment (spec 15) are gathered to show what was answered. Each finding is known by the card the
  // review groups it into, which is the key an answer is kept under.
  const { putAside, answered } = useMemo(() => {
    const dismissed = new Set(model.dismissed)
    const answeredKeys = new Set((model.comments ?? []).map((comment) => comment.target))
    const included = runRules(model, packs, { includeDismissed: true })
    const cardOf = new Map<string, string>()
    for (const question of mergeFindings(included)) {
      const key = questionKey(question)
      for (const finding of question.findings) cardOf.set(findingKey(finding), key)
    }
    return {
      putAside: included.filter((finding) => dismissed.has(findingKey(finding))),
      answered: included.filter((finding) => !dismissed.has(findingKey(finding)) && answeredKeys.has(cardOf.get(findingKey(finding)) ?? '')),
    }
  }, [model, packs])
  // The answer of a question, when there is one.
  const answerOf = (question: Question): Comment | undefined => (model.comments ?? []).find((comment) => comment.target === questionKey(question))
  const groups = useMemo(() => groupFindings(open, packs), [open, packs])
  // Blocks on top of each other are not a question about the design, but they hide it. Those that stay put cannot be moved.
  const overlapped = useMemo(() => [...overlappingIds(overlaps)], [overlaps])
  const fixable = useMemo(() => separateOverlaps(model) !== model, [model])

  const nameOf = (id: string) => model.nodes.find((node) => node.id === id)?.name ?? id
  const packOf = (finding: Finding) => packs.find((pack) => pack.id === finding.packId)?.name ?? finding.packId
  const describe = (finding: Finding) => {
    const edge = model.edges.find((candidate) => candidate.id === finding.targetId)
    return edge ? `${nameOf(edge.from)} → ${nameOf(edge.to)}` : nameOf(finding.targetId)
  }
  // What a card says it is about: the one block or connection, or how many there are.
  const aboutOf = (question: Question) => (question.findings.length === 1 ? describe(question.findings[0]!) : severalOf(question.findings, model))
  // A card is known among the others by what it asks, and not by the first block it asks about: that one can be put aside
  // while the card is open.
  const keyOf = questionKey
  // With one pack active its name is already on the group; with more, each question says which one raised it.
  const severalPacks = packs.length > 1

  const counts = countBySeverity(open)

  // The first of the cards a badge stands for is brought into view, and by the keys the focus follows to it. The focus is
  // taken once, and not each time the review is drawn: it may be put away and brought back while the mark lasts, and the
  // focus is not to be pulled back then. The mark goes after a few seconds.
  useEffect(() => {
    if (!focus) return
    // One that lasted its time while the review was put away is not marked again when the review comes back.
    if (Date.now() - focus.at >= MARK_HOLDS) return useUi.getState().setReviewFocus(null)
    // A badge stands on the diagram on screen. In the whole system its cards are that diagram's rows,
    // known by the diagram they are asked in; in this diagram's own review, the cards themselves.
    const mark = (key: string) => (useUi.getState().reviewScope === 'system' ? `${useDiagrams.getState().id}::${key}` : key)
    const first = document.querySelector<HTMLElement>(`[data-question="${CSS.escape(mark(focus.keys[0] ?? ''))}"]`)
    // A card about several things is brought into view whole where it fits in the review. Where it is taller than the
    // review, it is the row of what the badge is on that is brought into view.
    first?.scrollIntoView({ block: 'nearest' })
    first?.querySelector<HTMLElement>('.finding__target-row.is-marked')?.scrollIntoView({ block: 'nearest' })
    if (focus.byKeys) {
      first?.querySelector<HTMLElement>('.finding__main')?.focus()
      useUi.getState().setReviewFocus({ ...focus, byKeys: false })
    }
    const goes = setTimeout(() => useUi.getState().setReviewFocus(null), MARK_HOLDS)
    return () => clearTimeout(goes)
  }, [focus])

  return (
    <div className="review">
      <header className="review__header">
        <h2 className="panel-title">Questions to consider</h2>
        {/* The review looks at the diagram on screen, or at every diagram of the system it belongs to. The choice
            is kept while a question of the system is followed from one diagram to another. */}
        <Segmented
          options={[
            { value: 'diagram', label: 'This diagram' },
            { value: 'system', label: 'Whole system' },
          ]}
          value={scope}
          onChange={(value) => useUi.getState().setReviewScope(value as ReviewScope)}
        />
        {scope === 'diagram' && open.length > 0 && (
          <p className="review__summary">
            <SeverityCount severity="high" count={counts.high} />
            <SeverityCount severity="warn" count={counts.warn} />
            <SeverityCount severity="info" count={counts.info} />
          </p>
        )}
        {/* The packs that ask, and the one place their switches live: the diagram's own page, at the packs. */}
        <p className="review__packs">
          {open.length > 0 && <>Questions from {packs.map((pack) => pack.name).join(', ')} · </>}
          <button
            type="button"
            className="link-button"
            onClick={() => {
              const ui = useUi.getState()
              ui.select({ nodes: [], edges: [] })
              ui.setTab('properties')
            }}
          >
            change packs
          </button>
        </p>
        {/* What someone takes to the design meeting: the questions, what was set aside and why, and what the
            review leaves to the room. It is offered here, where the questions it carries are. */}
        {scope === 'diagram' && (
          <button
            type="button"
            className="link-button"
            title="The questions, and what was put aside and why, as a Markdown file"
            onClick={() => downloadDesignNotes(useDiagram.getState().model, useDiagram.getState().packs, useDiagrams.getState().name)}
          >
            Design notes
          </button>
        )}
      </header>

      {scope === 'diagram' && overlapped.length > 0 && <OverlapNote count={overlapped.length} ids={overlapped} fixable={fixable} />}

      {scope === 'diagram' && open.length === 0 && <EmptyReview text={emptyReview(model, putAside.length)} />}

      {scope === 'system' && <WholeSystem system={system} focus={focus} />}

      {scope === 'diagram' && groups.map(([pack, own]) => (
        <section key={pack.id} className="review__group" aria-label={pack.name}>
          <div className="review__pack">
            <h3 className="review__pack-name">{pack.name}</h3>
            {/* Counted as the tab and the line above count: one for each block or connection asked about. */}
            <span className="review__pack-count">
              {countOf(own)} {countOf(own) === 1 ? 'question' : 'questions'}
            </span>
          </div>
          {pack.notice && (
            <p className="review__notice">
              <Info size={14} aria-hidden="true" />
              <span>{pack.notice}</span>
            </p>
          )}
          <ul className="review__list">
            {own.map((question) => (
              <FindingCard
                key={keyOf(question)}
                open={reviewOpen.includes(keyOf(question))}
                onToggle={() => useUi.getState().setReviewOpen(toggled(reviewOpen, keyOf(question)))}
                question={question}
                about={aboutOf(question)}
                pack={severalPacks ? pack.name : undefined}
                nameOf={nameOf}
                marked={focus?.keys.includes(keyOf(question)) === true}
                // In a card about several things, the row of what a badge on the canvas was pressed on.
                markedRow={focus?.target}
              />
            ))}
          </ul>
        </section>
      ))}

      {/* The children that ask something of their own, pointed at from here. These are derived, and
          asked by no rule: they never count towards this diagram's questions, the totals, the
          dismissal records or the review statistics, or the child's questions would be counted
          twice. Following one opens the child, the way zooming into its block does. */}
      {scope === 'diagram' && system.children.length > 0 && (
        <section className="review__aside" aria-label="Diagrams inside">
          <ul className="review__list">
            {system.children.map((link) => (
              <li key={link.diagramId} className="finding is-info">
                <button
                  type="button"
                  className="finding__main"
                  aria-label={`Open ${link.name}`}
                  onClick={() => void useDiagrams.getState().openFrom(link.blockId)}
                >
                  <span className="finding__top">
                    <span className="finding__severity">{severityLabel('info')}</span>
                  </span>
                  <span className="finding__question">
                    {link.name} has {link.count} open {link.count === 1 ? 'question' : 'questions'}.
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {scope === 'diagram' && answered.length > 0 && (
        <section className="review__aside review__answered" aria-label="Answered">
          <h3 className="review__aside-heading">Answered</h3>
          <ul className="review__list">
            {mergeFindings(answered).map((question) => (
              <FindingCard
                key={keyOf(question)}
                open={reviewOpen.includes(keyOf(question))}
                onToggle={() => useUi.getState().setReviewOpen(toggled(reviewOpen, keyOf(question)))}
                question={question}
                about={aboutOf(question)}
                pack={packs.length > 1 ? packOf(question.findings[0]!) : undefined}
                nameOf={nameOf}
                answer={answerOf(question)}
              />
            ))}
          </ul>
        </section>
      )}

      {scope === 'diagram' && putAside.length > 0 && (
        <section className="review__aside">
          <button type="button" className="link-button" aria-expanded={showAside} onClick={() => setShowAside(!showAside)}>
            {showAside ? 'Hide' : 'Show'} {putAside.length} put aside
          </button>
          {showAside && (
            <ul className="review__list">
              {mergeFindings(putAside).map((question) => (
                <FindingCard
                  key={keyOf(question)}
                  open={reviewOpen.includes(keyOf(question))}
                  onToggle={() => useUi.getState().setReviewOpen(toggled(reviewOpen, keyOf(question)))}
                  question={question}
                  about={aboutOf(question)}
                  pack={packs.length > 1 ? packOf(question.findings[0]!) : undefined}
                  putAside
                  nameOf={nameOf}
                />
              ))}
            </ul>
          )}
        </section>
      )}

      <ReviewLimits />
      <ReviewStats />
    </div>
  )
}

/** How each diagram kept here is asked its questions: with the packs it runs with. */
const packsOf = (model: Model) => packRegistry.activeFor(model.packs).packs

/**
 * What the review has asked, counted: one row per diagram kept in this browser, and all of them
 * together. The counts are made here and sent nowhere; the file is the person's to send by hand.
 */
function ReviewStats() {
  const [open, setOpen] = useState(false)
  const [diagrams, setDiagrams] = useState<readonly StoredDiagram[] | null>(null)

  // The kept diagrams are read when they are asked for, and not on every change of the drawing: the
  // review stands open by default, and a read of the whole book per commit is a read too many.
  const toggle = () => {
    if (!open) setDiagrams(loadSaved().saved?.diagrams ?? [])
    setOpen((shown) => !shown)
  }

  return (
    <section className="review__stats">
      <button type="button" className="form-section__fold" aria-expanded={open} onClick={toggle}>
        What the review has asked, counted
      </button>
      {open && diagrams !== null && (
        <>
          <ReviewStatsTable diagrams={diagrams} packsOf={packsOf} />
          <button type="button" className="button" onClick={() => downloadReviewStats(diagrams, packsOf)}>
            Download the counts as a JSON file
          </button>
        </>
      )}
    </section>
  )
}

/** The counts, one row per diagram kept here, and all of them together. */
export function ReviewStatsTable({ diagrams, packsOf }: { diagrams: readonly StoredDiagram[]; packsOf: (model: Model) => readonly PackManifest[] }) {
  const said = reviewStatsOf(diagrams, packsOf)
  return (
    <table className="stats">
      <thead>
        <tr>
          <th scope="col">Diagram</th>
          <th scope="col">Asked</th>
          <th scope="col">Put aside</th>
          <th scope="col">Resolved by a change</th>
        </tr>
      </thead>
      <tbody>
        {said.diagrams.map((row) => (
          <tr key={row.id}>
            <td>{row.name}</td>
            <td>{row.raised}</td>
            <td>{row.putAside}</td>
            <td>{row.resolved}</td>
          </tr>
        ))}
        <tr className="stats__totals">
          <td>In all</td>
          <td>{said.totals.raised}</td>
          <td>{said.totals.putAside}</td>
          <td>{said.totals.resolved}</td>
        </tr>
      </tbody>
    </table>
  )
}

/**
 * What the review does not check, said under its questions whether there are any or not (reviewLimits.ts). It is not
 * folded away: a review that asks nothing is when it matters most.
 */
function ReviewLimits() {
  return (
    <section className="review__limits">
      <h3 className="review__pack-name">What the review does not check</h3>
      <p>The rules cover only the cases they are written for. Beyond those, these are yours to raise:</p>
      <dl>
        {LIMITS.map(({ area, said }) => (
          <div key={area}>
            <dt>{area}</dt>
            <dd>{said}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

/** Blocks that sit on top of each other, so part of them is hidden, with a way to find them and to move them apart. */
function OverlapNote({ count, ids, fixable }: { count: number; ids: readonly string[]; fixable: boolean }) {
  const show = () => useUi.getState().select({ nodes: [...ids] }, { keepTab: true })
  const separate = () => moveApart(ids)

  return (
    <section className="review__layout" aria-label="Blocks that overlap">
      <p>
        <TriangleAlert size={16} aria-hidden="true" />
        <span>
          <strong>{count} blocks sit on top of each other,</strong> so part of them is hidden.
          {fixable && ' Moving them apart takes each one down below what it covers. Locked blocks stay where they are.'}
        </span>
      </p>
      <div className="review__layout-actions">
        <button type="button" className="button" onClick={show}>
          Show them
        </button>
        {fixable && (
          <button type="button" className="button button--primary" onClick={separate}>
            Move apart
          </button>
        )}
      </div>
    </section>
  )
}

function SeverityCount({ severity, count }: { severity: Severity; count: number }) {
  if (count === 0) return null
  return (
    <span className={`review__count is-${severity}`}>
      {count} {severityLabel(severity).toLowerCase()}
    </span>
  )
}

function countBySeverity(findings: readonly Finding[]) {
  const counts = { high: 0, warn: 0, info: 0 }
  for (const finding of findings) {
    if (finding.severity === 'high') counts.high += 1
    else if (finding.severity === 'warn') counts.warn += 1
    else counts.info += 1
  }
  return counts
}

/**
 * What the review says with no question on show. It is not always that the blocks are not joined: a drawing can be
 * joined and asked nothing, because the rules do not check everything, or it can have had every question put aside.
 * Saying "connect the blocks" to a joined drawing sent someone looking for a fault that was not there.
 */
function emptyReview(model: Model, putAside: number): string {
  if (model.nodes.length === 0) return 'Add a few blocks and connect them. The questions a design review should raise appear here.'
  if (putAside > 0) return 'Every question about this diagram has been put aside.'
  if (model.edges.length === 0) return 'Nothing to ask about yet. Connect the blocks so the rules have something to read.'
  return 'No questions from the current rules. They do not check everything.'
}

function EmptyReview({ text }: { text: string }) {
  return (
    <div className="empty-state">
      <span className="empty-state__icon">
        <MessageCircleQuestionMark size={18} />
      </span>
      <p className="empty-state__text">{text}</p>
    </div>
  )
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
  // The why and the suggestion of the question, opened on demand and put away again.
  const [whyOpen, setWhyOpen] = useState(false)
  const keys = question.findings.map(findingKey)
  // What the question is about that is picked on the canvas, if any. The review stays open while it is shown there, so the
  // way to its properties is offered from the card.
  const picked = useUi((state) =>
    question.findings.find((finding) => state.selected.nodes.includes(finding.targetId) || state.selected.edges.includes(finding.targetId)),
  )

  // The words answer the question: they are kept as a comment pinned to it, so the question leaves
  // the open ones, sits under Answered, and its answer goes with the file and a link.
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
    <li className={`finding is-${question.severity}${putAside ? ' is-aside' : ''}${marked ? ' is-marked' : ''}`} data-question={questionKey(question)}>
      <button
        type="button"
        className="finding__main"
        onClick={() => (several ? onToggle() : revealTarget(question.findings[0]!.targetId, flow, model))}
        title={several ? 'Show the blocks it is about' : 'Select it on the canvas'}
        aria-expanded={several ? shown : undefined}
      >
        <span className="finding__top">
          <span className="finding__severity">{severityLabel(question.severity)}</span>
          <span className={pack ? 'finding__target finding__target--named' : 'finding__target'}>
            {pack ? <span className="finding__block">{about}</span> : about}
            {pack && <span className="finding__pack"> · {pack}</span>}
          </span>
          {several && (shown ? <ChevronDown size={14} className="finding__chevron" aria-hidden="true" /> : <ChevronRight size={14} className="finding__chevron" aria-hidden="true" />)}
        </span>
        <span className="finding__question">{question.question}</span>
        {/* The card says what it is about, and then what pressing it does. Nothing is covered over with a name of its own. */}
        {several ? (
          <span className="visually-hidden">{shown ? 'Hide the blocks it is about.' : 'Show the blocks it is about.'}</span>
        ) : (
          <span className="visually-hidden">Show it on the canvas.</span>
        )}
      </button>
      {/* The why and the suggestion open on demand, so a list of questions reads as a list of questions. */}
      <button
        type="button"
        className="link-button finding__why-toggle"
        aria-expanded={whyOpen}
        onClick={() => setWhyOpen(!whyOpen)}
      >
        Why this question
      </button>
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
      {picked && (
        <button type="button" className="link-button finding__open" onClick={() => useUi.getState().setTab('properties')}>
          Open the properties of {nameOf(picked.targetId)}
        </button>
      )}
      {answer ? (
        <div className="finding__answer">
          <p className="finding__answer-words">{answer.text}</p>
          <span className="comments__meta">
            <span className="comments__author">{answer.author}</span>
            <span className="comments__when">{answer.at}</span>
          </span>
          <button type="button" className="link-button" onClick={() => removeComment(answer.id)}>
            Take the answer away
          </button>
        </div>
      ) : (
        <>
          {answering && !putAside && (
            <div className="finding__answer-form">
              <TextAreaField label="The answer" value={answerWords} placeholder="The decision, for the design notes" onChange={setAnswerWords} />
              <TextField label="Your name" value={answerWho} placeholder="Who is answering" onChange={setAnswerWho} />
              <button type="button" className="link-button" onClick={saveAnswer}>
                Answer with these words
              </button>
            </div>
          )}
          {putAside ? (
            <button
              type="button"
              className="finding__action"
              aria-label={several ? `Bring these ${question.findings.length} questions back` : 'Bring this question back'}
              title="Bring back"
              onClick={() => setDismissed(keys, false)}
            >
              <RotateCcw size={14} />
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
                <MessageCircleQuestionMark size={14} />
              </button>
              <button
                type="button"
                className="finding__action"
                aria-label={several ? `Put these ${question.findings.length} questions aside` : 'Put this question aside'}
                title={several ? 'Put aside, for every block' : 'Put aside'}
                onClick={putAsideAll}
              >
                <X size={14} />
              </button>
            </>
          )}
        </>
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
            <button type="button" className="finding__target-name" aria-label={`Show ${name} on the canvas`} onClick={() => revealTarget(finding.targetId, flow, model)}>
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

/** The keys with the one named in or out: a card's list is open or closed. */
function toggled(keys: readonly string[], key: string): string[] {
  return keys.includes(key) ? keys.filter((one) => one !== key) : [...keys, key]
}

/** How many questions a pack asks: one for each block or connection they are about, as the tab's count has it. */
function countOf(questions: readonly Question[]): number {
  return questions.reduce((count, question) => count + question.findings.length, 0)
}

/** What a question is about when it is several things: "4 blocks", "2 connections", or both. */
function severalOf(findings: readonly Finding[], model: Model): string {
  let blocks = 0
  let connections = 0
  for (const finding of findings) {
    if (model.edges.some((edge) => edge.id === finding.targetId)) connections += 1
    else blocks += 1
  }
  const count = (n: number, word: string) => (n === 0 ? '' : `${n} ${word}${n === 1 ? '' : 's'}`)
  return [count(blocks, 'block'), count(connections, 'connection')].filter((part) => part !== '').join(' · ')
}

/**
 * The questions of the whole system, grouped diagram by diagram in the order the tree hangs: the
 * diagram's name, the way to it from the top in muted text, and what it asks on its own. A diagram
 * asking nothing is not listed. What is put aside, answered or edited about a question stays with
 * the diagram it is asked in: from here, a question is followed there.
 */
function WholeSystem({ system, focus }: { system: SystemReview; focus: ReviewFocus | null }) {
  if (system.diagrams.length === 0) return <EmptyReview text="No open questions in this system." />
  return (
    <>
      {system.diagrams.map((group) => (
        <section key={group.diagramId} className="review__group" aria-label={group.name}>
          <div className="review__pack">
            <h3 className="review__pack-name">{group.name}</h3>
            <span className="review__pack-count">
              {group.count} {group.count === 1 ? 'question' : 'questions'}
            </span>
          </div>
          {group.path.length > 0 && <p className="review__path">{group.path.join(' › ')}</p>}
          <ul className="review__list">
            {group.questions.map((question) => (
              <SystemQuestionRow
                key={reviewQuestionKey(group.diagramId, question)}
                group={group}
                question={question}
                marked={focus?.keys.includes(questionKey(question)) === true}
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
      revealTarget(finding.targetId, flow, useDiagram.getState().model)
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

/**
 * Opens the diagram a question is asked in and, once its blocks are on the page, looks at the one
 * the question is about. The opening is the browser's own: one entry pushed, as any move of the
 * person's own is, and no step of undo. Another ask may take this one's place, or the diagram may
 * be gone by the time the landing settles; then nothing is looked at.
 */
async function followTo(diagramId: string, targetId: string, flow: ReactFlowInstance): Promise<void> {
  await useDiagrams.getState().open(diagramId, { pick: targetId })
  if (useDiagrams.getState().id !== diagramId) return
  // The landing picks the block, which would open its properties; the review stays on show, the way
  // it does when a card is followed within one diagram.
  useUi.getState().showReview()
  // The blocks are drawn after the landing, so the view is moved on the turn after it.
  requestAnimationFrame(() => {
    if (useDiagrams.getState().id !== diagramId) return
    revealTarget(targetId, flow, useDiagram.getState().model)
  })
}
