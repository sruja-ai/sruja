import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { TravelDot } from '../canvas/edges/TravelDot.tsx'
import { edge, model, node } from '../testing/fixtures.ts'
import { homeFrameOf, spotOf, stepHoldMs } from './playback.ts'
import { PLAYER_HOLD_FLOOR_MS, TRAVEL_CURVES, curveKeys, dotProgressAt, timelineOf } from './scenarioTimeline.ts'
import type { Flow, Step } from './types.ts'

const dot = (going: 'back' | 'call' | 'timeout' | 'retry' | 'breaker') =>
  renderToStaticMarkup(createElement(TravelDot, { going, d: 'M0 0L10 10' }))

describe('dotProgressAt', () => {
  it('wraps a call at its repeat boundary into the start of the next run', () => {
    // The remainders of a repeating run are not bit-exact, hence the tolerance.
    expect(dotProgressAt({ kind: 'call', back: false }, 1599)).toBeCloseTo(0.999375, 9)
    expect(dotProgressAt({ kind: 'call', back: false }, 1600)).toBe(0)
    expect(dotProgressAt({ kind: 'call', back: false }, 1601)).toBeCloseTo(0.000625, 9)
  })

  it('freezes a timeout at its clock fill however long the step is held', () => {
    expect(dotProgressAt({ kind: 'timeout', back: false }, 1600)).toBe(0.62)
    expect(dotProgressAt({ kind: 'timeout', back: false }, 9000)).toBe(0.62)
  })

  it('runs a reply from the far end, and hands back to the start when the run ends', () => {
    expect(dotProgressAt({ kind: 'call', back: true }, 800)).toBe(0.5)
    expect(dotProgressAt({ kind: 'call', back: true }, 1600)).toBe(1)
  })

  it('holds a retry at full reach at its first key time, and a breaker at the break before it turns back', () => {
    expect(dotProgressAt({ kind: 'retry', back: false }, 0.55 * 1600)).toBe(1)
    expect(dotProgressAt({ kind: 'breaker', back: false }, 0.45 * 1600)).toBe(0.62)
    expect(dotProgressAt({ kind: 'breaker', back: false }, 1600)).toBe(0)
  })

  it('repeats a call for as long as the step is held', () => {
    // 2999 ms into a step held 3000 ms: the dot is 1399 ms into its second run.
    expect(dotProgressAt({ kind: 'call', back: false }, 2999)).toBeCloseTo(0.874375, 9)
  })
})

describe('stepHoldMs', () => {
  const hold = (caption: string, floorMs?: number) =>
    floorMs === undefined ? stepHoldMs({ caption, travelling: [] }) : stepHoldMs({ caption, travelling: [] }, floorMs)

  it('holds a two-word step for the floor a caller names', () => {
    expect(hold('Requests fail.')).toBe(800)
    expect(hold('Requests fail.', PLAYER_HOLD_FLOOR_MS)).toBe(3000)
  })

  it('reads a twelve-word caption whatever the floor is', () => {
    const twelve = Array.from({ length: 12 }, (_, i) => `word${i + 1}`).join(' ')
    expect(hold(twelve)).toBe(4800)
    expect(hold(twelve, PLAYER_HOLD_FLOOR_MS)).toBe(4800)
  })

  it('caps a caption of forty words at six seconds', () => {
    expect(hold(Array.from({ length: 40 }, (_, i) => `word${i + 1}`).join(' '))).toBe(6000)
  })
})

describe('curveKeys', () => {
  it('writes the retry curve as key frames', () => {
    expect(curveKeys(TRAVEL_CURVES.retry)).toEqual({ keyPoints: '0;1;0.85;1', keyTimes: '0;0.55;0.7;1' })
  })

  it('writes the breaker curve as key frames', () => {
    expect(curveKeys(TRAVEL_CURVES.breaker)).toEqual({ keyPoints: '0;0.62;0.62;0', keyTimes: '0;0.45;0.55;1' })
  })

  it('freezes a timeout at its last key frame', () => {
    expect(curveKeys(TRAVEL_CURVES.timeout)).toEqual({ keyPoints: '0;0.62', keyTimes: '0;1' })
    expect(TRAVEL_CURVES.timeout.freeze).toBe(true)
  })

  it('writes a reply from the far end', () => {
    expect(curveKeys(TRAVEL_CURVES.back)).toEqual({ keyPoints: '1;0', keyTimes: '0;1' })
  })
})

