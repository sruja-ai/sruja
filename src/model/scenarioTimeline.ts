import { stepsOf } from './flows.ts'
import { homeFrameOf, spotOf, stepHoldMs, TRAVEL_MS } from './playback.ts'
import type { Frame, Spot, Travel } from './playback.ts'
import type { Flow, Model } from './types.ts'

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

/** How long a step holds and how long the whole clip may run, as the player or the export sets them. */
export type TimelineOptions = { floorMs: number; maxMs: number; finalHoldMs: number }

/** One step laid on the timeline's clock: what plays, when it starts, how long it holds, and how many of its parts play in another diagram. */
export type TimelineStep = { index: number; frame: Frame; spot: Spot; startMs: number; holdMs: number; elsewhere: number }

/** A whole scenario on one clock: the steps kept, how long the clip runs, and how many steps a cap trimmed away. */
export type ScenarioTimeline = { totalMs: number; steps: TimelineStep[]; trimmed: { kept: number; total: number } | null; elsewhere: number }

/** The most an exported clip runs, the final hold included: a longer scenario is trimmed to its first steps. */
export const EXPORT_MAX_MS = 60000

/**
 * Lays a scenario's steps on one clock, so the embedded player and the exports time it the same
 * way. Each step resolves against the home diagram and holds `stepHoldMs` within the caller's
 * floor. Steps are kept as a prefix while the clock, the step and the final hold still fit in
 * `maxMs`, so the last kept step holds for its full time; a scenario that does not fit is trimmed
 * to the steps kept, and `trimmed` says how many of how many play. The whole clip, final hold
 * included, never runs past `maxMs`. `elsewhere` counts the parts of
 * the kept steps that play in another diagram.
 */
export function timelineOf(model: Model, homeId: string, flow: Flow, options: TimelineOptions): ScenarioTimeline {
  const steps = stepsOf(model, flow)
  const kept: TimelineStep[] = []
  let sumMs = 0
  let elsewhere = 0
  for (let index = 0; index < steps.length; index++) {
    const { frame, elsewhere: away } = homeFrameOf(model, homeId, steps[index]!, index)
    const holdMs = stepHoldMs(frame, options.floorMs)
    if (sumMs + holdMs + options.finalHoldMs > options.maxMs) break
    kept.push({ index, frame, spot: spotOf(model, frame), startMs: sumMs, holdMs, elsewhere: away })
    sumMs += holdMs
    elsewhere += away
  }
  return {
    totalMs: Math.min(sumMs + options.finalHoldMs, options.maxMs),
    steps: kept,
    trimmed: kept.length < steps.length ? { kept: kept.length, total: steps.length } : null,
    elsewhere,
  }
}

/** Measure the entire brief before applying the download limit. */
export function briefTimeline(model: Model, flow: Flow): ScenarioTimeline {
  return timelineOf(model, '', flow, { floorMs: PLAYER_HOLD_FLOOR_MS, maxMs: Infinity, finalHoldMs: 0 })
}
