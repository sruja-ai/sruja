import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { TravelDot } from '../canvas/edges/TravelDot.tsx'
import { stepHoldMs } from './playback.ts'
import { PLAYER_HOLD_FLOOR_MS, TRAVEL_CURVES, curveKeys, dotProgressAt } from './scenarioTimeline.ts'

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
