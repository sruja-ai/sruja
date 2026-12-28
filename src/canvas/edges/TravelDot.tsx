import { TRAVEL_MS } from '../../model/playback.ts'
import type { LinkFlowEdge } from '../toFlow.ts'

// SVG time starts when the canvas opens. Start each newly mounted step on its own
// clock, without restarting it when the same step renders again.
function startMotion(motion: SVGAnimateMotionElement | null) {
  motion?.beginElement()
}

/** The editor and embedded player follow the same route, including replies, timeouts and retries. */
export function TravelDot({ going, d }: { going: NonNullable<NonNullable<LinkFlowEdge['data']>['going']>; d: string }) {
  return (
    <circle className={going === 'back' ? 'link__dot link__dot--back' : 'link__dot'} r={5}>
      {/* Going back, the dot runs the line from its end to its start. A step that times out stops part of the way along, with
          its clock filling beside the words. Trying again, the dot goes out, comes back a little, and goes once more. A step
          that turns back at a breaker goes out and is sent back at once, with the break marked beside the words. */}
      <animateMotion
        ref={startMotion}
        begin="indefinite"
        dur={`${TRAVEL_MS / 1000}s`}
        repeatCount={going === 'timeout' ? 1 : 'indefinite'}
        path={d}
        {...(going === 'timeout' ? { keyPoints: '0;0.62', keyTimes: '0;1', calcMode: 'linear', fill: 'freeze' } : {})}
        {...(going === 'back' ? { keyPoints: '1;0', keyTimes: '0;1', calcMode: 'linear' } : {})}
        {...(going === 'retry' ? { keyPoints: '0;1;0.85;1', keyTimes: '0;0.55;0.7;1', calcMode: 'linear' } : {})}
        {...(going === 'breaker' ? { keyPoints: '0;0.62;0.62;0', keyTimes: '0;0.45;0.55;1', calcMode: 'linear' } : {})}
      />
    </circle>
  )
}
