import { useMemo } from 'react'
import type { Translate } from '../i18n/catalog.ts'
import { useT } from '../i18n/useT.ts'
import { safeHref } from '../model/about.ts'
import { assessment } from '../model/concerns.ts'
import type { Model } from '../model/types.ts'
import { reviewBriefingOf } from '../model/reviewBriefing.ts'
import type { BriefingDecision } from '../model/reviewBriefing.ts'
import { mergeFindings, presentationKey } from '../rules/engine.ts'
import { previewJourney } from '../state/diagramNav.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { linkOriginOf } from '../state/teamLinks.ts'
import { teamOriginOf } from '../state/teamOrigin.ts'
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
function aboutOf(model: Model, target: string, t: Translate): string {
  const node = model.nodes.find((one) => one.id === target)
  if (node) return node.name
  const edge = model.edges.find((one) => one.id === target)
  if (edge) {
    const from = model.nodes.find((one) => one.id === edge.from)?.name ?? edge.from
    const to = model.nodes.find((one) => one.id === edge.to)?.name ?? edge.to
    return `${from} → ${to}`
  }
  if (target.includes(':')) return t('context.comment.question')
  return t('context.dangling', { name: target })
}

function TargetButton({ target, name }: { target: string; name: string }) {
  const t = useT()
  return (
    <button type="button" className="link-button" aria-label={t('context.action.open', { name })} onClick={() => jumpTo(target)}>
      {name}
    </button>
  )
}

