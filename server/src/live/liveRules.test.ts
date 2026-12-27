import { describe, expect, it } from 'vitest'
import { LIVE_LIMITS } from '../../../src/io/liveSession.ts'
import { FrameRate, checkFrame, parseMessage, screenFrame } from './liveRules.ts'

/* The rules of what a socket may say: read, bounded and screened, with nothing read from the database. */

const TOKEN = { token: 'a-token', linkMadeAt: '2026-12-27T00:00:00.000Z' }

describe('reading a message', () => {
  it('reads each message with only the fields the service uses', () => {
    expect(parseMessage(JSON.stringify({ type: 'start', ...TOKEN, extra: true }))).toEqual({ ok: true, message: { type: 'start', ...TOKEN } })
    expect(parseMessage(JSON.stringify({ type: 'join', ...TOKEN, session: 'abc' }))).toEqual({ ok: true, message: { type: 'join', ...TOKEN, session: 'abc' } })
    expect(parseMessage(JSON.stringify({ type: 'join', ...TOKEN }))).toEqual({ ok: true, message: { type: 'join', ...TOKEN } })
    expect(parseMessage(JSON.stringify({ type: 'frame', n: 2, changes: [{ op: 'move' }] }))).toEqual({ ok: true, message: { type: 'frame', n: 2, changes: [{ op: 'move' }] } })
    expect(parseMessage(JSON.stringify({ type: 'renew', token: 't' }))).toEqual({ ok: true, message: { type: 'renew', token: 't' } })
    expect(parseMessage('{"type":"end"}')).toEqual({ ok: true, message: { type: 'end' } })
  })

  it('refuses what is not one JSON object of a known shape', () => {
    const refused = [
      '', 'null', '[]', '"text"', '{', '{"type":"other"}', '{"type":"start"}', '{"type":"start","token":"t"}',
      JSON.stringify({ type: 'start', token: 1, linkMadeAt: 'x' }),
      JSON.stringify({ type: 'start', token: '', linkMadeAt: 'x' }),
      JSON.stringify({ type: 'start', token: 'x'.repeat(5000), linkMadeAt: 'x' }),
      JSON.stringify({ type: 'join', token: 't', linkMadeAt: 'x', session: 3 }),
      JSON.stringify({ type: 'frame', n: '1' }),
      JSON.stringify({ type: 'frame' }),
      JSON.stringify({ type: 'frame', n: 1, changes: 'no' }),
      JSON.stringify({ type: 'renew' }),
      JSON.stringify({ type: 'frame', n: 1, snapshot: { a: 1 }, changes: [] }),
    ]
    for (const text of refused) expect(parseMessage(text), text).toEqual({ ok: false, reason: 'shape' })
  })
})

