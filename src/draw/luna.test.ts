import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { shareServiceIs } from '../io/shareRequest.ts'
import { example } from '../mcp/example.ts'
import { draw, drawingContext, drawingSite } from './luna.ts'

const service = 'https://service.example'
const signal = new AbortController().signal
const input = { message: 'Add a queue', proof: 'verified' }
const answer = () => Response.json({ answer: JSON.stringify(example) })

beforeEach(() => shareServiceIs(service))
afterEach(() => {
  shareServiceIs(null)
  vi.unstubAllGlobals()
})

it('discovers Luna without sending data, then creates a proposal without prior context', async () => {
  const fetch = vi.fn().mockResolvedValueOnce(Response.json({
    mode: 'temporary', turnstile: 'site', providers: [{ id: 'openai', model: 'gpt-6-luna' }],
  })).mockResolvedValueOnce(answer())
  vi.stubGlobal('fetch', fetch)
  expect(await drawingSite(signal)).toBe('site')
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

it('rejects other models, invalid drafts, links and incomplete responses without retries', async () => {
  const fetch = vi.fn().mockResolvedValueOnce(Response.json({ mode: 'temporary', providers: [{ id: 'openai', model: 'other' }], turnstile: 'test' }))
    .mockResolvedValueOnce(Response.json({ answer: 'Not JSON' }))
    .mockResolvedValueOnce(Response.json({ answer: JSON.stringify({ ...example, blocks: example.blocks.map(b => ({ ...b, source: 'untrusted' })) }) }))
    .mockResolvedValueOnce(new Response('private', { status: 429 }))
    .mockResolvedValueOnce(new Response('private', { status: 502 }))
  vi.stubGlobal('fetch', fetch)
  await expect(drawingSite(signal)).rejects.toThrow('unavailable')
  for (const error of ['invalid', 'invalid', 'quota', 'unavailable']) await expect(draw(input, signal)).rejects.toThrow(error)
  expect(fetch).toHaveBeenCalledTimes(5)
})
