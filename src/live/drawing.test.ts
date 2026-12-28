import { describe, expect, it } from 'vitest'
import { emptyModel } from '../model/defaults.ts'
import { needsConfirmation } from '../model/evidence.ts'
import { recordQuestion, recordRetries } from '../model/retryReview.ts'
import type { Model, ModelEdge, ModelNode } from '../model/types.ts'
import { LIVE_LIMITS, type LiveChange } from '../io/liveSession.ts'
import { FrameRate, checkChange, checkFrame, parseMessage } from '../../server/src/live/liveRules.ts'
import { frameFor, liveDrawing, readDrawing } from './drawing.ts'

/*
 * The live path end to end: what the owner's inspector records, as `liveDrawing` projects it and `frameFor` frames
 * it, over the socket as JSON text, and into the service's own `parseMessage` and `checkFrame`. A retry count or a
 * design question that nobody has settled yet must reach a reader still unsettled, with nothing private about who
 * recorded it.
 */

const AT = '2026-12-28T10:00:00.000Z'
const place = { x: 0, y: 0, w: 180, h: 80 }

/** A diagram as the inspector leaves it: an assumed retry count, an unknown one, and a design question on a block and on a connection. */
function unsettled(): Model {
  const api: ModelNode = { id: 'api', name: 'API', type: 'service', props: {} }
  const db: ModelNode = { id: 'db', name: 'Orders', type: 'database', props: {} }
  const queue: ModelNode = { id: 'queue', name: 'Queue', type: 'queue', props: {} }
  const assumed: ModelEdge = { id: 'assumed', from: 'api', to: 'db', props: { retries: 3 } }
  const unknown: ModelEdge = { id: 'unknown', from: 'db', to: 'queue', props: {} }
  let model: Model = { ...emptyModel(), nodes: [api, db, queue], edges: [assumed, unknown], layout: { api: place, db: place, queue: place } }
  model = recordRetries(model, 'assumed', { state: 'assumed', count: 3, by: 'Asha', at: AT, note: 'Guessed from the runbook', source: 'https://intranet.example/runbook' })
  model = recordRetries(model, 'unknown', { state: 'unknown', by: 'Asha', at: AT })
  model = recordQuestion(model, model.nodes[0]!, null, { state: 'unknown', note: 'Does the provider retry?', by: 'Asha', at: AT })
  model = recordQuestion(model, model.edges[0]!, null, { state: 'unknown', note: 'Is this safe to repeat?', by: 'Asha', at: AT })
  return model
}

/** What the service does with a frame the owner sent: the socket's JSON text, read and checked as `liveHub` does. */
function serviceKeeps(frame: unknown, session: { n: number; baseN: number }) {
  const parsed = parseMessage(JSON.stringify(frame))
  if (!parsed.ok) return parsed
  return checkFrame(parsed.message as Parameters<typeof checkFrame>[0], session, new FrameRate(LIVE_LIMITS.framesPerSecond, LIVE_LIMITS.burst), 0)
}

const edgeOf = (model: Model, id: string) => model.edges.find(edge => edge.id === id)!
const nodeOf = (model: Model, id: string) => model.nodes.find(node => node.id === id)!
/** A change as a client that ignored the types sent it: `LiveChange` has no evidence, so the service's check is what stands. */
const sent = (change: unknown) => checkChange(change as LiveChange)

describe('a live session of a diagram with unsettled retries and design questions', () => {
  it('is started: the first snapshot with an assumed retry count, an unknown one and design questions is kept, not refused as private', () => {
    const frame = frameFor(1, null, liveDrawing(unsettled()))
    expect(frame).toMatchObject({ type: 'frame', n: 1 })
    expect(serviceKeeps(frame, { n: 0, baseN: 0 })).toMatchObject({ ok: true, n: 1 })
  })

  it('is kept when a question is answered: a change to evidence goes out as a snapshot, which is kept', () => {
    const before = liveDrawing(unsettled())
    const answered = recordRetries(
      { ...unsettled(), edges: unsettled().edges.map(edge => edge.id === 'unknown' ? { ...edge, props: { retries: 3 } } : edge) },
      'unknown', { state: 'assumed', count: 3, by: 'Asha', at: AT },
    )
    const frame = frameFor(2, before, liveDrawing(answered))
    // Evidence is not a field of a change, so it can only arrive in a snapshot.
    expect(frame).toMatchObject({ type: 'frame', n: 2, snapshot: { edges: expect.any(Array) } })
    expect(frame).not.toHaveProperty('changes')
    expect(serviceKeeps(frame, { n: 1, baseN: 1 })).toMatchObject({ ok: true, n: 2 })
  })

  it('carries evidence only in a snapshot: a change that carries it is refused as not a change the reader can apply', () => {
    expect(sent({ op: 'edit', edge: { id: 'unknown', evidence: { retries: { origin: 'human', certainty: 'assumed' } } } })).toBe('shape')
    expect(sent({ op: 'add', node: { id: 'api', type: 'service', name: 'API', evidence: { '@question/1': { origin: 'human', certainty: 'unknown' } } } })).toBe('shape')
  })

  it('keeps the uncertainty and nothing about who recorded it', () => {
    const drawing = liveDrawing(unsettled())
    expect(edgeOf(drawing, 'assumed').evidence?.retries).toEqual({ origin: 'human', certainty: 'assumed' })
    expect(edgeOf(drawing, 'unknown').evidence?.retries).toEqual({ origin: 'human', certainty: 'unknown' })
    expect(nodeOf(drawing, 'api').evidence?.['@question/1']).toEqual({ origin: 'human', certainty: 'unknown' })
    expect(edgeOf(drawing, 'assumed').evidence?.['@question/1']).toEqual({ origin: 'human', certainty: 'unknown' })
    const wire = JSON.stringify(drawing)
    for (const private_ of ['reviewHistory', 'Asha', 'confirmedBy', 'confirmedAt', 'Guessed from the runbook', 'intranet.example', '"actor"', '"confidence"', '"at"']) {
      expect(wire, private_).not.toContain(private_)
    }
  })

  it('reaches a reader still unsettled', async () => {
    const shown = await readDrawing(frameFor(1, null, liveDrawing(unsettled()))!.snapshot)
    for (const entry of [edgeOf(shown, 'assumed').evidence?.retries, edgeOf(shown, 'unknown').evidence?.retries, nodeOf(shown, 'api').evidence?.['@question/1']]) {
      expect(needsConfirmation(entry!)).toBe(true)
    }
    expect(edgeOf(shown, 'assumed').evidence?.retries).toEqual({ origin: 'human', certainty: 'assumed' })
    expect(edgeOf(shown, 'unknown').evidence?.retries).toEqual({ origin: 'human', certainty: 'unknown' })
  })
})