describe('a frame against the session', () => {
  const fresh = () => new FrameRate(LIVE_LIMITS.framesPerSecond, LIVE_LIMITS.burst)
  const session = { n: 2, baseN: 1 }

  it('is kept when it names the next number and is within the bounds', () => {
    const snapshot = checkFrame({ type: 'frame', n: 3, snapshot: { version: 1, nodes: [] } }, session, fresh(), 0)
    expect(snapshot).toEqual({ ok: true, n: 3, snapshot: '{"version":1,"nodes":[]}' })
    const changes = checkFrame({ type: 'frame', n: 3, changes: [{ op: 'move', layout: { a: { x: 1 } } }] }, session, fresh(), 0)
    expect(changes).toEqual({ ok: true, n: 3, changes: [{ op: 'move', layout: { a: { x: 1 } } }] })
  })

  it('is refused by its number: stale, a gap, changes before any snapshot, or not a number', () => {
    const frame = (n: number) => ({ type: 'frame' as const, n, changes: [] })
    expect(checkFrame(frame(2), session, fresh(), 0)).toEqual({ ok: false, reason: 'stale', n: 2, kept: 2 })
    expect(checkFrame(frame(1), session, fresh(), 0)).toEqual({ ok: false, reason: 'stale', n: 1, kept: 2 })
    expect(checkFrame(frame(4), session, fresh(), 0)).toEqual({ ok: false, reason: 'gap', n: 4, kept: 2 })
    expect(checkFrame(frame(1), { n: 0, baseN: 0 }, fresh(), 0)).toEqual({ ok: false, reason: 'base', n: 1 })
    expect(checkFrame(frame(3), { n: 0, baseN: 0 }, fresh(), 0)).toEqual({ ok: false, reason: 'gap', n: 3, kept: 0 })
    expect(checkFrame({ type: 'frame', n: 1, snapshot: {} }, { n: 0, baseN: 0 }, fresh(), 0)).toMatchObject({ ok: true })
    for (const n of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 31]) {
      expect(checkFrame({ type: 'frame', n, changes: [] }, session, fresh(), 0), String(n)).toEqual({ ok: false, reason: 'shape', n })
    }
  })

  it('is refused for what a shared copy leaves out, wherever it sits, and for nesting too deep to look through', () => {
    const private_ = (value: unknown) => checkFrame({ type: 'frame', n: 3, snapshot: value }, session, fresh(), 0)
    expect(private_({ policyRecords: [] })).toEqual({ ok: false, reason: 'private', n: 3 })
    expect(private_({ nodes: [{ id: 'a', evidence: { '': { origin: 'human', confirmedBy: 'Asha' } } }] })).toEqual({ ok: false, reason: 'private', n: 3 })
    expect(private_({ nodes: [{ id: 'a', evidence: { type: { origin: 'human', tool: 'outline' } } }] })).toMatchObject({ ok: true })
    expect(private_({ edges: [{ id: 'e', externalLinks: [] }] })).toEqual({ ok: false, reason: 'private', n: 3 })
    expect(private_({ nodes: [{ id: 'a', props: { deep: { deeper: { policyRecords: [1] } } } }] })).toEqual({ ok: false, reason: 'private', n: 3 })
    expect(private_({ nodes: [{ id: 'a', props: { link: 'https://tracker.example/1' } }] })).toMatchObject({ ok: true })
    let deep: unknown = 1
    for (let i = 0; i < LIVE_LIMITS.depth + 2; i++) deep = { deeper: deep }
    expect(private_(deep)).toEqual({ ok: false, reason: 'shape', n: 3 })
    const inChanges = checkFrame({ type: 'frame', n: 3, changes: [{ op: 'add', node: { id: 'a', externalLinks: [1] } }] }, session, fresh(), 0)
    expect(inChanges).toEqual({ ok: false, reason: 'private', n: 3 })
  })

  it('is refused for its size: a snapshot past what a share holds, changes past their bound, or too many of them', () => {
    const big = 'x'.repeat(512 * 1024)
    expect(checkFrame({ type: 'frame', n: 3, snapshot: { nodes: [{ id: 'a', name: big }] } }, session, fresh(), 0)).toEqual({ ok: false, reason: 'size', n: 3 })
    expect(checkFrame({ type: 'frame', n: 3, changes: [{ op: 'edit', node: { name: 'x'.repeat(LIVE_LIMITS.changesBytes) } }] }, session, fresh(), 0)).toEqual({ ok: false, reason: 'size', n: 3 })
    expect(checkFrame({ type: 'frame', n: 3, changes: Array.from({ length: LIVE_LIMITS.changes + 1 }, () => ({ op: 'move' })) }, session, fresh(), 0)).toEqual({ ok: false, reason: 'size', n: 3 })
    expect(checkFrame({ type: 'frame', n: 3, changes: [{ op: 'move' }, 'not an object'] }, session, fresh(), 0)).toEqual({ ok: false, reason: 'shape', n: 3 })
    expect(screenFrame({ a: 1 })).toBe('ok')
    expect(screenFrame({ a: undefined })).toBe('shape')
    expect(screenFrame([1])).toBe('shape')
  })

  it('is refused as too soon past the burst, and taken again as the second refills the bucket', () => {
    const rate = fresh()
    const frame = (n: number) => ({ type: 'frame' as const, n, changes: [] })
    const after = (n: number) => ({ n: n - 1, baseN: 1 })
    for (let n = 3; n < 3 + LIVE_LIMITS.burst; n++) expect(checkFrame(frame(n), after(n), rate, 1000)).toMatchObject({ ok: true })
    expect(checkFrame(frame(99), after(99), rate, 1000)).toEqual({ ok: false, reason: 'fast', n: 99 })
    // Fifteen a second is one every 66.7 ms: 66 ms is not quite a frame, 67 ms is.
    expect(checkFrame(frame(99), after(99), rate, 1066)).toEqual({ ok: false, reason: 'fast', n: 99 })
    expect(checkFrame(frame(99), after(99), rate, 1067)).toMatchObject({ ok: true })
    expect(checkFrame(frame(100), after(100), rate, 1067)).toEqual({ ok: false, reason: 'fast', n: 100 })
    expect(checkFrame(frame(100), after(100), rate, 1134)).toMatchObject({ ok: true })
    // A long pause fills the bucket to the burst again, and no further.
    for (let n = 200; n < 200 + LIVE_LIMITS.burst; n++) expect(checkFrame(frame(n), after(n), rate, 60_000)).toMatchObject({ ok: true })
    expect(checkFrame(frame(299), after(299), rate, 60_000)).toEqual({ ok: false, reason: 'fast', n: 299 })
  })
})
