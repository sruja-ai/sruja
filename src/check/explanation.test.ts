import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { checkPathText } from '../io/assistantPrompt.ts'
import { shareServiceIs } from '../io/shareRequest.ts'
import { checkSite, explainPath } from './explanation.ts'

const service = 'https://service.example'
const signal = new AbortController().signal
const path = { types: ['service', 'database'], labels: ['depends_on'], proof: 'verified' }

beforeEach(() => shareServiceIs(service))
afterEach(() => {
  shareServiceIs(null)
  vi.unstubAllGlobals()
})

it('previews exactly the anonymous context and omits extra fields and credentials', async () => {
  const fetch = vi.fn().mockResolvedValueOnce(Response.json({
    mode: 'temporary', turnstile: 'site', providers: [{ id: 'openai' }],
  })).mockResolvedValueOnce(Response.json({ answer: 'Check readiness.' }))
  vi.stubGlobal('fetch', fetch)
  expect(checkPathText(path.types, path.labels)).toBe('Component 1 (service) — depends_on → Component 2 (database)')
  expect(await checkSite(signal)).toBe('site')
  expect(fetch.mock.calls[0]![1].body).toBeUndefined()
  const extra = { ...path, name: 'private-service', url: 'private-url' }
  expect(await explainPath(extra, signal)).toBe('Check readiness.')
  expect(fetch).toHaveBeenLastCalledWith(service + '/assistant/check', expect.objectContaining({
    method: 'POST', credentials: 'omit', redirect: 'error', cache: 'no-store', referrerPolicy: 'no-referrer',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ types: path.types, labels: path.labels, approved: true, proof: path.proof }),
  }))
})

it('refuses unrecognized paths, missing proof, cancellation and unconfigured servers', async () => {
  const fetch = vi.fn()
  vi.stubGlobal('fetch', fetch)
  await expect(explainPath({ ...path, proof: '' }, signal)).rejects.toThrow()
  await expect(explainPath({ ...path, labels: ['secret'] }, signal)).rejects.toThrow()
  await expect(explainPath(path, AbortSignal.abort())).rejects.toThrow()
  shareServiceIs('')
  await expect(checkSite(signal)).rejects.toThrow()
  expect(fetch).not.toHaveBeenCalled()
})

it('keeps provider errors private and distinguishes rate limits', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(Response.json({ providers: [] }))
    .mockResolvedValueOnce(new Response('private', { status: 429 }))
    .mockResolvedValueOnce(new Response('private', { status: 502 })))
  await expect(checkSite(signal)).rejects.toThrow('unavailable')
  await expect(explainPath(path, signal)).rejects.toThrow('quota')
  await expect(explainPath(path, signal)).rejects.toThrow('unavailable')
})
