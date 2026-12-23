import { Download, Info, TriangleAlert } from 'lucide-react'
import { useEffect, useMemo } from 'react'
import { overlappingIds, separateOverlaps } from '../model/overlaps.ts'
import { isDeploymentFinding, questionInputs } from '../packs/core/deployment.ts'
import { presentationKey, questionKey, groupFindings, mergeFindings, runRules } from '../rules/engine.ts'
import type { Question } from '../rules/engine.ts'
import { findingKey } from '../rules/types.ts'
import type { Comment } from '../model/types.ts'
import type { Finding, Severity } from '../rules/types.ts'
import { severityLabel } from '../rules/severity.ts'
import { downloadDesignNotes } from '../io/designNotes.ts'
import { moveApart, useOverlaps } from '../state/overlaps.ts'
import { useDiagram } from '../state/store.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { useUi } from '../state/ui.ts'
import { Segmented } from './fields.tsx'
import { useSystemReview } from '../state/systemReview.ts'
import type { ReviewScope, ReviewView } from '../state/ui.ts'
import type { ReviewSection } from '../state/uiReview.ts'
import { countOf, emptyReview, severalOf, toggled } from './reviewWords.ts'
import { FindingCard, AccountStatus } from './FindingCard.tsx'
import { useReviewReturn } from './reviewFocus.ts'
import { ReviewLimits } from './ReviewLimits.tsx'
import { returnWordOf } from './reviewReturn.ts'
import { WholeSystem } from './WholeSystem.tsx'
import { EmptyReview } from './EmptyReview.tsx'
import { ReviewStats } from './ReviewStats.tsx'

/** How long the cards a badge on the canvas stands for stay marked. */
const MARK_HOLDS = 5000

/**
 * The design notes as a file. The browser takes the file to its downloads without a word of its own, so the review says
 * that they went, where the button that asked for them is.
 */
