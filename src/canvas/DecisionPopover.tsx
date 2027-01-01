import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, CheckCircle2, HelpCircle } from 'lucide-react'
import { bindingSentence, unknownReasonSentence } from '../io/decisionBindingSentences.ts'
import { safeHref } from '../model/about.ts'
import { readDecisionBindings } from '../model/decisionBindings.ts'
import { decisionCheckOf } from '../rules/decisionCheck.ts'
import { blockName } from '../rules/decisionBindingWords.ts'
import { presentationKey, questionsAbout } from '../rules/engine.ts'
import { ExploreAlternative } from '../panels/ExploreAlternative.tsx'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { useDecisionPopover } from './decisionPopoverState.ts'
import { conflictEndpointsText, decisionEdgeDetailOf, shortUnknownLabel } from './decisionEdgeStatus.ts'
import './decision-popover.css'

/** Places the popover centered below its marker (or above when near the bottom), clamped inside the canvas. */
function placeBeside(
  marker: { x: number; y: number; w: number; h: number },
  canvas: { w: number; h: number },
  size: { w: number; h: number },
): { x: number; y: number } {
  const edge = 8
  const gap = 6
  const maxX = Math.max(edge, canvas.w - edge - size.w)
  const x = Math.min(maxX, Math.max(edge, marker.x + marker.w / 2 - size.w / 2))
  const under = marker.y + marker.h + gap
  const y = under + size.h > canvas.h - edge ? Math.max(edge, marker.y - gap - size.h) : under
  return { x, y }
}

/** Measures an anchor element relative to the canvas surface. */
function markerBox(canvas: HTMLElement, anchor: Element): { x: number; y: number; w: number; h: number } | null {
  const c = canvas.getBoundingClientRect()
  const a = anchor.getBoundingClientRect()
  if (a.width === 0 && a.height === 0) return null
  return { x: a.left - c.left, y: a.top - c.top, w: a.width, h: a.height }
}

/*
 * Small explanation anchored to a connection when an engineer selects its quiet decision marker
 * (#1125). Shows the exact decision, why the team made it, and which endpoints conflict; offers
 * Explore alternative, View decision, and Keep drawing. Dismissal hides only the popover: it never
 * waives the decision, opens a blocking modal, or steals focus. Nothing here calls the network on
 * its own: Explore alternative (#1128) starts an Ask only on the person's press, and Edit the
 * drawing or Discard ends one only when the proposal on show came from an Ask started here.
 * Closing the explanation ends none.
 */