describe('the live dot reads the table', () => {
  it('plays a retry out, back a little, and out again, repeating', () => {
    const svg = dot('retry')
    expect(svg).toContain('keyPoints="0;1;0.85;1"')
    expect(svg).toContain('keyTimes="0;0.55;0.7;1"')
    expect(svg).toContain('repeatCount="indefinite"')
  })

  it('freezes a timeout part of the way along', () => {
    const svg = dot('timeout')
    expect(svg).toContain('keyPoints="0;0.62"')
    expect(svg).toContain('repeatCount="1"')
    expect(svg).toContain('fill="freeze"')
  })

  it('runs a reply back along the line, without freezing', () => {
    const svg = dot('back')
    expect(svg).toContain('keyPoints="1;0"')
    expect(svg).not.toContain('fill')
  })

  it('turns a breaker back at the break', () => {
    expect(dot('breaker')).toContain('keyPoints="0;0.62;0.62;0"')
  })

  it('plays an ordinary call with the element\u2019s own motion, no key frames', () => {
    const svg = dot('call')
    expect(svg).not.toContain('keyPoints')
    expect(svg).not.toContain('fill')
  })
})

describe('the home frame of a step', () => {
  const diagram = () => model([node('a', 'service'), node('b', 'service'), node('c', 'service')], [edge('a', 'b'), edge('b', 'c')])

  it('lights the blocks of a local step and sends a dot along its connection', () => {
    const step: Step = { id: 's1', type: 'message', edge: 'a->b', nodes: ['a', 'b'], caption: 'A calls B.' }
    const { frame, elsewhere } = homeFrameOf(diagram(), 'home', step, 0)

    expect(frame.lit).toEqual(new Set(['a', 'b']))
    expect(frame.travelling).toEqual([{ edge: 'a->b', back: false, kind: 'call' }])
    expect(elsewhere).toBe(0)
  })

  it('plays the parallel parts of a step that names another diagram, and counts the parent as elsewhere', () => {
    const step: Step = {
      id: 's2',
      type: 'message',
      diagram: 'other',
      edge: 'a->b',
      nodes: ['a', 'b'],
      caption: 'far',
      parallel: [{ id: 's2a', type: 'message', edge: 'b->c', nodes: ['b', 'c'], caption: 'near' }],
    }
    const { frame, elsewhere } = homeFrameOf(diagram(), 'home', step, 1)

    expect(frame.lit).toEqual(new Set(['b', 'c']))
    expect(frame.travelling).toEqual([{ edge: 'b->c', back: false, kind: 'call' }])
    expect(elsewhere).toBe(1)
    expect(frame.whole).toBe(false)
    expect(frame.caption).toContain('far')
    expect(frame.caption).toContain('near')
  })

  it('plays the nested parts of a parallel group, and counts the parts of another diagram among them', () => {
    const step: Step = {
      id: 's5',
      type: 'message',
      edge: 'a->b',
      nodes: ['a', 'b'],
      caption: 'root',
      parallel: [
        {
          id: 's5a',
          type: 'process',
          nodes: ['c'],
          caption: 'leaf',
          parallel: [{ id: 's5a1', type: 'message', edge: 'b->c', nodes: ['b', 'c'], caption: 'inner' }],
        },
        {
          id: 's5b',
          type: 'note',
          diagram: 'other',
          caption: 'far',
          parallel: [{ id: 's5b1', type: 'note', diagram: 'other', caption: 'far inner' }],
        },
      ],
    }
    const { frame, elsewhere } = homeFrameOf(diagram(), 'home', step, 0)

    expect(frame.lit).toEqual(new Set(['a', 'b', 'c']))
    expect(frame.travelling).toEqual([
      { edge: 'a->b', back: false, kind: 'call' },
      { edge: 'b->c', back: false, kind: 'call' },
    ])
    expect(frame.caption).toBe('root\nleaf\ninner\nfar\nfar inner')
    expect(elsewhere).toBe(2)
    expect(frame.whole).toBe(false)
  })

  it('shows the whole diagram for a step with no local part, read as words alone', () => {
    const step: Step = { id: 's3', type: 'note', diagram: 'other', caption: 'far' }
    const { frame, elsewhere } = homeFrameOf(diagram(), 'home', step, 2)

    expect(frame.whole).toBe(true)
    expect(frame.lit.size).toBe(0)
    expect(elsewhere).toBe(1)
    expect(frame.caption).toBe('far')
  })

  it('leaves a connection that is not in the diagram untravelled, without throwing', () => {
    const step: Step = { id: 's4', type: 'message', edge: 'x->y', caption: 'ghost' }
    const { frame } = homeFrameOf(diagram(), 'home', step, 0)

    expect(frame.travelling).toEqual([])
  })
})

