import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { assistantOptions, hostedAsk, proposalOf, type AssistantInput } from './portalAssistant.ts'
import { firebaseAuth, firebaseAuthIs } from './firebaseAuth.ts'
import { shareServiceIs } from './shareRequest.ts'
import { example } from '../mcp/example.ts'

const original = firebaseAuth()
const service = 'https://service.example'
const input: AssistantInput = { provider: 'anthropic', intent: 'ask', context: 'Only selected blocks', question: 'Risks?', proof: 'human' }
const live = () => true
const user = { uid: 'one', email: null, hd: 'example.org' }
const signal = new AbortController().signal
const send = () => hostedAsk(null, input, signal, live)

beforeEach(() => {
  shareServiceIs(service)
  firebaseAuthIs({ ...original, current: () => null })
})
afterEach(() => {
  firebaseAuthIs(original)
  shareServiceIs(null)
  vi.unstubAllGlobals()
})

it('accepts only reviewable diagrams, never supplied authority, external links or provenance', () => {
  expect(proposalOf('```json\n' + JSON.stringify(example) + '\n```')).toEqual(example)
  expect(proposalOf('invalid')).toBeNull()
  for (const extra of [{ approved: true }, { teamContext: true }, { permissions: ['owner'] },
    { connections: [{ from: 'missing', to: 'events' }] },
    { connections: [{ from: 'orders', to: 'events', source: 'trusted' }] },
    { blocks: example.blocks.map(b => ({ ...b, docsUrl: 'https://example.org/' })) }]) {
    expect(proposalOf(JSON.stringify({ ...example, ...extra }))).toBeNull()
  }
})

it('discloses nothing on discovery and sends only the selected fields on a verified request', async () => {
  const options = { providers: [{ id: 'anthropic', model: 'claude' }], mode: 'temporary', turnstile: 'site' }
  const fetch = vi.fn().mockResolvedValueOnce(Response.json(options)).mockResolvedValueOnce(Response.json({ answer: 'A' }))
  vi.stubGlobal('fetch', fetch)
  expect(await assistantOptions(null, signal)).toEqual(options)
  expect(fetch.mock.calls[0]![1].body).toBeUndefined()
  await expect(hostedAsk(null, { ...input, proof: '' }, signal, live)).rejects.toThrow('invalid')
  await expect(hostedAsk(null, { ...input, context: 'x'.repeat(16001) }, signal, live)).rejects.toThrow('invalid')
  expect(await send()).toBe('A')
  expect(fetch).toHaveBeenCalledTimes(2)
  expect(fetch).toHaveBeenLastCalledWith(service + '/assistant', expect.objectContaining({
    method: 'POST', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer', cache: 'no-store',
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input),
  }))
})

it('rechecks the account and diagram before sending after a token refresh', async () => {
  const fetch = vi.fn()
  vi.stubGlobal('fetch', fetch)
  const current = vi.fn().mockReturnValue(user)
  firebaseAuthIs({ ...original, current, idToken: async () => 'firebase' })
  await expect(hostedAsk(user, input, signal, () => false)).rejects.toThrow('changed')
  current.mockReturnValue({ ...user, uid: 'two' })
  await expect(hostedAsk(user, input, signal, live)).rejects.toThrow('changed')
  expect(fetch).not.toHaveBeenCalled()
})

it('keeps errors private and refuses incomplete configuration', async () => {
  const fetch = vi.fn()
  vi.stubGlobal('fetch', fetch)
  fetch.mockResolvedValueOnce(Response.json({ providers: [{ id: 'openai', model: 'a' }], mode: 'temporary' }))
  await expect(assistantOptions(null, signal)).rejects.toThrow('service')
  fetch.mockResolvedValueOnce(new Response('sensitive error', { status: 429 }))
  await expect(send()).rejects.toThrow('quota')
  fetch.mockResolvedValueOnce(Response.json({ answer: ' ' }))
  await expect(send()).rejects.toThrow('response')
})
