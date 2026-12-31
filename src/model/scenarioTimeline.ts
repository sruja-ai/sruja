import { TRAVEL_MS } from './playback.ts'
import type { Travel } from './playback.ts'

/*
 * One shared table for how a dot travels along a connection and how long a step holds, so the
 * canvas dot, the embedded player and the SVG export all read the same numbers.
 */

/** The kinds of step that move a dot, without the way back a response takes. */
export type TravelKind = Travel['kind']

/** A dot's run along a connection: where it sits at each key time of the run, and whether it stops at the end. */
export type TravelCurve = { points: readonly (readonly [at: number, fraction: number])[]; freeze: boolean }

/**
 * How a dot travels for each kind of step: a call goes there and back (`back` runs the same line the
 * other way), a timeout stops with its clock filling, a retry goes out, comes back a little and goes
 * again, and a breaker turns back at once.
 */
export const TRAVEL_CURVES: Record<TravelKind | 'back', TravelCurve> = {
  call: { points: [[0, 0], [1, 1]], freeze: false },
  back: { points: [[0, 1], [1, 0]], freeze: false },
  timeout: { points: [[0, 0], [1, 0.62]], freeze: true },
  retry: { points: [[0, 0], [0.55, 1], [0.7, 0.85], [1, 1]], freeze: false },
  breaker: { points: [[0, 0], [0.45, 0.62], [0.55, 0.62], [1, 0]], freeze: false },
}

/** The least a step of the embedded player stays on screen, so a dot's run is not cut short by a short caption. */
export const PLAYER_HOLD_FLOOR_MS = 3000

/** Writes a curve as the key frames an SVG animation reads: where the dot is, and when it is there. */
export function curveKeys(curve: TravelCurve): { keyPoints: string; keyTimes: string } {
  return {
    keyPoints: curve.points.map(([, fraction]) => `${fraction}`).join(';'),
    keyTimes: curve.points.map(([at]) => `${at}`).join(';'),
  }
}

/**
 * Where a dot is along its connection `elapsedMs` into a step, as a fraction of the run: `0` at the
 * curve's start, `1` at its end. A curve that does not freeze repeats every `TRAVEL_MS`, so at the
 * boundary one run hands back to the start of the next; a frozen one stops at its end.
 */
export function dotProgressAt(travel: { kind: TravelKind; back: boolean }, elapsedMs: number): number {
  const curve = travel.back ? TRAVEL_CURVES.back : TRAVEL_CURVES[travel.kind]
  const u = elapsedMs / TRAVEL_MS
  return atFraction(curve, curve.freeze ? Math.min(u, 1) : u % 1)
}

/** Reads a curve at one position in its run: the straight line between its two nearest key frames. */
function atFraction(curve: TravelCurve, u: number): number {
  for (let i = 1; i < curve.points.length; i++) {
    const [start, startFraction] = curve.points[i - 1]!
    const [end, endFraction] = curve.points[i]!
    if (u > end) continue
    const through = (u - start) / (end - start)
    return startFraction + (endFraction - startFraction) * through
  }
  return curve.points[curve.points.length - 1]![1]
}
