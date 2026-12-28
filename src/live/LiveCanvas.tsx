import { BaseEdge, Handle, Position, type EdgeProps, type NodeProps } from '@xyflow/react'
import { createContext, useContext, useMemo, type ReactNode, type CSSProperties } from 'react'
import { TravelDot } from '../canvas/edges/TravelDot.tsx'
import { LinkWords } from '../canvas/edges/linkWords.ts'
import { BlockIcon } from '../canvas/icons.tsx'
import { BlockOutline } from '../canvas/nodes/BlockOutline.tsx'
import { WORDS } from '../canvas/routing.ts'
import type { DiagramFlowNode, LinkFlowEdge } from '../canvas/toFlow.ts'
import { blockCaption } from '../model/blockCaption.ts'
import { blockLines } from '../model/blockText.ts'
import { groupKind, GROUP_KIND_LABEL, storedOf } from '../model/groups.ts'
import type { Model, ModelNode } from '../model/types.ts'
import { packsOfModel } from '../packs/appRegistry.ts'
import { iconOf, isKindOf, paletteEntry } from '../packs/resolve.ts'

// The editor's interactive renderers read and change the open diagram. These use
// the same geometry, typography and icons with the reader's temporary model only.
const LiveContext = createContext<{
  model: Model
  blocks: Map<string, ModelNode>
  packs: ReturnType<typeof packsOfModel>
} | null>(null)

export function LiveCanvas({ model, packs, children }: { model: Model; packs: ReturnType<typeof packsOfModel>; children: ReactNode }) {
  const context = useMemo(() => ({ model, packs, blocks: new Map(model.nodes.map(node => [node.id, node])) }), [model, packs])
  return <LiveContext.Provider value={context}>{children}</LiveContext.Provider>
}

export function LiveNode({ id, selected, data, type }: NodeProps<DiagramFlowNode>) {
  const context = useContext(LiveContext)
  const node = context?.blocks.get(id)
  if (!context || !node) return null
  const { packs, model } = context
  const box = storedOf(model, id)
  const shape = data.shape ?? 'card'
  const style = { '--block': paletteEntry(packs, node.type)?.colour ?? 'var(--ink-400)' } as CSSProperties
  const handles = <>
    <Handle type="target" position={Position.Left} />
    <Handle type="source" position={Position.Right} />
  </>
  const mark = selected ? ' is-selected' : ''
  if (type === 'group') {
    const kind = groupKind(node)
    return <div className={'group group--' + kind + mark}>
      {handles}
      <div className="group__title">
        <span className="group__name">{node.name}</span>
        <span className="group__kind">{GROUP_KIND_LABEL[kind]}</span>
      </div>
    </div>
  }
  if (type === 'note') return <div className="note" style={style}>{handles}<span className="note__lines">{node.name}</span></div>
  const caption = blockCaption(packs, node, box, shape)
  const lines = blockLines(node.name, caption.text, box.w, shape)
  const questions = data.questions
  return <div className={'block' + mark + (isKindOf(packs, node.type, 'externalSystem') ? ' block--external' : '') + (shape === 'card' ? '' : ' block--shaped block--' + shape)} style={style}>
    {handles}
    {shape !== 'card' && <BlockOutline shape={shape} {...box} />}
    <span className="block__icon"><BlockIcon icon={iconOf(packs, node.type)} /></span>
    <span className="block__text">
      <span className="block__name">{lines.name.map((line, i) => <span className="block__line" key={i}>{line}</span>)}</span>
      {caption.lines.length > 0 && <span className="block__summary">
        {caption.lines.map((line, i) => <span className="block__line" key={i}>{line}</span>)}
      </span>}
    </span>
    {questions && <span className={'block__badge is-' + questions.severity}>{questions.count}</span>}
  </div>
}

export function LiveEdge({ data, markerEnd, markerStart, selected }: EdgeProps<LinkFlowEdge>) {
  const cut = useContext(LinkWords)
  if (!data?.route) return null
  const { questions } = data
  const { d, label, lines, badge } = data.route
  return <>
    <g mask={cut ? `url(#${cut})` : undefined}>
      {selected && <path className="link__halo" d={d} />}
      <BaseEdge path={d} markerStart={markerStart} markerEnd={markerEnd} className={'link link--' + data.call} interactionWidth={24} />
      {data.going && data.playKey && <TravelDot key={data.playKey} going={data.going} d={d} />}
    </g>
    {label && <g className={'link__label' + (data.derived ? ' is-derived' : '')}
      transform={`translate(${label.x + label.w / 2} ${label.y + label.h / 2})`}>
      <rect className="link__words" x={-label.w / 2} y={-label.h / 2} width={label.w} height={label.h} />
      <text textAnchor="middle" dominantBaseline="central">
        {lines.map((line, i) => <tspan key={i} x={0} dy={i === 0 ? -(lines.length - 1) * WORDS.height / 2 : WORDS.height}>{line}</tspan>)}
      </text>
    </g>}
    {questions && badge && <g className={'link__badge is-' + questions.severity}
      transform={`translate(${badge.x + badge.w / 2} ${badge.y + badge.h / 2})`}>
      <circle className="link__badge-ring" r="11" />
      <circle className="link__badge-disc" r="9" />
      <text>{questions.count}</text>
    </g>}
  </>
}
