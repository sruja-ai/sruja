import { mergeFindings } from '../rules/engine.ts'
import { TriangleAlert } from 'lucide-react'
import { questionInputs } from '../packs/core/deployment.ts'
import type { Model } from '../model/types.ts'
import type { PackManifest } from '../packs/types.ts'
import { presentationKey } from '../rules/engine.ts'
import type { Question } from '../rules/engine.ts'
import { severityLabel } from '../rules/severity.ts'
import type { Finding, Severity } from '../rules/types.ts'
import type { ChildQuestionLink } from '../io/systemReview.ts'
import { moveApart } from '../state/overlaps.ts'
import { useUi } from '../state/ui.ts'
import type { ReviewFocus } from '../state/ui.ts'
import type { ReturnAccount } from '../state/uiReview.ts'
import { FindingCard } from './FindingCard.tsx'
import { toggled } from './reviewWords.ts'
import type { LinkToFinding } from './useFindingLinks.ts'

type JumpAction = { label: string; ariaLabel: string; onJump: () => void }

function Jump({ action, kind }: { action: JumpAction; kind: string }) {
  return <button type="button" className={'review__count ' + kind} aria-label={action.ariaLabel} onClick={action.onJump}>{action.label}</button>
}

/** Announced review counts: open questions by severity, an action to jump to the first CI blocker, and unconfirmed values. */
export function ReviewSummary({
  summary,
  findings,
  deploymentCount,
  broken,
  toConfirm,
  unresolved,
  blockerAction,
  confirmationAction,
}: {
  summary: string
  findings: readonly Finding[]
  deploymentCount: number
  broken: number
  toConfirm: number
  /** The bound decisions that could not be checked, which block the CLI check as an invariant does. */
  unresolved: number
  blockerAction?: JumpAction
  confirmationAction?: JumpAction
}) {
  const counts = countBySeverity(findings)
  return (
    <div role="status" aria-live="polite">
      <p className="review__summary">
        <span>{summary}</span>
        <SeverityCount severity="high" count={counts.high} />
        <SeverityCount severity="warn" count={counts.warn} />
        <SeverityCount severity="info" count={counts.info} />
        {deploymentCount > 0 && (
          <span className="review__count review__count--grouped">
            {deploymentCount} about running it, grouped below
          </span>
        )}
        {blockerAction && <Jump action={blockerAction} kind="review__blocker-jump is-high" />}
        {confirmationAction && <Jump action={confirmationAction} kind="review__confirm-jump" />}
        {/* An unconfirmed value, or a bound decision that cannot be checked, blocks the CLI check too, so this is said only when there is neither. */}
        {broken + toConfirm + unresolved === 0 && <span className="review__count" title="Nothing blocks CI in the current diagram checks">No blockers in this diagram’s checks</span>}
      </p>
    </div>
  )
}

/** Collapsible section holding the questions about running the system, in the Design only view. */
export function DeploymentAssumptions({
  count,
  expanded,
  cards,
  model,
  packs,
  severalPacks,
  quietAdvisory,
  reviewOpen,
  focus,
  nameOf,
  aboutOf,
  packOf,
  wordsFor,
  leaveFrom,
  blockerMark,
  linkTo,
}: {
  count: number
  expanded: boolean
  cards: readonly Question[]
  model: Model
  packs: readonly PackManifest[]
  severalPacks: boolean
  quietAdvisory: boolean
  reviewOpen: readonly string[]
  focus: ReviewFocus | null
  nameOf: (id: string) => string
  aboutOf: (question: Question) => string
  packOf: (finding: Finding) => string
  wordsFor: (key: string) => ReturnAccount | undefined
  leaveFrom: (question: Question) => (finding: Finding) => void
  blockerMark?: { key: string; targetId: string; token: number }
  linkTo?: LinkToFinding
}) {
  return (
    <section className="review__aside review__deployment" aria-label="Questions about running it">
      <button
        type="button"
        className="link-button"
        aria-expanded={expanded}
        onClick={() => useUi.getState().setReviewDeploymentOpen(!expanded)}
      >
        {expanded ? 'Hide' : 'Show'} {count} {count === 1 ? 'question' : 'questions'} about running it
      </button>
      {expanded && (
        <>
          <p className="review__deployment-note">
            How many copies run, what is backed up, and who looks after it. A setting nobody gave is taken at its usual value until confirmed.
          </p>
          <ul className="review__list">
            {cards.map((question) => {
              const key = presentationKey(question)
              const words = wordsFor(key)
              const jumped = blockerMark?.key === key
              return (
                <FindingCard
                  key={key}
                  open={reviewOpen.includes(key)}
                  onToggle={() => useUi.getState().setReviewOpen(toggled(reviewOpen, key))}
                  question={question}
                  about={aboutOf(question)}
                  pack={severalPacks ? packOf(question.findings[0]!) : undefined}
                  quietAdvisory={quietAdvisory}
                  nameOf={nameOf}
                  inputs={questionInputs(question, model, packs, nameOf)}
                  marked={focus?.keys.includes(key) === true || words !== undefined || jumped}
                  markedRow={jumped ? blockerMark.targetId : focus?.target}
                  revealReason={jumped ? blockerMark.token : undefined}
                  account={words}
                  leave={leaveFrom(question)}
                  linkTo={linkTo}
                />
              )
            })}
          </ul>
        </>
      )}
    </section>
  )
}

/**
 * The children that ask something of their own, pointed at from here. These are derived, and asked by no rule: they never
 * count towards this diagram's questions, the totals, the dismissal records or the review statistics, or the child's
 * questions would be counted twice. Following one opens the child, the way zooming into its block does.
 */
export function DiagramsInside({ links, open }: { links: readonly ChildQuestionLink[]; open: (blockId: string) => void }) {
  return (
    <section className="review__aside" aria-label="Diagrams inside">
      <ul className="review__list">
        {links.map((link) => (
          <li key={link.diagramId} className="finding is-info">
            <button type="button" className="finding__main" aria-label={`Open ${link.name}`} onClick={() => open(link.blockId)}>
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
  )
}

/** Blocks that sit on top of each other, so part of them is hidden, with a way to find them and to move them apart. */
export function OverlapNote({ count, ids, fixable }: { count: number; ids: readonly string[]; fixable: boolean }) {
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
    <span className={`review__count is-${severity === 'high' ? 'advisory' : severity}`}>
      {count} {severityLabel(severity).toLowerCase()}
    </span>
  )
}

function countBySeverity(findings: readonly Finding[]) {
  const counts = { high: 0, warn: 0, info: 0 }
  for (const finding of mergeFindings(findings)) {
    if (finding.severity === 'high') counts.high += 1
    else if (finding.severity === 'warn') counts.warn += 1
    else counts.info += 1
  }
  return counts
}
