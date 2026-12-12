import { BaseEdge, useViewportStore } from '@xyflow/react'
import type { EdgeProps } from '@xyflow/react'
import { useContext } from 'react'
import { WORDS } from '../routing.ts'
import type { LinkFlowEdge } from '../toFlow.ts'
import { LinkWords } from './linkWords.ts'

/**
 * A connection between two blocks. A synchronous call is a solid line; an asynchronous call is a
 * dashed line. The line of each is worked out for the whole diagram at once, and the words on it
 * sit over the line with the line cut away under them. A selected connection is drawn in the
 * accent colour over a soft halo, so it stands out from the rest. While a step of a flow plays,
 * the connections it travels along carry a dot and are lit.
 *
 * A connection with open questions about it carries how many, in a badge on its line where the
 * router found room beside its words, as a block carries them at its corner.
 */

/** How wide a connection is to the pointer, in pixels on screen. */
const PICK_PIXELS = 14

export function FlowEdge({ id, selected, data, markerStart, markerEnd }: EdgeProps<LinkFlowEdge>) {
  // How wide the picking line is drawn, in canvas units, so that it stays about PICK_PIXELS wide on
  // screen at any zoom. Rounded up to a whole unit, the edges redraw only when that number changes.
  const pickWidth = useViewportStore((state) => Math.ceil(PICK_PIXELS / state.transform[2]))
  const cut = useContext(LinkWords)
  // A connection whose block is missing, or has not been given a size yet, has no line to draw.
  if (!data?.route) return null
  const { d, label, lines, whole, badge } = data.route
  const questions = data.questions

  return (
    <>
      <g mask={cut === null ? undefined : `url(#${cut})`}>
        {selected && <path className="link__halo" d={d} />}
        <BaseEdge id={id} path={d} markerStart={markerStart} markerEnd={markerEnd} className={data.call === 'async' ? 'link link--async' : 'link link--sync'} />
        {/* A wide, invisible line over the path, so a pointer can pick the connection without landing exactly on a hairline. */}
        <path className="link__hit" d={d} style={{ strokeWidth: pickWidth }} />
        {/* A step of a flow sends a dot along this connection: filled on the way out, hollow on the way back. It follows the line
            itself, so it stays on course when the view moves. A reader who has asked for less motion sees the line lit instead. */}
        {data.going && (
          <circle className={data.going === 'back' ? 'link__dot link__dot--back' : 'link__dot'} r={5}>
            {/* Going back, the dot runs the line from its end to its start. */}
            <animateMotion dur="1.6s" repeatCount="indefinite" path={d} {...(data.going === 'back' ? { keyPoints: '1;0', keyTimes: '0;1', calcMode: 'linear' } : {})} />
          </circle>
        )}
      </g>
      {/* The words are drawn outside the cut, in the same layer as their line, so a selected line cannot cover them. */}
      {label && (
        <g className={['link__label', selected ? 'is-selected' : null, data.derived ? 'is-derived' : null].filter(Boolean).join(' ')} transform={`translate(${label.x + label.w / 2} ${label.y + label.h / 2})`}>
          {/* Where the lines do not say all of it, the whole of it is said while the words are hovered. It is the group's, since the box below is what takes the pointer. */}
          {!whole && <title>{data.label}</title>}
          {/* The box the words take up takes a click for them, and hands it on to the connection. */}
          <rect className="link__words" x={-label.w / 2} y={-label.h / 2} width={label.w} height={label.h} />
          <text textAnchor="middle" dominantBaseline="central">
            {lines.length === 1
              ? lines[0]
              : // One under the other, a line apart, the first lifted by half of what the others add, so that the words stay on the line.
                lines.map((line, at) => (
                  <tspan key={at} x={0} dy={at === 0 ? -((lines.length - 1) * WORDS.height) / 2 : WORDS.height}>
                    {line}
                  </tspan>
                ))}
          </text>
        </g>
      )}
      {/* The count of open questions. It takes a click and hands it on to the connection, as the words do. */}
      {questions && badge && (
        <g className={`link__badge is-${questions.severity}`} transform={`translate(${badge.x + badge.w / 2} ${badge.y + badge.h / 2})`}>
          <title>
            {questions.count} open {questions.count === 1 ? 'question' : 'questions'}
          </title>
          <circle className="link__badge-ring" r="11" />
          <circle className="link__badge-disc" r="9" />
          <text>{questions.count}</text>
        </g>
      )}
    </>
  )
}
