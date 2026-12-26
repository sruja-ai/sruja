import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { usePhoneWindow } from '../state/layout.ts'
import { Dialog } from './Dialog.tsx'
import { contextCardsOf } from './contextCardsOf.ts'
import type { ContextRelation, OverviewTarget, SystemContext } from './systemOverview.ts'

/** Route exceptional hops outside the cards. Keep the endpoints in text at every width. */
function GutterLines({ edges }: { edges: ContextRelation[] }) {
  const svg = useRef<SVGSVGElement>(null)
  const [paths, setPaths] = useState<string[]>([])
  useLayoutEffect(() => {
    const root = svg.current?.parentElement
    if (!root || !edges.length) return
    const nodes = new Map(Array.from(root.querySelectorAll<HTMLElement>('[data-participant]'), el => [el.dataset.participant, el]))
    const measure = () => {
      const frame = root.getBoundingClientRect()
      const point = (card: HTMLElement) => {
        const box = card.getBoundingClientRect()
        const sign = box.left - frame.left < frame.width / 2 ? 1 : -1
        const x = (sign > 0 ? box.right : box.left) - frame.left
        return { x, y: box.top - frame.top + box.height / 2, sign }
      }
      setPaths(edges.flatMap((edge, index) => {
        const source = nodes.get(edge.from)
        const target = nodes.get(edge.to)
        if (!source || !target) return []
        const a = point(source)
        const b = point(target)
        const lane = 7 + index % 3 * 3
        const across = a.sign === b.sign ? '' : ' V' + lane + ' H' + (b.x + b.sign * lane)
        return ['M' + a.x + ' ' + a.y + ' h' + a.sign * lane + across + ' V' + b.y + ' H' + b.x]
      }))
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(root)
    nodes.forEach(node => observer.observe(node))
    return () => observer.disconnect()
  }, [edges])
  return <svg ref={svg} aria-hidden="true" className="context-cards__lines" width="100%" height="100%">
    {paths.map((path, index) => <path key={index} d={path} />)}
  </svg>
}

export function ContextCards({ context, onOpen, expand }: {
  context: SystemContext
  onOpen: (target: OverviewTarget) => void
  expand: () => void
}) {
  const phone = usePhoneWindow()
  const [selected, select] = useState<string | null>(null)
  const { groups, gutters } = useMemo(() => contextCardsOf(context), [context])
  return (
    <div className="context-cards" onKeyDown={event => {
      if (event.key === 'Escape' && selected && !phone) {
        event.preventDefault()
        event.currentTarget.querySelector<HTMLElement>('[aria-expanded="true"]')?.focus()
        select(null)
      }
    }}>
      {!phone && gutters.length > 0 && <GutterLines edges={gutters} />}
      {groups.map(({ title, cards, more }) => (
        <section className="context-cards__group" key={title} aria-label={title}>
          <h4>{title}</h4>
          {cards.length === 0 && <span>No participants recorded</span>}
          {cards.map(({ one, routes }) => {
            const active = selected === one.id
            const target = one.target
            const details = active && (
              <div className="context-cards__details">
                {routes.length === 0 && <span>No connections shown</span>}
                {routes.map(route => <div key={route.id}><strong>{route.endpoint}</strong> {route.phrase}</div>)}
                {target && <button type="button" className="overview__unfold" onClick={() => onOpen(target)}>Open in diagram</button>}
              </div>
            )
            return <div key={one.id}>
              <button type="button" className="context-cards__card" data-participant={one.id} aria-expanded={active}
                aria-haspopup={phone ? 'dialog' : undefined} onClick={() => select(active ? null : one.id)}>
                <strong>{one.name}</strong>
                {one.role === 'system'
                  ? <span>{routes.length === 1 ? '1 connection' : routes.length + ' connections'}</span>
                  : routes.length === 0 ? <span>No connections shown</span>
                    : routes.map(route => <span key={route.id}>{route.summary}</span>)}
              </button>
              {active && phone ? <Dialog title={one.name} onClose={() => select(null)}>{details}</Dialog> : details}
            </div>
          })}
          {more > 0 && <button type="button" className="overview__unfold" onClick={expand}>{more} more</button>}
        </section>
      ))}
    </div>
  )
}
