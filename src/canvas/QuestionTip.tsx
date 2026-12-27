import { designFindings } from './designFindings.ts'
import { useInternalNode, useViewport } from '@xyflow/react'
import { useLayoutEffect, useMemo, useRef } from 'react'
import { severityLabel } from '../rules/severity.ts'
import { presentationKey, questionsAbout } from '../rules/engine.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { beside } from './focus.ts'
import { boxOnCanvas } from './overlays.ts'

/** How many questions the list names before it counts the rest. */
const LISTED_MOST = 4

/**
 * The questions a badge on the canvas stands for, listed beside it while the pointer rests on the badge or the keys
 * hold it: what the badge counts, said. The most serious come first, four are named and the rest are counted. The list
 * is drawn over the canvas in the size it is read at, whatever the zoom, and follows its badge. Nothing in it takes
 * the pointer: a badge takes a press on to the review, where its cards are (focus.ts).
 */
export function QuestionTip() {
  const tip = useUi((state) => state.questionTip)
  const findings = useDiagram((state) => state.findings)
  const listed = useMemo(() => (tip ? questionsAbout(designFindings(findings), tip.target) : []), [findings, tip])
  // Read so that the list is drawn again wherever the view or its block goes, and so set in its place again.
  const viewport = useViewport()
  const standing = useInternalNode(tip?.target ?? '')?.internals.positionAbsolute
  const box = useRef<HTMLDivElement>(null)

  // Set in its place after each drawing of it, before anything is painted. The styles leave it out of sight until then,
  // so it is never seen standing where the page first put it.
  useLayoutEffect(() => {
    const anchor = tip?.anchor
    const canvas = anchor?.closest<HTMLElement>('.canvas')
    const list = box.current
    if (!anchor || !canvas || !list) return
    const badge = boxOnCanvas(canvas, anchor)
    if (!badge) return
    const { x, y } = beside(badge, { w: canvas.clientWidth, h: canvas.clientHeight }, { w: list.offsetWidth, h: list.offsetHeight })
    list.style.left = `${x}px`
    list.style.top = `${y}px`
    list.style.visibility = 'visible'
  }, [tip, listed, viewport, standing])

  // The badge can be gone from the page while the pointer rests on it, as when another diagram is opened. Nothing is left to list.
  if (!tip || !tip.anchor.isConnected || listed.length === 0) return null
  const shown = listed.slice(0, LISTED_MOST)
  const rest = listed.length - shown.length

  return (
    <div className="question-tip" role="tooltip" id="question-tip" ref={box}>
      <p className="question-tip__head">
        {listed.length} open {listed.length === 1 ? 'question' : 'questions'}
      </p>
      <ul className="question-tip__list">
        {shown.map((question) => (
          <li key={presentationKey(question)} className={`question-tip__item is-${question.severity}${question.kind === 'invariant' ? ' is-blocking' : ''}`}>
            <span className="question-tip__severity">{severityLabel(question.severity)}</span>
            <span className="question-tip__question">{question.question}</span>
          </li>
        ))}
      </ul>
      {rest > 0 && (
        <p className="question-tip__more">
          +{rest} more
        </p>
      )}
    </div>
  )
}
