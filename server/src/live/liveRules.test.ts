import { describe, expect, it } from 'vitest'
import { LIVE_LIMITS, type LiveChange } from '../../../src/io/liveSession.ts'
import { FrameRate, checkChange, checkFrame, parseMessage, screenFrame, utf8Bytes } from './liveRules.ts'

/* The rules of what a socket may say: read, bounded and screened, with nothing read from the database. */

const TOKEN = { token: 'a-token', linkMadeAt: '2026-12-27T00:00:00.000Z' }

describe('reading a message', () => {
  it('reads each message with only the fields the service uses', () => {
    expect(parseMessage(JSON.stringify({ type: 'start', ...TOKEN, extra: true }))).toEqual({ ok: true, message: { type: 'start', ...TOKEN } })
    expect(parseMessage(JSON.stringify({ type: 'join', ...TOKEN, session: 'abc' }))).toEqual({ ok: true, message: { type: 'join', ...TOKEN, session: 'abc' } })
    expect(parseMessage(JSON.stringify({ type: 'join', ...TOKEN }))).toEqual({ ok: true, message: { type: 'join', ...TOKEN } })
    expect(parseMessage(JSON.stringify({ type: 'frame', n: 2, changes: [{ op: 'move', layout: { a: { x: 1, y: 2, w: 3, h: 4 } } }] }))).toEqual({ ok: true, message: { type: 'frame', n: 2, changes: [{ op: 'move', layout: { a: { x: 1, y: 2, w: 3, h: 4 } } }] } })
    expect(parseMessage(JSON.stringify({ type: 'renew', token: 't' }))).toEqual({ ok: true, message: { type: 'renew', token: 't' } })
    expect(parseMessage('{"type":"end"}')).toEqual({ ok: true, message: { type: 'end' } })
  })

  it('refuses what is not one JSON object of a known shape', () => {
    const refused = [
      '', 'null', '[]', '"text"', '{', '{"type":"other"}', '{"type":"start"}', '{"type":"start","token":"t"}',
      JSON.stringify({ type: 'start', token: 1, linkMadeAt: 'x' }),
      JSON.stringify({ type: 'start', token: '', linkMadeAt: 'x' }),
      JSON.stringify({ type: 'start', token: 'x'.repeat(5000), linkMadeAt: 'x' }),
      // Three thousand characters of two bytes each: within the bound by count, past it by bytes.
      JSON.stringify({ type: 'start', token: 'é'.repeat(3000), linkMadeAt: 'x' }),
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

describe('sizes in bytes of UTF-8', () => {
  it('counts a character by its bytes, not by its place in a string', () => {
    expect(utf8Bytes('abc')).toBe(3)
    expect(utf8Bytes('é')).toBe(2)
    expect(utf8Bytes('€')).toBe(3)
    expect(utf8Bytes('😀')).toBe(4)
    expect(utf8Bytes('')).toBe(0)
  })
})

describe('a frame against the session', () => {
  const fresh = () => new FrameRate(LIVE_LIMITS.framesPerSecond, LIVE_LIMITS.burst)
  const session = { n: 2, baseN: 1 }
  const layout = { x: 1, y: 2, w: 200, h: 64 }

  it('is kept when it names the next number and is within the bounds', () => {
    const snapshot = checkFrame({ type: 'frame', n: 3, snapshot: { version: 1, nodes: [], edges: [] } }, session, fresh(), 0)
    expect(snapshot).toEqual({ ok: true, n: 3, snapshot: '{"version":1,"nodes":[],"edges":[]}' })
    const changes = checkFrame({ type: 'frame', n: 3, changes: [{ op: 'move', layout: { a: layout } }] }, session, fresh(), 0)
    expect(changes).toEqual({ ok: true, n: 3, changes: [{ op: 'move', layout: { a: layout } }] })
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

  it('is refused for what a shared copy leaves out in a snapshot, wherever it sits, and for nesting too deep to look through', () => {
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
    expect(screenFrame({ a: 1 })).toBe('ok')
    expect(screenFrame({ a: undefined })).toBe('shape')
    expect(screenFrame([1])).toBe('shape')
  })

  it('keeps the certainty of a retry count or a design question as one of its three states, and nothing else about it', () => {
    const private_ = (value: unknown) => checkFrame({ type: 'frame', n: 3, snapshot: value }, session, fresh(), 0)
    for (const certainty of ['unknown', 'assumed', 'verified']) {
      expect(private_({ nodes: [{ id: 'a', evidence: { '@question/1': { origin: 'human', certainty } } }] }), certainty).toMatchObject({ ok: true })
    }
    // Not a state the reader knows: it could stand for anything, so it is not let through as a label.
    for (const certainty of ['settled', '', 1, null, ['assumed'], { state: 'assumed' }]) {
      expect(private_({ edges: [{ id: 'e', evidence: { retries: { origin: 'human', certainty } } }] }), String(certainty)).toEqual({ ok: false, reason: 'private', n: 3 })
    }
    // Who settled it, and how, stays in the diagram it was recorded in.
    expect(private_({ edges: [{ id: 'e', evidence: { retries: { origin: 'human', certainty: 'assumed', reviewHistory: [{ state: 'assumed', by: 'Asha', at: '2026-12-28T10:00:00.000Z' }] } } }] })).toEqual({ ok: false, reason: 'private', n: 3 })
  })

  it('measures a snapshot and a frame of changes in bytes, so a character of several bytes counts for all of them', () => {
    // Two bytes each in UTF-8, one place each in a string: within the bound by count, past it by bytes.
    const wide = 'é'.repeat(300_000)
    expect(wide.length).toBeLessThan(512 * 1024)
    expect(utf8Bytes(wide)).toBeGreaterThan(512 * 1024)
    expect(checkFrame({ type: 'frame', n: 3, snapshot: { version: 1, nodes: [{ id: 'a', name: wide }], edges: [] } }, session, fresh(), 0)).toEqual({ ok: false, reason: 'size', n: 3 })
    const wideChanges = 'é'.repeat(20_000)
    expect(wideChanges.length).toBeLessThan(LIVE_LIMITS.changesBytes)
    expect(utf8Bytes(wideChanges)).toBeGreaterThan(LIVE_LIMITS.changesBytes)
    expect(checkFrame({ type: 'frame', n: 3, changes: [{ op: 'edit', node: { id: 'a', notes: wideChanges } }] }, session, fresh(), 0)).toEqual({ ok: false, reason: 'size', n: 3 })
    expect(checkFrame({ type: 'frame', n: 3, snapshot: { version: 1, nodes: [{ id: 'a', name: 'x'.repeat(512 * 1024) }], edges: [] } }, session, fresh(), 0)).toEqual({ ok: false, reason: 'size', n: 3 })
    expect(checkFrame({ type: 'frame', n: 3, changes: Array.from({ length: LIVE_LIMITS.changes + 1 }, () => ({ op: 'delete', nodes: ['a'] })) }, session, fresh(), 0)).toEqual({ ok: false, reason: 'size', n: 3 })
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

describe('a change against its shape', () => {
  const kept = (change: unknown) => checkChange(change as LiveChange)
  const layout = { x: 1.5, y: -2, w: 200, h: 64 }
  const node = { id: 'orders', type: 'service', name: 'Orders API' }

  it('takes each kind of change in exactly the shape the reader applies', () => {
    expect(kept({ op: 'add', node })).toBeUndefined()
    expect(kept({ op: 'add', node: { ...node, props: { instances: 1, stateless: true, note: 'two lines\nhere' }, parent: 'group', layer: 'edge', notes: 'Runs in eu.', locked: true } })).toBeUndefined()
    expect(kept({ op: 'connect', edge: { id: 'call', from: 'orders', to: 'db' } })).toBeUndefined()
    expect(kept({ op: 'connect', edge: { id: 'call', from: 'orders', to: 'db', props: { protocol: 'sql', timeoutMs: null, retries: 0 }, label: 'queries' } })).toBeUndefined()
    expect(kept({ op: 'move', layout: { orders: layout, db: { ...layout, w: 0 } } })).toBeUndefined()
    expect(kept({ op: 'edit', node: { id: 'orders', name: 'Orders' } })).toBeUndefined()
    expect(kept({ op: 'edit', node: { id: 'orders', props: {} } })).toBeUndefined()
    expect(kept({ op: 'edit', edge: { id: 'call', label: 'writes' } })).toBeUndefined()
    expect(kept({ op: 'delete', nodes: ['orders', 'db'] })).toBeUndefined()
    expect(kept({ op: 'delete', edges: ['call'] })).toBeUndefined()
    expect(kept({ op: 'delete', nodes: ['a'], edges: ['b', 'c'] })).toBeUndefined()
    expect(kept({ op: 'move', layout: Object.fromEntries(Array.from({ length: LIVE_LIMITS.changes }, (_, i) => [`n${i}`, layout])) })).toBeUndefined()
  })

  it('refuses a change that is not of the shape, with nothing kept', () => {
    const shape = (change: unknown) => expect(kept(change), JSON.stringify(change)).toBe('shape')
    shape('move')
    shape([])
    shape({})
    shape({ op: 'rename', node })
    shape({ op: 'add' })
    shape({ op: 'add', node, edge: { id: 'e', from: 'a', to: 'b' } })
    shape({ op: 'add', edge: { id: 'e', from: 'a', to: 'b' } })
    shape({ op: 'add', node: { ...node, evidence: {} } })
    shape({ op: 'add', node: { ...node, externalLinks: [] } })
    shape({ op: 'add', node: { ...node, about: { owner: 'Asha' } } })
    shape({ op: 'add', node: { ...node, views: [] } })
    shape({ op: 'add', node: { id: '', type: 'service', name: 'Orders' } })
    shape({ op: 'add', node: { id: 'x'.repeat(LIVE_LIMITS.idChars + 1), type: 'service', name: 'Orders' } })
    shape({ op: 'add', node: { id: 'orders', type: 'service' } })
    shape({ op: 'add', node: { id: 'orders', type: 'service', name: 7 } })
    shape({ op: 'add', node: { id: 'orders', type: 'service', name: 'x'.repeat(LIVE_LIMITS.wordsChars + 1) } })
    shape({ op: 'add', node: { ...node, props: 'none' } })
    shape({ op: 'add', node: { ...node, props: [1] } })
    shape({ op: 'add', node: { ...node, locked: 'yes' } })
    shape({ op: 'connect', edge: { id: 'e', from: 'a' } })
    shape({ op: 'connect', edge: { id: 'e', from: 'a', to: 'b', label: 3 } })
    shape({ op: 'connect', edge: { id: 'e', from: 'a', to: 'b', evidence: {} } })
    shape({ op: 'move' })
    shape({ op: 'move', layout: [] })
    shape({ op: 'move', layout: { orders: { ...layout, z: 1 } } })
    shape({ op: 'move', layout: { orders: { x: 1, y: 2, w: 3 } } })
    shape({ op: 'move', layout: { orders: { ...layout, x: '1' } } })
    shape({ op: 'move', layout: { orders: { ...layout, w: Number.POSITIVE_INFINITY } } })
    shape({ op: 'move', layout: { orders: { ...layout, h: Number.NaN } } })
    shape({ op: 'move', layout: Object.fromEntries(Array.from({ length: LIVE_LIMITS.changes + 1 }, (_, i) => [`n${i}`, layout])) })
    shape({ op: 'edit' })
    shape({ op: 'edit', node: { id: 'orders' } })
    shape({ op: 'edit', node: { id: 'orders', name: 'Orders' }, edge: { id: 'call' } })
    shape({ op: 'edit', node: { id: 'orders', name: 'Orders', id2: 'x' } })
    shape({ op: 'edit', node: { id: 'orders', evidence: {} } })
    shape({ op: 'edit', edge: { id: 'call', from: 'a' } })
    shape({ op: 'delete' })
    shape({ op: 'delete', nodes: [] })
    shape({ op: 'delete', nodes: 'orders' })
    shape({ op: 'delete', nodes: [7] })
    shape({ op: 'delete', blocks: ['a'] })
    shape({ op: 'delete', nodes: Array.from({ length: LIVE_LIMITS.changes + 1 }, (_, i) => `n${i}`) })
  })

  it('refuses a change that carries what a shared copy leaves out, inside its props too', () => {
    expect(kept({ op: 'add', node: { ...node, props: { policyRecords: [] } } })).toBe('private')
    expect(kept({ op: 'connect', edge: { id: 'e', from: 'a', to: 'b', props: { externalLinks: [{ url: 'https://tracker.example/1' }] } } })).toBe('private')
    expect(kept({ op: 'edit', node: { id: 'orders', props: { evidence: { type: { origin: 'human', confirmedBy: 'Asha' } } } } })).toBe('private')
    // An address as a value is the pack's business; the service looks at names, not at words.
    expect(kept({ op: 'add', node: { ...node, props: { docs: 'https://tracker.example/1' } } })).toBeUndefined()
  })
})