function DecisionItem({ entry }: { entry: BriefingDecision }) {
  const t = useT()
  const { decision, targetName, supersedes } = entry
  const href = safeHref(decision.link)
  const targetWord = decision.target === 'diagram' ? t('context.decision.diagram') : targetName
  return (
    <li className="decisions__one">
      <p className="decisions__statement">
        {decision.statement}
        {decision.status === 'superseded' && <span className="decisions__status"> {t('context.decision.superseded')}</span>}
      </p>
      {targetWord !== null ? (
        <p className="decisions__words">
          {t('context.about')} <TargetButton target={decision.target} name={targetWord} />
        </p>
      ) : (
        <p className="decisions__words">{t('context.dangling', { name: decision.target })}</p>
      )}
      {decision.context && <p className="decisions__words">{t('context.decision.why', { text: decision.context })}</p>}
      {decision.tradeoffs && <p className="decisions__words">{t('context.decision.tradeoffs', { text: decision.tradeoffs })}</p>}
      {decision.date && <p className="decisions__words">{t('context.decision.date', { date: decision.date })}</p>}
      {href !== null && (
        <a className="decisions__link" href={href} target="_blank" rel="noopener noreferrer">
          {t('context.decision.adr')}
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
  const t = useT()
  const model = useDiagram((state) => state.model)
  const packs = useDiagram((state) => state.packs)
  const findings = useDiagram((state) => state.findings)
  const openId = useDiagrams((state) => state.id)
  // A diagram that arrived through a link — a team link's copy or the one published through it, or an ordinary share
  // link's import — carries only what sharing kept: the requirement excerpts stay in the source file.
  const fromShare = openId !== '' && (teamOriginOf(openId) !== null || linkOriginOf(openId))
  const briefing = useMemo(() => reviewBriefingOf(model, packs), [model, packs])
  const openQuestions = mergeFindings(findings).toSorted(
    (a, b) => SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity),
  )
  const high = openQuestions.filter((one) => one.severity === 'high').length
  const consider = openQuestions.filter((one) => one.severity === 'warn').length
  const info = openQuestions.filter((one) => one.severity === 'info').length
  const noOpen = openQuestions.length === 0 && briefing.unresolvedConcerns.length === 0 && briefing.comments.length === 0
  return (
    <div className="review-context">
      <FormSection title={t('context.heading.whatThisIs')}>
        {briefing.purpose !== undefined ? (
          <p className="decisions__statement">{briefing.purpose}</p>
        ) : (
          <p className="decisions__empty">{t('context.empty.purpose')}</p>
        )}
        {briefing.journeys.length > 0 && (
          <ul className="decisions">
            {briefing.journeys.map((journey) =>
              journey.flowName !== null ? (
                <li key={journey.flowId} className="decisions__one">
                  <button type="button" className="link-button" aria-label={t('context.action.play', { name: journey.label })}
                    onClick={() => previewJourney(useDiagrams.getState().id, journey.flowId)}>
                    {journey.label}
                  </button>
                </li>
              ) : (
                <li key={journey.flowId} className="decisions__one">
                  <p className="decisions__words">{t('context.journey.missing', { name: journey.label })}</p>
                </li>
              ),
            )}
          </ul>
        )}
        <p className="decisions__words">{briefing.freshness.length > 0 ? briefing.freshness.join(' · ') : t('context.neverReviewed')}</p>
      </FormSection>

      <FormSection title={t('context.heading.requirements')}>
        {fromShare && <p className="decisions__words">{t('context.shared.excerptsLeftOut')}</p>}
        {briefing.requirements.length === 0 ? (
          fromShare ? null : <p className="decisions__empty">{t('context.empty.requirements')}</p>
        ) : (
          <ul className="decisions">
            {briefing.requirements.map((excerpt) => {
              const href = safeHref(excerpt.sourceUrl)
              return (
                <li key={excerpt.id} className="decisions__one">
                  <p className="decisions__statement">{excerpt.text}</p>
                  {excerpt.sourceUrl === undefined && excerpt.sourceLabel === undefined ? (
                    <p className="decisions__words">
                      {excerpt.copiedAt !== undefined
                        ? t('context.requirement.noSourceCopied', { date: excerpt.copiedAt })
                        : t('context.requirement.noSource')}
                    </p>
                  ) : (
                    <p className="decisions__words">
                      {t('context.requirement.from')}{' '}
                      {href !== null ? (
                        <a className="decisions__link" href={href} target="_blank" rel="noopener noreferrer">
                          {excerpt.sourceLabel ?? t('context.requirement.sourceFallback')}
                          <span className="visually-hidden">{t('context.requirement.newTab')}</span>
                        </a>
                      ) : (
                        excerpt.sourceLabel ?? t('context.requirement.sourceFallback')
                      )}
                      {' · '}
                      {excerpt.copiedAt !== undefined
                        ? t('context.requirement.copied', { date: excerpt.copiedAt })
                        : t('context.requirement.noRevision')}
                    </p>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </FormSection>

      <FormSection title={t('context.heading.settled')}>
        <h4 className="decisions__words">{t('context.settled.decisions')}</h4>
        {briefing.decisions.length === 0 ? (
          <p className="decisions__empty">{t('context.empty.decisions')}</p>
        ) : (
          <ul className="decisions">
            {briefing.decisions.map((entry) => (
              <DecisionItem key={entry.decision.id} entry={entry} />
            ))}
          </ul>
        )}
        <h4 className="decisions__words">{t('context.settled.putAside')}</h4>
        {briefing.putAside.length === 0 ? (
          <p className="decisions__empty">{t('context.empty.putAside')}</p>
        ) : (
          <ul className="decisions">
            {briefing.putAside.map((entry) => (
              <li key={entry.key} className="decisions__one">
                {entry.targetName !== null ? (
                  <p className="decisions__words">
                    {t('context.about')} <TargetButton target={entry.target} name={entry.targetName} />
                  </p>
                ) : (
                  <p className="decisions__words">{t('context.dangling', { name: entry.target })}</p>
                )}
                <p className="decisions__statement">{entry.note ?? t('context.putAside.noReason')}</p>
              </li>
            ))}
          </ul>
        )}
      </FormSection>

      <FormSection title={t('context.heading.open')}>
        {noOpen && <p className="decisions__empty">{t('context.empty.open')}</p>}
        {openQuestions.length > 0 && (
          <>
            <p className="decisions__words">{t('context.open.count', { count: openQuestions.length, high, consider, info })}</p>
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
              {t('context.open.openReview')}
            </button>
          </>
        )}
        {briefing.unresolvedConcerns.length > 0 && (
          <>
            <h4 className="decisions__words">{t('context.open.concerns')}</h4>
            <ul className="decisions">
              {briefing.unresolvedConcerns.map((concern, index) => (
                <li key={index} className="decisions__one">
                  <p className="decisions__statement">{concern.impact}</p>
                  <p className="decisions__words">{concern.category} · {concern.status} · {assessment(concern)}</p>
                  {concern.owner && <p className="decisions__words">{t('context.concern.owner', { owner: concern.owner })}</p>}
                </li>
              ))}
            </ul>
          </>
        )}
        {briefing.comments.length > 0 && (
          <>
            <h4 className="decisions__words">{t('context.open.discussion')}</h4>
            <ul className="decisions">
              {briefing.comments.map((comment) => (
                <li key={comment.id} className="decisions__one">
                  <p className="decisions__statement">{comment.text}</p>
                  <p className="decisions__words">
                    {t('context.comment.line', { author: comment.author, at: comment.at, target: aboutOf(model, comment.target, t) })}
                  </p>
                </li>
              ))}
            </ul>
          </>
        )}
      </FormSection>

      <FormSection title={t('context.heading.behavior')}>
        {briefing.flows.length === 0 ? (
          <p className="decisions__empty">{t('context.empty.flows')}</p>
        ) : (
          <ul className="decisions">
            {briefing.flows.map((flow) => (
              <li key={flow.id} className="decisions__one">
                <button type="button" className="link-button" aria-label={t('context.action.play', { name: flow.name })}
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
