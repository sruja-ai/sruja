import { useReactFlow } from '@xyflow/react'
import { useEffect, useMemo } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import { GROUP_KIND_LABEL } from '../model/groups.ts'
import { LINE_MEANING, legendOf, OPENS_MEANING } from '../model/legend.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { behindLegend, whollyInView, withFootRoom } from './focus.ts'
import { BlockIcon, OpensIcon } from './icons.tsx'

/**
 * The key to the diagram, on the canvas: what each colour stands for, what the two kinds of line mean, which kinds of group
 * there are and what the mark on a corner means. It is worked out from what is in the diagram, as the key in an exported
 * picture is, so the two agree. Off until it is asked for from the status bar; then it stays, in a presentation too.
 */

export function LegendPanel() {
  const model = useDiagram((state) => state.model)
  const packs = useDiagram((state) => state.packs)
  const presenting = useUi((state) => state.presenting !== null)
  const legend = useMemo(() => legendOf(model, packs), [model, packs])
  const flow = useReactFlow()

  // When it appears, and when it comes back to its corner after a presentation, the view makes room for it: if the whole
  // diagram was on show and any of it is now behind the key, the view fits all of it again, without zooming in. A view
  // that was already looking at part of the diagram is left where it is.
  useEffect(() => {
    const ids = useDiagram.getState().model.nodes.map((node) => node.id)
    if (presenting || !whollyInView(flow, ids, 24) || behindLegend(flow, ids).length === 0) return
    void flow.fitView({ padding: withFootRoom(24), maxZoom: flow.getZoom(), duration: 350 })
  }, [flow, presenting])

  const lines = (['waits', 'sends'] as const).filter((kind) => legend[kind])
  if (legend.blocks.length === 0 && lines.length === 0 && legend.groups.length === 0 && !legend.opens) return null

  return (
    <aside className="legend" aria-label="Legend">
      {legend.blocks.length > 0 && (
        <Part title="Blocks">
          {legend.blocks.map((block) => (
            <li key={block.type} className="legend__item">
              <span className="legend__sample legend__swatch" style={block.colour ? ({ '--sample': block.colour } as CSSProperties) : undefined}>
                <BlockIcon icon={block.icon} size={14} />
              </span>
              {block.label}
            </li>
          ))}
        </Part>
      )}
      {lines.length > 0 && (
        <Part title="Lines">
          {lines.map((kind) => (
            <li key={kind} className="legend__item">
              <span className={kind === 'sends' ? 'legend__sample legend__line legend__line--dashed' : 'legend__sample legend__line'} />
              {LINE_MEANING[kind]}
            </li>
          ))}
        </Part>
      )}
      {legend.groups.length > 0 && (
        <Part title="Groups">
          {legend.groups.map((kind) => (
            <li key={kind} className="legend__item">
              <span
                className={`legend__sample legend__frame${kind === 'zone' ? ' legend__frame--dotted' : kind === 'network' || kind === 'generic' ? ' legend__frame--dashed' : ''}`}
                style={{ '--sample': `var(--group-${kind})` } as CSSProperties}
              />
              {GROUP_KIND_LABEL[kind]}
            </li>
          ))}
        </Part>
      )}
      {legend.opens && (
        <Part title="Marks">
          <li className="legend__item">
            <span className="legend__sample legend__mark">
              <OpensIcon />
            </span>
            {OPENS_MEANING}
          </li>
        </Part>
      )}
    </aside>
  )
}

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="legend__part">
      <h2 className="legend__title">{title}</h2>
      <ul className="legend__list">{children}</ul>
    </section>
  )
}
