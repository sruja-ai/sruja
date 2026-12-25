import { useLayoutEffect, useRef } from 'react'
import type { StoredDiagram } from '../io/storage.ts'
import { assessment } from '../model/concerns.ts'
import { decisionsAbout } from '../model/decisions.ts'
import { readExternalUrl } from '../model/externalLinks.ts'
import { flowsOf, stepsOf } from '../model/flows.ts'
import type { Step } from '../model/types.ts'
import { previewJourney } from '../state/diagramNav.ts'
import { useDiagrams } from '../state/diagrams.ts'
import type { OverviewTarget } from './systemOverview.ts'

/** Include only recorded visits to this diagram or block, even when another diagram reuses its ID. */
function relatedFlows(members: readonly StoredDiagram[], diagram: StoredDiagram, block?: string) {
  const edges = new Set(diagram.model.edges.filter(edge => edge.from === block || edge.to === block).map(edge => edge.id))
  return members.flatMap(home => {
    const visits = (step: Step): boolean => Boolean(
      ((step.diagram ?? home.id) === diagram.id && (!block || step.nodes?.includes(block) || step.failedNodes?.includes(block) || (step.edge && edges.has(step.edge))))
      || step.parallel?.some(visits),
    )
    return flowsOf(home.model).flatMap(flow => {
      const step = stepsOf(home.model, flow).find(visits)
      return step ? [{ home: home.id, flow, step }] : []
    })
  })
}

// Only the location travels with the overview visit. Never put evidence or impact text in history.
function rememberConcern(key: string) {
  try {
    history.replaceState({ ...history.state, expandedConcern: key }, '')
  } catch {
    // Browser history can be disabled. The target should still open.
  }
}

export function OverviewConcerns({ members, onOpen }: { members: readonly StoredDiagram[]; onOpen: (target: OverviewTarget) => void }) {
  const list = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    const key = history.state?.expandedConcern
    if (!key) return
    const match = Array.from(list.current?.querySelectorAll('details') ?? []).find(detail => detail.dataset.concern === key)
    if (match) {
      match.open = true
      match.querySelector('summary')?.focus()
    }
  }, [])
  const rows = members.flatMap(diagram => {
    const collect = (node?: StoredDiagram['model']['nodes'][number]) =>
      ((node ?? diagram.model).concerns ?? []).map((item, index) => ({ diagram, node, item, index }))
    return [...collect(), ...diagram.model.nodes.flatMap(node => node.concerns ? collect(node) : [])]
  })
  if (!rows.length) return null
  return (
    <section ref={list} className="overview__section overview__concerns" aria-label="Team concerns">
      <h3 className="overview__subheading">Team concerns</h3>
      <p className="overview__note">Recorded by the team. Evidence is marked stale after 90 days. No live checks run here.</p>
      {rows.map(({ diagram, node, item, index }) => {
        const key = JSON.stringify([diagram.id, node?.id, index])
        const source = readExternalUrl(item.source ?? '')
        const decisions = decisionsAbout(diagram.model, node?.id ?? 'diagram').filter(one => one.status === 'accepted')
        const flows = relatedFlows(members, diagram, node?.id)
        return (
          <details key={key} data-concern={key}>
            <summary>
              <strong>{item.category}</strong> · {item.status} · {item.impact}
              <span className="overview__note">{node?.name ?? diagram.name} · {assessment(item)}</span>
            </summary>
            <p>{item.owner ? 'Owner · ' + item.owner : 'No owner recorded'}</p>
            {decisions.map(decision => {
              const record = readExternalUrl(decision.link ?? '')
              const title = 'Decision · ' + decision.statement
              if (!decision.context && !decision.tradeoffs && !record.ok && !decision.date) return <p key={decision.id}>{title}</p>
              return (
                <details key={decision.id}>
                  <summary>{title}</summary>
                  {decision.date && <p>Decided {decision.date}</p>}
                  {decision.context && <p>{decision.context}</p>}
                  {decision.tradeoffs && <p>Trade-offs · {decision.tradeoffs}</p>}
                  {record.ok && <a href={record.url} target="_blank" rel="noopener noreferrer">Decision record · {record.host} (new tab)</a>}
                </details>
              )
            })}
            <div className="overview__owned-links">
              <button type="button" className="overview__hop-open" onClick={() => {
                rememberConcern(key)
                onOpen({ diagramId: diagram.id, blockId: node?.id })
              }}>
                Open {node?.name ?? diagram.name}
              </button>
              {flows.map(({ home, flow, step }) => (
                <button type="button" key={JSON.stringify([home, flow.id])} className="overview__hop-open" onClick={async () => {
                  rememberConcern(key)
                  await useDiagrams.getState().open(home)
                  previewJourney(home, flow.id, { stepId: step.id })
                }}>Flow · {flow.name}</button>
              ))}
              {source.ok && <a className="overview__hop-open" href={source.url} target="_blank" rel="noopener noreferrer">Evidence · {source.host} (new tab)</a>}
            </div>
          </details>
        )
      })}
    </section>
  )
}