export function DecisionPopover({ getViewport = () => ({ x: 0, y: 0, zoom: 1 }) }: { getViewport?: () => { x: number; y: number; zoom: number } }) {
  const popover = useDecisionPopover((state) => state.popover)
  const model = useDiagram((state) => state.model)
  const packs = useDiagram((state) => state.packs)
  const findings = useDiagram((state) => state.findings)
  const box = useRef<HTMLDivElement>(null)
  const [exploringEdge, setExploringEdge] = useState<string | null>(null)
  const exploring = popover !== null && exploringEdge === popover.edgeId

  const detail = useMemo(() => {
    if (!popover) return null
    const check = decisionCheckOf(model, '', packs)
    return decisionEdgeDetailOf(model, popover.edgeId, check, packs)
  }, [model, packs, popover])

  // Clear stale popover state if the connection stops matching a decision (removed, reconnected, or unbound).
  useEffect(() => {
    if (popover && !detail) useDecisionPopover.getState().close(popover.edgeId)
  }, [popover, detail])

  // Escape closes only this active explanation popover; let newer dialogs, menus, listboxes, or editors keep their keys.
  useEffect(() => {
    if (!popover || !detail) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      const ui = useUi.getState()
      if (ui.overview || ui.contextMenu || ui.quickAdd || ui.exporting || ui.removing || ui.deleting || ui.detail || ui.renaming || ui.renamingEdge) return
      if (document.querySelector('[role="dialog"]:not(#decision-popover), [role="menu"], [role="listbox"]')) return
      const target = event.target instanceof Element ? event.target : null
      if (target?.closest('input, textarea, select, [contenteditable="true"]')) return
      event.stopPropagation()
      event.preventDefault()
      useDecisionPopover.getState().close(popover.edgeId)
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [popover, detail])

  const bindingsById = useMemo(() => {
    const map = new Map<string, ReturnType<typeof readDecisionBindings>['bindings'][number]>()
    for (const one of readDecisionBindings(model.decisionBindings).bindings) map.set(one.decisionId, one)
    return map
  }, [model.decisionBindings])

  useLayoutEffect(() => {
    const anchor = popover?.anchor
    const canvas = anchor?.closest<HTMLElement>('.canvas')
    const el = box.current
    if (!anchor || !canvas || !el || !anchor.isConnected) return
    const position = () => {
      if (!anchor.isConnected || el.querySelector('.proposal--canvas')) return
      const marker = markerBox(canvas, anchor)
      if (!marker) return
      const { x, y } = placeBeside(marker, { w: canvas.clientWidth, h: canvas.clientHeight }, { w: el.offsetWidth, h: el.offsetHeight })
      el.style.left = `${x}px`
      el.style.top = `${y}px`
      el.style.visibility = 'visible'
    }
    position()
    // Follow pans/zooms without importing @xyflow/react into this lazy chunk.
    const vp = canvas.querySelector('.react-flow__viewport')
    const observer = vp ? new MutationObserver(position) : null
    if (vp && observer) observer.observe(vp, { attributes: true, attributeFilter: ['style'] })
    // The explanation grows and shrinks with what is opened in it, as a proposal review does, so it is placed again
    // whenever its own size changes, or a tall review would hang past the edge of the canvas.
    const size = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(position)
    size?.observe(el)
    window.addEventListener('resize', position)
    return () => {
      observer?.disconnect()
      size?.disconnect()
      window.removeEventListener('resize', position)
    }
  }, [popover, detail, exploring])

  if (!popover || !detail) return null
  const primaryDecisionId = detail.violations[0]?.decisionId ?? detail.unknowns[0]?.decisionId ?? detail.allowedDecisionIds[0]

  const viewDecision = (decisionId: string) => {
    const target = model.decisions?.find((one) => one.id === decisionId)?.target
    const ui = useUi.getState()
    const currentEdge = model.edges.find((one) => one.id === detail.edgeId)
    if (currentEdge) {
      const vp = getViewport()
      useDecisionPopover.getState().setReturn({ edgeId: detail.edgeId, from: currentEdge.from, to: currentEdge.to, viewport: { x: vp.x, y: vp.y, zoom: vp.zoom } })
    }
    useDecisionPopover.getState().close(detail.edgeId)
    if (target !== undefined && model.nodes.some((one) => one.id === target)) {
      ui.select({ nodes: [target] }, { fromReview: true })
    } else if (target !== undefined && model.edges.some((one) => one.id === target)) {
      ui.select({ edges: [target] }, { fromReview: true })
    } else {
      ui.select({}, { fromReview: true })
    }
    // Always open Properties explicitly so automatic desktop panels stay open for diagram decisions too.
    useUi.setState({ panelOpen: true, tab: 'properties', panelsChosen: { ...ui.panelsChosen, panel: true } })
  }

  const openInProperties = () => {
    const ui = useUi.getState()
    useDecisionPopover.getState().close(detail.edgeId)
    ui.select({ edges: [detail.edgeId] })
    useUi.setState({ panelOpen: true, tab: 'properties' })
  }

  const showInReview = () => {
    const ui = useUi.getState()
    const keys = questionsAbout(findings, detail.edgeId).map(presentationKey)
    useDecisionPopover.getState().close(detail.edgeId)
    ui.showQuestions({ edge: detail.edgeId }, keys, false)
  }

  const dismiss = () => {
    useDecisionPopover.getState().close(detail.edgeId)
  }

  const Icon = detail.kind === 'violated' ? AlertTriangle : detail.kind === 'unknown' ? HelpCircle : CheckCircle2
  const firstItemCount = detail.violations.length + detail.unknowns.length

  return (
    <div
      id="decision-popover"
      ref={box}
      className="decision-popover"
      role="dialog"
      aria-modal="false"
      aria-label={detail.headline}
      style={{ visibility: 'hidden' }}
    >
      <p className={`decision-popover__status is-${detail.kind}`}>
        <Icon size={14} aria-hidden="true" />
        <span>{detail.headline}</span>
      </p>

      <ul className="decision-popover__list">
        {detail.violations.map((violation) => {
          const decision = model.decisions?.find((one) => one.id === violation.decisionId)
          const href = safeHref(decision?.link)
          return (
            <li key={`v-${violation.decisionId}-${violation.edgeId}`} className="decision-popover__item">
              <p className="decision-popover__statement">{decision?.statement ?? `Decision ${violation.decisionId}`}</p>
              <p className="decision-popover__endpoints">
                Conflict: {conflictEndpointsText(model, violation)} · permitted: {blockName(model, violation.serviceId)}
              </p>
              {decision?.context && <p className="decision-popover__meta">Why: {decision.context}</p>}
              {decision?.tradeoffs && <p className="decision-popover__meta">Trade-offs: {decision.tradeoffs}</p>}
              <div className="decision-popover__item-actions">
                {href && (
                  <a className="decisions__link" href={href} target="_blank" rel="noopener noreferrer">
                    Open ADR
                  </a>
                )}
                {firstItemCount > 1 && (
                  <button type="button" className="link-button" onClick={() => viewDecision(violation.decisionId)}>
                    View decision {violation.decisionId}
                  </button>
                )}
              </div>
            </li>
          )
        })}

        {detail.unknowns.map((unknown) => {
          const decision = model.decisions?.find((one) => one.id === unknown.decisionId)
          const href = safeHref(decision?.link)
          const edge = model.edges.find((one) => one.id === unknown.edgeId)
          return (
            <li key={`u-${unknown.decisionId}-${unknown.edgeId}-${unknown.reason}`} className="decision-popover__item">
              <p className="decision-popover__statement">
                {detail.kind === 'violated' ? `Unknown · ${shortUnknownLabel(unknown.reason)} — ` : ''}
                {decision?.statement ?? `Decision ${unknown.decisionId}`}
              </p>
              {edge && (
                <p className="decision-popover__endpoints">
                  Connection: {blockName(model, edge.from)} → {blockName(model, edge.to)}
                </p>
              )}
              <p className="decision-popover__meta">{unknownReasonSentence(unknown.reason)}</p>
              {decision?.context && <p className="decision-popover__meta">Why: {decision.context}</p>}
              <div className="decision-popover__item-actions">
                {href && (
                  <a className="decisions__link" href={href} target="_blank" rel="noopener noreferrer">
                    Open ADR
                  </a>
                )}
                {firstItemCount > 1 && (
                  <button type="button" className="link-button" onClick={() => viewDecision(unknown.decisionId)}>
                    View decision {unknown.decisionId}
                  </button>
                )}
              </div>
            </li>
          )
        })}

        {detail.kind === 'allowed' && detail.allowedDecisionIds.map((decisionId) => {
          const decision = model.decisions?.find((one) => one.id === decisionId)
          const binding = bindingsById.get(decisionId)
          const href = safeHref(decision?.link)
          return (
            <li key={`a-${decisionId}`} className="decision-popover__item">
              <p className="decision-popover__statement">{decision?.statement ?? `Decision ${decisionId}`}</p>
              {binding && <p className="decision-popover__meta">{bindingSentence(model, binding)}</p>}
              {decision?.context && <p className="decision-popover__meta">Why: {decision.context}</p>}
              {href && (
                <div className="decision-popover__item-actions">
                  <a className="decisions__link" href={href} target="_blank" rel="noopener noreferrer">
                    Open ADR
                  </a>
                </div>
              )}
            </li>
          )
        })}
      </ul>

      {detail.otherUnresolvedCount > 0 && (
        <p className="decision-popover__coverage">
          {detail.otherUnresolvedCount} other decision {detail.otherUnresolvedCount === 1 ? 'check' : 'checks'} in this drawing could not be settled.{' '}
          <button type="button" className="link-button" onClick={showInReview}>
            Open Review
          </button>
        </p>
      )}

      {exploring && (
        <div className="decision-popover__alt" role="region" aria-label="Explore alternative">
          <ExploreAlternative decisionId={primaryDecisionId ?? ''} connectionId={detail.edgeId} onEditRoute={openInProperties} onShowInReview={showInReview} />
        </div>
      )}

      <div className="decision-popover__actions">
        <button type="button" className="button" onClick={() => setExploringEdge(exploring ? null : detail.edgeId)}>
          Explore alternative
        </button>
        {primaryDecisionId !== undefined && (
          <button type="button" className="button" onClick={() => viewDecision(primaryDecisionId)}>
            View decision
          </button>
        )}
        <button type="button" className="button" onClick={dismiss}>
          Keep drawing
        </button>
      </div>
    </div>
  )
}
