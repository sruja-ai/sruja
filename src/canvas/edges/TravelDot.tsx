import { TRAVEL_MS } from '../../model/playback.ts'
import { TRAVEL_CURVES, curveKeys } from '../../model/scenarioTimeline.ts'
import type { LinkFlowEdge } from '../toFlow.ts'

// SVG time starts when the canvas opens. Start each newly mounted step on its own
// clock, without restarting it when the same step renders again.
function startMotion(motion: SVGAnimateMotionElement | null) {
  motion?.beginElement()
}

/** The editor and embedded player follow the same route, including replies, timeouts and retries. */
export function TravelDot({ going, d }: { going: NonNullable<NonNullable<LinkFlowEdge['data']>['going']>; d: string }) {
  const curve = TRAVEL_CURVES[going === 'back' ? 'back' : going]
  return (
    <circle className={going === 'back' ? 'link__dot link__dot--back' : 'link__dot'} r={5}>
      {/* The curve is the shared one in the timeline module, so what the export draws runs like this. */}
      <animateMotion
        ref={startMotion}
        begin="indefinite"
        dur={`${TRAVEL_MS / 1000}s`}
        repeatCount={curve.freeze ? 1 : 'indefinite'}
        path={d}
        {...(going === 'call' ? {} : { ...curveKeys(curve), calcMode: 'linear', ...(curve.freeze ? { fill: 'freeze' } : {}) })}
      />
    </circle>
  )
}
