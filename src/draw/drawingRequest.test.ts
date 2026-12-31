import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { shareServiceIs } from '../io/shareRequest.ts'
import { firebaseAuth, firebaseAuthIs } from '../io/firebaseAuth.ts'
import { example } from '../mcp/example.ts'
import { draw, drawingContext, drawingSite } from './drawingRequest.ts'

const original = firebaseAuth()
const service = 'https://service.example'
const signal = new AbortController().signal
const input = { message: 'Add a queue', proof: 'verified' }
const answer = () => Response.json({ answer: JSON.stringify(example) })

beforeEach(() => shareServiceIs(service))
afterEach(() => {
  firebaseAuthIs(original)
  shareServiceIs(null)
  vi.unstubAllGlobals()
})

it('discovers the assistant without sending data, then creates a proposal without prior context', async () => {
  const fetch = vi.fn().mockResolvedValueOnce(Response.json({
    mode: 'temporary', turnstile: 'site', enabled: true,
  })).mockResolvedValueOnce(answer())
  vi.stubGlobal('fetch', fetch)
  expect(await drawingSite(signal)).toEqual({ turnstile: 'site' })
  expect(fetch.mock.calls[0]![1].body).toBeUndefined()
  expect(await draw(input, signal)).toEqual(example)
  expect(fetch).toHaveBeenLastCalledWith(service + '/assistant/draw', expect.objectContaining({
    method: 'POST', credentials: 'omit', redirect: 'error', cache: 'no-store', referrerPolicy: 'no-referrer',
    headers: { 'Content-Type': 'application/json' },
  }))
  expect(JSON.parse(fetch.mock.calls[1]![1].body)).toEqual({ ...input, approved: true })
})

it('sends only the visible revision context with the next message', async () => {
  const fetch = vi.fn().mockResolvedValue(answer())
  vi.stubGlobal('fetch', fetch)
  const next = { ...input, previous: example, history: ['private'], repository: 'private-url' }
  await draw(next, signal)
  const body = JSON.parse(fetch.mock.calls[0]![1].body)
  expect(body).toEqual({ ...input, approved: true, previous: drawingContext(example) })
  expect(body.previous.questions).toEqual(example.questions)
  expect(body.previous.checks).toBeUndefined()
})

it('does not send with absent proof, cancellation or no service', async () => {
  const fetch = vi.fn()
  vi.stubGlobal('fetch', fetch)
  await expect(draw({ ...input, proof: '' }, signal)).rejects.toThrow()
  await expect(draw(input, AbortSignal.abort())).rejects.toThrow()
  shareServiceIs('')
  await expect(drawingSite(signal)).rejects.toThrow()
  expect(fetch).not.toHaveBeenCalled()
})

it('rejects missing enablement, invalid drafts, links and incomplete responses without retries', async () => {
  const fetch = vi.fn().mockResolvedValueOnce(Response.json({ mode: 'temporary', providers: [{ id: 'other' }], turnstile: 'test' }))
    .mockResolvedValueOnce(Response.json({ answer: 'Not JSON' }))
    .mockResolvedValueOnce(Response.json({ answer: JSON.stringify({ ...example, blocks: example.blocks.map(b => ({ ...b, source: 'untrusted' })) }) }))
    .mockResolvedValueOnce(new Response('private', { status: 429 }))
    .mockResolvedValueOnce(new Response('private', { status: 502 }))
  vi.stubGlobal('fetch', fetch)
  await expect(drawingSite(signal)).rejects.toThrow('unavailable')
  for (const error of ['invalid', 'invalid', 'quota', 'unavailable']) await expect(draw(input, signal)).rejects.toThrow(error)
  expect(fetch).toHaveBeenCalledTimes(5)
})

it('uses a signed session for discovery and drawing without a person check or identity in the payload', async () => {
  const user = { uid: 'member', hd: 'sruja.ai', email: null }
  firebaseAuthIs({ ...original, current: () => user, idToken: async () => 'test-session' })
  const fetch = vi.fn().mockResolvedValueOnce(Response.json({ mode: 'signed-in', enabled: true, limit: 100 })).mockResolvedValueOnce(answer())
  vi.stubGlobal('fetch', fetch)
  expect(await drawingSite(signal, user)).toEqual({ limit: 100 })
  expect(await draw({ message: 'Draw a shop' }, signal, user)).toEqual(example)
  for (const [, init] of fetch.mock.calls) expect(init.headers.Authorization).toBe('Bearer test-session')
  expect(JSON.parse(fetch.mock.calls[1]![1].body)).toEqual({ message: 'Draw a shop', approved: true })
})

it('fails closed on missing tokens and owner changes before a send', async () => {
  const user = { uid: 'member', hd: 'sruja.ai', email: null }
  const fetch = vi.fn()
  vi.stubGlobal('fetch', fetch)
  firebaseAuthIs({ ...original, current: () => user, idToken: async () => null })
  await expect(draw(input, signal, user)).rejects.toThrow('session')
  await expect(draw(input, signal, { ...user, uid: 'other' })).rejects.toThrow('changed')
  expect(fetch).not.toHaveBeenCalled()
})

it('discards an availability reply when the account changes during a retry', async () => {
  const member = { uid: 'member', hd: 'sruja.ai', email: null }
  let current = member
  firebaseAuthIs({ ...original, current: () => current, idToken: async () => 'test-session' })
  const fetch = vi.fn().mockResolvedValueOnce(new Response('', { status: 503 })).mockImplementationOnce(async () => {
    current = { ...member, uid: 'another' }
    return Response.json({ mode: 'signed-in', enabled: true, limit: 100 })
  })
  vi.stubGlobal('fetch', fetch)
  await expect(drawingSite(signal, member)).rejects.toThrow('unavailable')
  await expect(drawingSite(signal, member)).rejects.toThrow('changed')
  expect(fetch).toHaveBeenCalledTimes(2)
})
