import { mergeFindings } from '../rules/engine.ts'
import { TriangleAlert } from 'lucide-react'
import { questionInputs } from '../packs/core/deployment.ts'
import type { Model } from '../model/types.ts'
import type { PackManifest } from '../packs/types.ts'
import { presentationKey } from '../rules/engine.ts'
import type { Question } from '../rules/engine.ts'
import { severityLabel } from '../rules/severity.ts'
import type { Finding, Severity } from '../rules/types.ts'
import { moveApart } from '../state/overlaps.ts'
import { useUi } from '../state/ui.ts'
import type { ReviewFocus } from '../state/ui.ts'
import type { ReturnAccount } from '../state/uiReview.ts'
import { FindingCard } from './FindingCard.tsx'
import { toggled } from './reviewWords.ts'

type JumpAction = { label: string; ariaLabel: string; onJump: () => void }

/** Announced review counts: open questions by severity, an action to jump to the first CI blocker, and unconfirmed values. */
export function ReviewSummary({
  summary,
  findings,
  deploymentCount,
  broken,
  toConfirm,
  blockerAction,
  confirmationAction,
}: {
  summary: string
  findings: readonly Finding[]
  deploymentCount: number
  broken: number
  toConfirm: number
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
        {broken > 0 && blockerAction ? (
          <button
            type="button"
            className="review__count review__blocker-jump is-high"
            aria-label={blockerAction.ariaLabel}
            onClick={blockerAction.onJump}
          >
            {blockerAction.label}
          </button>
        ) : broken > 0 ? (
          <span className="review__count is-high">
            {broken} {broken === 1 ? 'blocks' : 'block'} CI
          </span>
        ) : null}
        {confirmationAction ? (
          <button type="button" className="review__count review__confirm-jump"
            aria-label={confirmationAction.ariaLabel} onClick={confirmationAction.onJump}>
            {confirmationAction.label}
          </button>
        ) : toConfirm > 0 && <span className="review__count">{toConfirm} unverified · to confirm</span>}
        {/* An unconfirmed value blocks the CLI check too, so this is said only when there is neither. */}
        {broken + toConfirm === 0 && <span className="review__count">Nothing blocks CI</span>}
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
                />
              )
            })}
          </ul>
        </>
      )}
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