describe('the timeline of a flow', () => {
  const hop = (n: number): Step => ({ id: `s${n}`, type: 'message', edge: 'a->b', caption: `hop ${n}` })
  const fiveFlow: Flow = { id: 'flow', name: 'Five', steps: [1, 2, 3, 4, 5].map(hop) }
  const m = () => ({ ...model([node('a', 'service'), node('b', 'service'), node('c', 'service')], [edge('a', 'b'), edge('b', 'c')]), flows: [fiveFlow] })

  it('keeps the steps that fit the whole clip, and says how many were trimmed', () => {
    const timeline = timelineOf(m(), 'home', fiveFlow, { floorMs: 3000, maxMs: 10000, finalHoldMs: 1000 })

    expect(timeline.steps).toHaveLength(3)
    expect(timeline.steps.map((step) => step.holdMs)).toEqual([3000, 3000, 3000])
    expect(timeline.steps.map((step) => step.startMs)).toEqual([0, 3000, 6000])
    expect(timeline.totalMs).toBe(10000)
    expect(timeline.trimmed).toEqual({ kept: 3, total: 5 })
    expect(timeline.elsewhere).toBe(0)
  })

  it('keeps every step of a flow that fits whole', () => {
    const timeline = timelineOf(m(), 'home', fiveFlow, { floorMs: 3000, maxMs: 100000, finalHoldMs: 1000 })

    expect(timeline.steps).toHaveLength(5)
    expect(timeline.totalMs).toBe(16000)
    expect(timeline.trimmed).toBeNull()
  })

  it('fits one step more when there is no final hold', () => {
    const timeline = timelineOf(m(), 'home', fiveFlow, { floorMs: 3000, maxMs: 10000, finalHoldMs: 0 })

    // Four steps at 3000 ms would run to 12000, past the 10000; three fit, and the clip ends at 9000.
    expect(timeline.steps).toHaveLength(3)
    expect(timeline.trimmed).toEqual({ kept: 3, total: 5 })
    expect(timeline.totalMs).toBe(9000)
  })

  it('holds an empty flow for the final hold alone', () => {
    const empty: Flow = { id: 'empty', name: 'Nothing yet', steps: [] }
    const timeline = timelineOf({ ...m(), flows: [empty] }, 'home', empty, { floorMs: 3000, maxMs: 10000, finalHoldMs: 1000 })

    expect(timeline.steps).toEqual([])
    expect(timeline.totalMs).toBe(1000)
    expect(timeline.trimmed).toBeNull()
  })

  it('caps the clip at the cap when no step fits, the final hold alone not withstanding', () => {
    // A 500 ms cap with a 3000 ms step and a 1000 ms hold: no step fits, so the clip is the hold capped at 500.
    const timeline = timelineOf(m(), 'home', fiveFlow, { floorMs: 3000, maxMs: 500, finalHoldMs: 1000 })

    expect(timeline.steps).toEqual([])
    expect(timeline.trimmed).toEqual({ kept: 0, total: 5 })
    expect(timeline.totalMs).toBe(500)
  })

  it('asks of the diagram what each frame asks, as the spot of the frame', () => {
    const drawn = m()
    const timeline = timelineOf(drawn, 'home', fiveFlow, { floorMs: 3000, maxMs: 100000, finalHoldMs: 1000 })

    for (const step of timeline.steps) expect(step.spot).toEqual(spotOf(drawn, step.frame))
  })
})
