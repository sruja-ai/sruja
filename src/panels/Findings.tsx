import { openInvestigations, reviewSections, useCardFocus, useCardReasons } from './prioritySections.ts'
import { reviewCounts, questionWords } from '../io/reviewCounts.ts'
import { Info } from 'lucide-react'
import { useEffect, useMemo, useRef } from 'react'
import { overlappingIds, separateOverlaps } from '../model/overlaps.ts'
import { isDeploymentFinding, questionInputs } from '../packs/core/deployment.ts'
import { presentationKey, questionKey, groupFindings, mergeFindings, runRules } from '../rules/engine.ts'
import type { Question } from '../rules/engine.ts'
import { findingKey } from '../rules/types.ts'
import type { Comment } from '../model/types.ts'
import type { Finding } from '../rules/types.ts'
import { useOverlaps } from '../state/overlaps.ts'
import { useDiagram } from '../state/store.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { useUi } from '../state/ui.ts'
import { Segmented } from './fields.tsx'
import { useSystemReview } from '../state/systemReview.ts'
import type { ReviewScope, ReviewView } from '../state/ui.ts'
import type { ReviewSection } from '../state/uiReview.ts'
import { emptyReview, severalOf, toggled } from './reviewWords.ts'
import { FindingCard, AccountStatus } from './FindingCard.tsx'
import { DeploymentAssumptions, DiagramsInside, OverlapNote, ReviewSummary } from './ReviewSections.tsx'
import { DecisionCheckCoverage } from './DecisionCheckCoverage.tsx'
import { decisionCheckOf } from '../rules/decisionCheck.ts'
import { openProperties } from './findingActions.ts'
import { useBlockerJump, useReviewReturn } from './reviewFocus.ts'
import { ReviewLimits } from './ReviewLimits.tsx'
import { landingOfReturn, returnWordOf } from './reviewReturn.ts'
import { WholeSystem } from './WholeSystem.tsx'
import { EmptyReview } from './EmptyReview.tsx'
import { ReviewStats } from './ReviewStats.tsx'
import { ResponsibleNames } from './ResponsibleNames.tsx'
import { ReviewToolbar } from './ReviewToolbar.tsx'
import { TurnedOffQuestions } from './TurnedOffQuestions.tsx'
import { OtherRecords } from './QuestionRecords.tsx'
import { useFindingLinks } from './useFindingLinks.ts'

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
  const canEdit = useUi(state => !state.viewOnly && state.presenting === null)
  const reviewOpen = useUi((state) => state.reviewOpen)
  const packs = useDiagram((state) => state.packs)
  const open = useDiagram((state) => state.findings)
  const overlaps = useOverlaps()
  // What a badge on the canvas was pressed for, while its cards are marked.
  const focus = useUi((state) => state.reviewFocus)
  const reviewReturn = useUi((state) => state.reviewReturn)
  // What the review looks at: the diagram on screen, or every diagram of the system it belongs to.
  // The walk behind both is one and the same, cached; only what is drawn differs by the scope.
  const chosenScope = useUi((state) => state.reviewScope)
  const view = useUi((state) => state.reviewView)
  const deploymentShown = useUi((state) => state.reviewDeploymentOpen)
  const system = useSystemReview(true)

  // The store keeps the open questions. The ones put aside are worked out here, only to offer them back, and the ones
  // answered with a comment (spec 15) are gathered to show what was answered. Each finding is known by the card the
  // review groups it into, which is the key an answer is kept under. The invariants are counted here too, put aside or
  // answered or not, since neither keeps one out of the CLI's `blocking`. Proven breaks are counted apart from the ones that
  // rest on an unconfirmed value: those ask a person to confirm it, and a new sketch is full of them.
  const { putAside, answered, broken, toConfirm, investigations } = useMemo(() => {
    const dismissed = new Set(model.dismissed)
    const answeredKeys = new Set((model.comments ?? []).map((comment) => comment.target))
    const included = runRules(model, packs, { includeDismissed: true })
    const cardOf = new Map<string, string>()
    const all = mergeFindings(included)
    const counts = reviewCounts(all)
    for (const question of all) {
      const key = questionKey(question)
      for (const finding of question.findings) cardOf.set(findingKey(finding), key)
    }
    return {
      investigations: openInvestigations(model, included),
      putAside: included.filter((finding) => dismissed.has(findingKey(finding))),
      answered: included.filter((finding) => !dismissed.has(findingKey(finding)) && answeredKeys.has(cardOf.get(findingKey(finding)) ?? '')),
      broken: counts.proven,
      toConfirm: counts.unverified,
    }
  }, [model, packs])
  // An empty canvas with nothing recorded has nothing to filter. The scope stays while another diagram of the system asks something.
  const showsView = model.nodes.length > 0 || open.length + putAside.length + answered.length > 0
  const showsScope = showsView || system.diagrams.length > 0
  const scope: ReviewScope = showsScope ? chosenScope : 'diagram'
  // A card put aside or answered is still on screen: one the review left from is landed on where it is, and not said to be gone.
  const asideCards = useMemo(() => mergeFindings(putAside), [putAside])
  const answeredCards = useMemo(() => mergeFindings(answered), [answered])
  // The answer of a question, when there is one. An answer belongs to the question, however each of
  // its cards came out, so both read it and either can carry it on.
  const answerOf = (question: Question): Comment | undefined => (model.comments ?? []).find((comment) => comment.target === questionKey(question))
  const deploymentOpen = useMemo(() => open.filter(isDeploymentFinding), [open])
  const conceptualOpen = useMemo(() => open.filter((finding) => !isDeploymentFinding(finding)), [open])
  const displayedOpen = view === 'conceptual' ? conceptualOpen : open
  const groups = useMemo(() => reviewSections(groupFindings(displayedOpen, packs)), [displayedOpen, packs])
  const rememberFocus = useCardFocus(groups)
  const openId = useDiagrams((state) => state.id)
  const reasonFor = useCardReasons(openId)
  // Where the diagram came from a team link, the link to one finding of its published version; nothing where it did not.
  const linkTo = useFindingLinks(openId)
  const deploymentCards = useMemo(() => mergeFindings(deploymentOpen), [deploymentOpen])
  const deploymentKeys = useMemo(() => new Set(deploymentCards.map(presentationKey)), [deploymentCards])
  const openCards = useMemo(
    () => (view === 'conceptual' ? [...groups.flatMap(group => group.cards), ...deploymentCards] : groups.flatMap(group => group.cards)),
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
  const { said, asideShown, openAside, toggleAside } = useReviewReturn(reviewReturn, scope === 'system', where)
  const { blockerAction, confirmationAction, blockerJump, isBlockerMarked } = useBlockerJump({
    broken, toConfirm, where, deploymentKeys, scope, view, deploymentShown, asideShown, openAside, nameOf,
  })
  // What the bound decisions were checked against the drawing (#1124). A check the drawing could not settle blocks the CLI as an invariant does.
  const decisionCheck = useMemo(() => decisionCheckOf(model), [model])
  const quietAdvisory = broken + toConfirm + decisionCheck.unresolved.length === 0
  const showSummary = open.length > 0 || !quietAdvisory || (quietAdvisory && said?.kind === 'cleared' && said.blocking === true)
  // The decision a check names is read where it was recorded: its block or connection is selected, or nothing is when it was about the drawing.
  const viewDecision = (decisionId: string) => {
    const target = model.decisions?.find((one) => one.id === decisionId)?.target
    useUi.getState().select(target !== undefined && model.nodes.some((one) => one.id === target) ? { nodes: [target] } : target !== undefined && model.edges.some((one) => one.id === target) ? { edges: [target] } : {}, { fromReview: true })
  }
  const wordsFor = (key: string, section: ReviewSection) => (said?.landed === key && said.section === section ? said : undefined)
  const focusInDeployment = focus !== null && focus.keys.some((key) => deploymentKeys.has(key))
  const returnInDeployment = useMemo(() => {
    if (reviewReturn === null || scope !== 'diagram' || view !== 'conceptual') return false
    const landed = landingOfReturn(reviewReturn, where)
    return landed.section === 'open' && landed.landed !== null && deploymentKeys.has(landed.landed)
  }, [reviewReturn, scope, view, where, deploymentKeys])
  const lastExpandedFocusAt = useRef<number | null>(null)
  const lastExpandedReturn = useRef<typeof reviewReturn>(null)

  // Persist deployment expansion once per navigation event so the card stays mounted after the 5s highlight
  // expires, while leaving Hide able to collapse it even while a return message or highlight remains active.
  useEffect(() => {
    const expandForFocus = focus !== null && view === 'conceptual' && scope === 'diagram' && focusInDeployment && lastExpandedFocusAt.current !== focus.at
    const expandForReturn = reviewReturn !== null && returnInDeployment && lastExpandedReturn.current !== reviewReturn
    if (expandForFocus && focus) lastExpandedFocusAt.current = focus.at
    if (expandForReturn) lastExpandedReturn.current = reviewReturn
    if ((expandForFocus || expandForReturn) && !useUi.getState().reviewDeploymentOpen) useUi.getState().setReviewDeploymentOpen(true)
  }, [focus, view, scope, focusInDeployment, reviewReturn, returnInDeployment])

  // The first of the cards a badge stands for is brought into view, and by the keys the focus follows to it. The focus is
  // taken once, and not each time the review is drawn: it may be put away and brought back while the mark lasts, and the
  // focus is not to be pulled back then. The mark goes after a few seconds.
  useEffect(() => {
    if (!focus) return
    // One that lasted its time while the review was put away is not marked again when the review comes back.
    if (Date.now() - focus.at >= MARK_HOLDS) return useUi.getState().setReviewFocus(null)
    // Wait until a deployment section auto-expansion renders before querying and focusing the card.
    if (scope === 'diagram' && view === 'conceptual' && focusInDeployment && !deploymentShown) return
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
  }, [focus, scope, view, focusInDeployment, deploymentShown])

  // The kept words belong to the questions on screen: where a question is gone (its block taken away, or the diagram's
  // contents replaced), its words have nobody to go back to, and are given up. The words are known by the key a question
  // is known by, so the live set is the questions themselves, put aside or not.
  const liveKeys = useMemo(() => new Set([...mergeFindings(open), ...mergeFindings(putAside)].map(questionKey)), [open, putAside])
  useEffect(() => {
    useUi.getState().pruneReviewDrafts(liveKeys)
  }, [liveKeys])

  return (
    <div className="review" onClickCapture={rememberFocus}>
      <header className="review__header">
        <h2 className="panel-title">Questions to consider</h2>
        {/* The review looks at the diagram on screen, or at every diagram of the system it belongs to. The choice
            is kept while a question of the system is followed from one diagram to another. */}
        {showsScope && (
          <Segmented
            ariaLabel="Review scope"
            options={[
              { value: 'diagram', label: 'This diagram' },
              { value: 'system', label: 'Whole system' },
            ]}
            value={scope}
            onChange={(value) => useUi.getState().setReviewScope(value as ReviewScope)}
          />
        )}
        {showsView && scope === 'diagram' && (
          <Segmented
            ariaLabel="Review view"
            options={[
              { value: 'full', label: 'All questions' },
              { value: 'conceptual', label: 'Design only' },
            ]}
            value={view}
            onChange={(value) => useUi.getState().setReviewView(value as ReviewView)}
          />
        )}
        {/* Said while there is anything to count. One that blocks is counted though it is put aside or answered: the check
            still blocks on it, which the list below no longer says. */}
        {scope === 'diagram' && showSummary && (
          <ReviewSummary
            summary={questionWords(reviewCounts(openCards))}
            findings={displayedOpen}
            deploymentCount={view === 'conceptual' ? deploymentCards.length : 0}
            broken={broken}
            toConfirm={toConfirm}
            unresolved={decisionCheck.unresolved.length}
            blockerAction={blockerAction}
            confirmationAction={confirmationAction}
          />
        )}
        {scope === 'diagram' && <DecisionCheckCoverage check={decisionCheck} onViewDecision={viewDecision} onRemoveRecord={(at) => useDiagram.getState().removeBindingRecord(at)} />}
        {scope === 'diagram' && <ResponsibleNames responsibilities={model.responsibilities} />}
        <ReviewToolbar asks={open.length > 0} offersNotes={scope === 'diagram'} />
      </header>

      {scope === 'diagram' && investigations.length > 0 && (
        <details className="retry-review">
          <summary>Open investigations ({investigations.length})</summary>
          <ol>
            {investigations.map(({ finding, label, note }) => (
              <li key={JSON.stringify([finding.targetId, finding.propertyKey])}>
                <button type="button" className="investigation-link" onClick={() => openProperties(finding, model)}>
                  <strong>{label}</strong> · {note}
                </button>
              </li>
            ))}
          </ol>
        </details>
      )}

      {scope === 'diagram' && said?.landed === null && <AccountStatus account={said} />}

      {scope === 'diagram' && overlapped.length > 0 && <OverlapNote count={overlapped.length} ids={overlapped} fixable={fixable} />}

      {scope === 'diagram' && open.length === 0 && <EmptyReview text={emptyReview(model, { putAside: putAside.length, answered: answered.length, canEdit })} />}

      {scope === 'diagram' && view === 'conceptual' && conceptualOpen.length === 0 && deploymentCards.length > 0 && (
        <EmptyReview text={`No design questions right now. ${deploymentCards.length} about running it ${deploymentCards.length === 1 ? 'is' : 'are'} grouped below.`} />
      )}

      {scope === 'system' && <WholeSystem system={system} focus={focus} />}

      {scope === 'diagram' && groups.map(({ cards: own, key: groupKey, name, notice }) => (
        <section key={groupKey} className="review__group" aria-label={name}>
          <div className="review__pack">
            <h3 className="review__pack-name">{name}</h3>
            {/* Counted as the tab and the line above count: one for each block or connection asked about. */}
            <span className="review__pack-count">
              {questionWords(reviewCounts(own))}
            </span>
          </div>
          {notice && (
            <p className="review__notice">
              <Info size={14} aria-hidden="true" />
              <span>{notice}</span>
            </p>
          )}
          <ul className="review__list">
            {own.map((question) => {
              const key = presentationKey(question)
              const words = wordsFor(key, 'open')
              return (
                <FindingCard
                  key={key}
                  reason={reasonFor(key)}
                  open={reviewOpen.includes(key)}
                  onToggle={() => useUi.getState().setReviewOpen(toggled(reviewOpen, key))}
                  question={question}
                  about={aboutOf(question)}
                  pack={severalPacks ? packOf(question.findings[0]!) : undefined}
                  quietAdvisory={quietAdvisory}
                  nameOf={nameOf}
                  inputs={questionInputs(question, model, packs, nameOf)}
                  marked={focus?.keys.includes(key) === true || words !== undefined || isBlockerMarked(key, 'open')}
                  markedRow={isBlockerMarked(key, 'open') ? blockerJump?.targetId : focus?.target}
                  revealReason={isBlockerMarked(key, 'open') ? blockerJump?.token : undefined}
                  account={words}
                  leave={leaveFrom(question)}
                  linkTo={linkTo}
                />
              )
            })}
          </ul>
        </section>
      ))}

      {scope === 'diagram' && <><TurnedOffQuestions /><OtherRecords /></>}
      {scope === 'diagram' && view === 'conceptual' && deploymentCards.length > 0 && (
        <DeploymentAssumptions
          count={deploymentCards.length}
          expanded={deploymentShown}
          cards={deploymentCards}
          model={model}
          packs={packs}
          severalPacks={severalPacks}
          quietAdvisory={quietAdvisory}
          reviewOpen={reviewOpen}
          focus={focus}
          nameOf={nameOf}
          aboutOf={aboutOf}
          packOf={packOf}
          wordsFor={(key) => wordsFor(key, 'open')}
          leaveFrom={leaveFrom}
          blockerMark={blockerJump?.section === 'open' ? blockerJump : undefined}
          linkTo={linkTo}
        />
      )}

      {scope === 'diagram' && system.children.length > 0 && <DiagramsInside links={system.children} open={(blockId) => void useDiagrams.getState().openFrom(blockId)} />}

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
                quietAdvisory={quietAdvisory}
                nameOf={nameOf}
                inputs={questionInputs(question, model, packs, nameOf)}
                answer={answerOf(question)}
                marked={wordsFor(presentationKey(question), 'answered') !== undefined || isBlockerMarked(presentationKey(question), 'answered')}
                markedRow={isBlockerMarked(presentationKey(question), 'answered') ? blockerJump?.targetId : undefined}
                revealReason={isBlockerMarked(presentationKey(question), 'answered') ? blockerJump?.token : undefined}
                account={wordsFor(presentationKey(question), 'answered')}
                leave={leaveFrom(question)}
                linkTo={linkTo}
              />
            ))}
          </ul>
        </section>
      )}

      {scope === 'diagram' && putAside.length > 0 && (
        <section className="review__aside" data-section="aside">
          <button type="button" className="link-button" aria-expanded={asideShown} onClick={toggleAside}>
            {asideShown ? 'Hide' : 'Show'} {asideCards.length} put aside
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
                  quietAdvisory={quietAdvisory}
                  nameOf={nameOf}
                  inputs={questionInputs(question, model, packs, nameOf)}
                  marked={wordsFor(presentationKey(question), 'aside') !== undefined || isBlockerMarked(presentationKey(question), 'aside')}
                  markedRow={isBlockerMarked(presentationKey(question), 'aside') ? blockerJump?.targetId : undefined}
                  revealReason={isBlockerMarked(presentationKey(question), 'aside') ? blockerJump?.token : undefined}
                  account={wordsFor(presentationKey(question), 'aside')}
                  leave={leaveFrom(question)}
                  linkTo={linkTo}
                />
              ))}
            </ul>
          )}
        </section>
      )}

      <ReviewLimits nodes={model.nodes} packs={packs} />
      <ReviewStats />
    </div>
  )
}