function downloadNotes(): void {
  downloadDesignNotes(useDiagram.getState().model, useDiagram.getState().packs, useDiagrams.getState().name)
  useUi.getState().toast('success', 'Design notes downloaded.')
}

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
  // What a badge on the canvas was pressed for, while its cards are marked.
  const focus = useUi((state) => state.reviewFocus)
  const reviewReturn = useUi((state) => state.reviewReturn)
  // What the review looks at: the diagram on screen, or every diagram of the system it belongs to.
  // The walk behind both is one and the same, cached; only what is drawn differs by the scope.
  const scope = useUi((state) => state.reviewScope)
  const view = useUi((state) => state.reviewView)
  const deploymentShown = useUi((state) => state.reviewDeploymentOpen)
  const system = useSystemReview(true)

  // The store keeps the open questions. The ones put aside are worked out here, only to offer them back, and the ones
  // answered with a comment (spec 15) are gathered to show what was answered. Each finding is known by the card the
  // review groups it into, which is the key an answer is kept under. How many block a check is counted here too, as the
  // CLI counts them in `blocking`: every invariant, put aside or answered or not, since neither keeps a violation out of the gate.
  const { putAside, answered, blocking } = useMemo(() => {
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
      blocking: included.filter((finding) => finding.kind === 'invariant').length,
    }
  }, [model, packs])
  // A card put aside or answered is still on screen: one the review left from is landed on where it is, and not said to be gone.
  const asideCards = useMemo(() => mergeFindings(putAside), [putAside])
  const answeredCards = useMemo(() => mergeFindings(answered), [answered])
  // The answer of a question, when there is one. An answer belongs to the question, however each of
  // its cards came out, so both read it and either can carry it on.
  const answerOf = (question: Question): Comment | undefined => (model.comments ?? []).find((comment) => comment.target === questionKey(question))
  const deploymentOpen = useMemo(() => open.filter(isDeploymentFinding), [open])
  const conceptualOpen = useMemo(() => open.filter((finding) => !isDeploymentFinding(finding)), [open])
  const displayedOpen = view === 'conceptual' ? conceptualOpen : open
  const groups = useMemo(() => groupFindings(displayedOpen, packs), [displayedOpen, packs])
  const deploymentCards = useMemo(() => mergeFindings(deploymentOpen), [deploymentOpen])
  const deploymentKeys = useMemo(() => new Set(deploymentCards.map(presentationKey)), [deploymentCards])
  const openCards = useMemo(
    () => (view === 'conceptual' ? [...groups.flatMap(([, own]) => own), ...deploymentCards] : groups.flatMap(([, own]) => own)),
    [view, groups, deploymentCards],
  )
  const where = useMemo(() => ({ open: openCards, aside: asideCards, answered: answeredCards }), [openCards, asideCards, answeredCards])
  // Blocks on top of each other are not a question about the design, but they hide it. Those that stay put cannot be moved.
  const overlapped = useMemo(() => [...overlappingIds(overlaps)], [overlaps])
  const fixable = useMemo(() => separateOverlaps(model) !== model, [model])

  const targetNames = useMemo(() => {
    const names = new Map(model.nodes.map(node => [node.id, node.name]))
    for (const { id, from, to } of model.edges) names.set(id, `${names.get(from) ?? from} → ${names.get(to) ?? to}`)
    return names
  }, [model.nodes, model.edges])
  const nameOf = (id: string) => targetNames.get(id) ?? id
  const packOf = (finding: Finding) => packs.find((pack) => pack.id === finding.packId)?.name ?? finding.packId
  // What a card says it is about: the one block or connection, or how many there are.
  const aboutOf = (question: Question) => (question.findings.length === 1 ? nameOf(question.findings[0]!.targetId) : severalOf(question.findings, model))
  // A card is known among the others by what it asks, and not by the first block it asks about: that one can be put aside
  // while the card is open.
  // With one pack active its name is already on the group; with more, each question says which one raised it.
  const severalPacks = packs.length > 1

  // The way back: what a card leaves behind is the one finding its way was followed for, with the open cards in the order
  // they are read. What is said of it stands in the card the review lands on, in whatever section, and marks that card.
  const leaveFrom = (question: Question) => (finding: Finding) =>
    useUi.getState().setReviewReturn(returnWordOf(question, finding, nameOf, openCards.map(presentationKey)))
  const { said, asideShown, toggleAside } = useReviewReturn(reviewReturn, scope === 'system', where)
  const wordsFor = (key: string, section: ReviewSection) => (said?.landed === key && said.section === section ? said : undefined)
  const focusInDeployment = focus !== null && focus.keys.some((key) => deploymentKeys.has(key))
  const returnInDeployment = said?.section === 'open' && said.landed !== null && deploymentKeys.has(said.landed)
  const deploymentExpanded = deploymentShown || focusInDeployment || returnInDeployment

  const counts = countBySeverity(displayedOpen)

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

  // The kept words belong to the questions on screen: where a question is gone (its block taken away, or the diagram's
  // contents replaced), its words have nobody to go back to, and are given up. The words are known by the key a question
  // is known by, so the live set is the questions themselves, put aside or not.
  const liveKeys = useMemo(() => new Set([...mergeFindings(open), ...mergeFindings(putAside)].map(questionKey)), [open, putAside])
  useEffect(() => {
    useUi.getState().pruneReviewDrafts(liveKeys)
  }, [liveKeys])

  return (
    <div className="review">
      <header className="review__header">
        <h2 className="panel-title">Questions to consider</h2>
        {/* The review looks at the diagram on screen, or at every diagram of the system it belongs to. The choice
            is kept while a question of the system is followed from one diagram to another. */}
        <Segmented
          ariaLabel="Review scope"
          options={[
            { value: 'diagram', label: 'This diagram' },
            { value: 'system', label: 'Whole system' },
          ]}
          value={scope}
          onChange={(value) => useUi.getState().setReviewScope(value as ReviewScope)}
        />
        {scope === 'diagram' && (
          <Segmented
            ariaLabel="Review view"
            options={[
              { value: 'full', label: 'Full review' },
              { value: 'conceptual', label: 'Conceptual' },
            ]}
            value={view}
            onChange={(value) => useUi.getState().setReviewView(value as ReviewView)}
          />
        )}
        {/* Said while there is anything to count. One that blocks is counted though it is put aside or answered: the check
            still blocks on it, which the list below no longer says. */}
        {scope === 'diagram' && (open.length > 0 || blocking > 0) && (
          <div role="status" aria-live="polite">
            <p className="review__summary">
              <SeverityCount severity="high" count={counts.high} />
              <SeverityCount severity="warn" count={counts.warn} />
              <SeverityCount severity="info" count={counts.info} />
              {view === 'conceptual' && deploymentOpen.length > 0 && (
                <span className="review__count review__count--grouped">
                  {deploymentOpen.length} deployment {deploymentOpen.length === 1 ? 'assumption' : 'assumptions'} grouped separately
                </span>
              )}
              <BlockingCount count={blocking} />
            </p>
          </div>
        )}
        {/* The packs that ask, with the one place their switches live, and what someone takes to the design meeting, on one
            line of the head: the questions, what was set aside and why, and what the review leaves to the room. The notes
            are offered here, where the questions they carry are. */}
        <div className="review__toolbar">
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
          {scope === 'diagram' && (
            <button
              type="button"
              className="link-button"
              title="The questions, and what was put aside and why, as a Markdown file"
              onClick={downloadNotes}
            >
              <Download size={14} aria-hidden="true" />
              Design notes
            </button>
          )}
        </div>
      </header>

      {scope === 'diagram' && said?.landed === null && <AccountStatus account={said} />}

      {scope === 'diagram' && overlapped.length > 0 && <OverlapNote count={overlapped.length} ids={overlapped} fixable={fixable} />}

      {scope === 'diagram' && open.length === 0 && <EmptyReview text={emptyReview(model, putAside.length)} />}

      {scope === 'diagram' && view === 'conceptual' && conceptualOpen.length === 0 && deploymentOpen.length > 0 && (
        <EmptyReview text={`No conceptual questions right now. ${deploymentOpen.length} deployment ${deploymentOpen.length === 1 ? 'assumption is' : 'assumptions are'} grouped below.`} />
      )}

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
            {own.map((question) => {
              const key = presentationKey(question)
              const words = wordsFor(key, 'open')
              return (
                <FindingCard
                  key={key}
                  open={reviewOpen.includes(key)}
                  onToggle={() => useUi.getState().setReviewOpen(toggled(reviewOpen, key))}
                  question={question}
                  about={aboutOf(question)}
                  pack={severalPacks ? pack.name : undefined}
                  nameOf={nameOf}
                  inputs={questionInputs(question, model, packs, nameOf)}
                  marked={focus?.keys.includes(key) === true || words !== undefined}
                  markedRow={focus?.target}
                  account={words}
                  leave={leaveFrom(question)}
                />
              )
            })}
          </ul>
        </section>
      ))}

      {scope === 'diagram' && view === 'conceptual' && deploymentOpen.length > 0 && (
        <section className="review__aside review__deployment" aria-label="Deployment assumptions">
          <button type="button" className="link-button" aria-expanded={deploymentExpanded} onClick={() => useUi.getState().setReviewDeploymentOpen(!deploymentExpanded)}>
            {deploymentExpanded ? 'Hide' : 'Show'} {deploymentOpen.length} deployment {deploymentOpen.length === 1 ? 'assumption' : 'assumptions'}
          </button>
          {deploymentExpanded && (
            <>
              <p className="review__deployment-note">
                Runtime sizing, copies, backups, or operations checks. Omitted settings use pack defaults until confirmed.
              </p>
              <ul className="review__list">
                {deploymentCards.map((question) => {
                  const key = presentationKey(question)
                  const words = wordsFor(key, 'open')
                  return (
                    <FindingCard
                      key={key}
                      open={reviewOpen.includes(key)}
                      onToggle={() => useUi.getState().setReviewOpen(toggled(reviewOpen, key))}
                      question={question}
                      about={aboutOf(question)}
                      pack={severalPacks ? packOf(question.findings[0]!) : undefined}
                      nameOf={nameOf}
                      inputs={questionInputs(question, model, packs, nameOf)}
                      marked={focus?.keys.includes(key) === true || words !== undefined}
                      markedRow={focus?.target}
                      account={words}
                      leave={leaveFrom(question)}
                    />
                  )
                })}
              </ul>
            </>
          )}
        </section>
      )}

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
        <section className="review__aside review__answered" aria-label="Answered" data-section="answered">
          <h3 className="review__aside-heading">Answered</h3>
          <ul className="review__list">
            {answeredCards.map((question) => (
              <FindingCard
                key={presentationKey(question)}
                open={reviewOpen.includes(presentationKey(question))}
                onToggle={() => useUi.getState().setReviewOpen(toggled(reviewOpen, presentationKey(question)))}
                question={question}
                about={aboutOf(question)}
                pack={packs.length > 1 ? packOf(question.findings[0]!) : undefined}
                nameOf={nameOf}
                inputs={questionInputs(question, model, packs, nameOf)}
                answer={answerOf(question)}
                marked={wordsFor(presentationKey(question), 'answered') !== undefined}
                account={wordsFor(presentationKey(question), 'answered')}
                leave={leaveFrom(question)}
              />
            ))}
          </ul>
        </section>
      )}

      {scope === 'diagram' && putAside.length > 0 && (
        <section className="review__aside" data-section="aside">
          <button type="button" className="link-button" aria-expanded={asideShown} onClick={toggleAside}>
            {asideShown ? 'Hide' : 'Show'} {putAside.length} put aside
          </button>
          {asideShown && (
            <ul className="review__list">
              {asideCards.map((question) => (
                <FindingCard
                  key={presentationKey(question)}
                  open={reviewOpen.includes(presentationKey(question))}
                  onToggle={() => useUi.getState().setReviewOpen(toggled(reviewOpen, presentationKey(question)))}
                  question={question}
                  about={aboutOf(question)}
                  pack={packs.length > 1 ? packOf(question.findings[0]!) : undefined}
                  putAside
                  nameOf={nameOf}
                  inputs={questionInputs(question, model, packs, nameOf)}
                  marked={wordsFor(presentationKey(question), 'aside') !== undefined}
                  account={wordsFor(presentationKey(question), 'aside')}
                  leave={leaveFrom(question)}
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

/** How many findings block a check, in the words the cards use, beside the severity counts. Said at zero too, since a high or warn severity does not say it. */
function BlockingCount({ count }: { count: number }) {
  return <span className="review__count">{count === 0 ? 'Nothing blocks CI' : `${count} ${count === 1 ? 'blocks' : 'block'} CI`}</span>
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
