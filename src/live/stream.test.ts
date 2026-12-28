import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { shareServiceIs } from '../io/shareRequest.ts'
import { emptyModel } from '../model/defaults.ts'
import { liveDrawing } from './drawing.ts'
import { stream } from './stream.ts'

const sockets: Socket[] = []
class Socket {
  readyState = 1
  sent: Record<string, unknown>[] = []
  onopen!: () => void
  onmessage!: (event: { data: string }) => void
  onclose!: (event: { code: number }) => void
  readonly url: string
  constructor(url: URL) { this.url = String(url); sockets.push(this) }
  send(text: string) { this.sent.push(JSON.parse(text)) }
  close() { this.readyState = 3 }
  async receive(data: unknown) {
    this.onmessage({ data: JSON.stringify(data) })
    await vi.advanceTimersByTimeAsync(1)
  }
}
beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('WebSocket', Socket)
  shareServiceIs('https://example.org')
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  sockets.length = 0
  shareServiceIs(null)
})

function setup(session?: string) {
  const model = {
    ...emptyModel(), nodes: [{ id: 'api', name: 'API', type: 'service', props: {} }],
    layout: { api: { x: 1, y: 2, w: 180, h: 80 } },
  }
  const status = vi.fn()
  const display = vi.fn()
  const current = vi.fn(() => true)
  const link = stream({ share: 'abcdefghijklmnop', madeAt: '2026-12-10T00:00:00Z', session,
    token: async force => force ? 'renewed' : 'secret', current, drawing: () => model, display, status })
  const ws = sockets[0]!
  ws.onopen()
  return { link, model, ws, display, current, status }
}

it('keeps credentials out of the address and coalesces drags while waiting for an ack', async () => {
  const { link, model, ws } = setup()
  expect(ws.url).toBe('wss://example.org/s/abcdefghijklmnop/live')
  await ws.receive({ type: 'started' })
  expect(ws.sent[0]).toMatchObject({ type: 'start', token: 'secret' })
  expect(ws.sent[1]).toMatchObject({ n: 1, snapshot: { nodes: [{ name: 'API' }] } })
  for (let x = 2; x <= 20; x++) {
    model.layout = { api: { ...model.layout.api, x } }
    link.changed()
  }
  await vi.advanceTimersByTimeAsync(500)
  expect(ws.sent).toHaveLength(2)
  await ws.receive({ type: 'ack', n: 1 })
  await vi.advanceTimersByTimeAsync(200)
  expect(ws.sent[2]).toMatchObject({ n: 2, changes: [{ op: 'move', layout: { api: { x: 20 } } }] })
  await ws.receive({ type: 'snapshot-please' })
  await ws.receive({ type: 'ack', n: 2 })
  await vi.advanceTimersByTimeAsync(200)
  expect(ws.sent[3]).toMatchObject({ n: 3, snapshot: { layout: { api: { x: 20 } } } })
  await ws.receive({ type: 'renew' })
  expect(ws.sent[4]).toEqual({ type: 'renew', token: 'renewed' })
  link.stop()
  expect(ws.sent.at(-1)).toEqual({ type: 'end' })
})

it('discards stale messages and rejoins only the chosen session after a gap', async () => {
  const { model, ws, status, display } = setup('chosen')
  const frame = { type: 'snapshot', session: 'chosen', n: 4, diagram: model }
  await ws.receive(frame)
  await vi.dynamicImportSettled()
  await ws.receive(frame)
  await ws.receive({ ...frame, session: 'another', n: 5 })
  expect(display).toHaveBeenCalledTimes(1)
  await ws.receive({ type: 'changes', session: 'chosen', n: 6, changes: [] })
  expect(status).toHaveBeenLastCalledWith('reconnecting')
  expect(display).toHaveBeenLastCalledWith(null)
  await vi.advanceTimersByTimeAsync(600)
  const next = sockets[1]!
  next.onopen()
  await next.receive({ ...frame, n: 7 })
  expect(next.sent[0]).toMatchObject({ type: 'join', session: 'chosen' })
  expect(status).toHaveBeenLastCalledWith('live')
  ws.onclose({ code: 4003 })
  expect(status).toHaveBeenLastCalledWith('live')
  next.onclose({ code: 4003 })
  expect(status).toHaveBeenLastCalledWith('denied')
  expect(display).toHaveBeenLastCalledWith(null)
})

it('stops before sending a pending edit after an account or diagram change', async () => {
  const { ws, current, status } = setup()
  current.mockReturnValue(false)
  await ws.receive({ type: 'started' })
  expect(status).toHaveBeenLastCalledWith('denied')
  expect(ws.sent).toEqual([])
})

it('excludes external links, private metadata and review state', () => {
  const { model } = setup()
  const source = { ...model, nodes: [{ ...model.nodes[0]!, externalLinks: [], privateText: 'secret' }],
    dismissed: ['secret'], extra: 'secret' }
  const drawing = liveDrawing(source)
  expect(drawing.nodes[0]).not.toHaveProperty('externalLinks')
  expect(JSON.stringify(drawing)).not.toContain('secret')
})

it('rejoins after a reader instance shuts down and stops when the owner ends', async () => {
  const { ws, status } = setup('chosen')
  await ws.receive({ type: 'ended', reason: 'shutdown' })
  expect(status).toHaveBeenLastCalledWith('reconnecting')
  await vi.advanceTimersByTimeAsync(600)
  const next = sockets[1]!
  next.onopen()
  await next.receive({ type: 'ended', reason: 'owner' })
  expect(next.sent[0]).toMatchObject({ type: 'join', session: 'chosen' })
  expect(status).toHaveBeenLastCalledWith('ended')
})
