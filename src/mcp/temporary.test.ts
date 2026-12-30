import { afterEach, expect, it, vi } from 'vitest'
import { shareServiceIs } from '../io/shareRequest.ts'
import { activeTemporarySession, startTemporarySession, stopTemporarySession, temporaryPreview, temporaryStatus } from './temporary.ts'
import { validDraft } from '../io/hostedDraft.ts'
import { buildDraft } from '../model/draft.ts'

const issuer = 'https://share.example'
const callback = 'http://localhost:1234/callback'
const approval = { state: 'state', callback, request: 'request' }
const redirect = callback + '?' + new URLSearchParams({ code: 'code', state: 'state', iss: issuer })
const key = 'k'.repeat(43)
const draft = { title: 'Billing', proposal: 'Record invoices', blocks: [{ id: 'db', name: 'Invoices', type: 'database' }], connections: [] }

afterEach(() => {
  shareServiceIs(null)
  vi.unstubAllGlobals()
})

function setup() {
  shareServiceIs(issuer)
  const store = new Map<string, string>()
  vi.stubGlobal('localStorage', { getItem: store.get.bind(store), setItem: store.set.bind(store), removeItem: store.delete.bind(store) })
  const fetch = vi.fn()
  vi.stubGlobal('fetch', fetch)
  return fetch
}

it('keeps the browser key separate from the OAuth redirect and refuses further reads after stop', async () => {
  const fetch = setup()
  fetch.mockResolvedValueOnce(Response.json({ redirect, key, until: Date.now() + 60000 }))
    .mockResolvedValueOnce(Response.json({ draft })).mockResolvedValueOnce(Response.json({ ok: true }))
  expect(await startTemporarySession(approval, 'proof')).toBe(redirect)
  expect(await temporaryPreview('id')).toEqual(draft)
  await stopTemporarySession()
  expect(activeTemporarySession()).toBeNull()
  await expect(temporaryPreview('id')).rejects.toThrow()
  expect(fetch).toHaveBeenCalledTimes(3)
  for (const [url, options] of fetch.mock.calls) {
    expect(url).not.toContain(key)
    expect(options).toMatchObject({ method: 'POST', redirect: 'error', cache: 'no-store', credentials: 'omit' })
  }
})

it('does not save an expired key or one returned with a mismatched callback', async () => {
  const fetch = setup()
  for (const reply of [{ redirect, until: Date.now() - 1 }, { redirect: redirect + '&next=bad', until: Date.now() + 10000 }]) {
    fetch.mockResolvedValueOnce(Response.json({ ...reply, key }))
    await expect(startTemporarySession(approval, 'proof')).rejects.toThrow()
    expect(activeTemporarySession()).toBeNull()
  }
})

it('only admits small connected draft inputs without approval, access or publication fields', () => {
  expect(validDraft(draft)).toBe(true)
  expect(buildDraft(draft).nodes[0]?.evidence?.['']?.origin).toBe('generated')
  for (const extra of [
    { checks: [{ blockType: 'database', question: 'Backups?', why: 'Recovery', turnsOff: ['core'] }] },
    { checks: [{ blockType: 'database', question: 'Backups?', why: 'Recovery', kind: 'invariant' }] },
    { decisions: [] }, { owner: 'someone' }, { questions: Array(6).fill('why') },
    { blocks: [...draft.blocks, ...draft.blocks] }, { connections: [{ from: 'db', to: 'unknown' }] },
    { blocks: [{ ...draft.blocks[0], confirmedBy: 'someone' }] },
  ]) expect(validDraft({ ...draft, ...extra })).toBe(false)
})

it('preserves documentation and schema references without accepting access links or malformed text', () => {
  const docsUrl = 'https://docs.example/orders'
  const schemaUrl = 'https://git.example/orders/schema.sql'
  const proposal = { ...draft, blocks: [{ ...draft.blocks[0]!, docsUrl, schemaUrl }] }
  expect(validDraft(proposal)).toBe(true)
  expect(buildDraft(proposal).nodes[0]?.externalLinks).toEqual([
    { label: 'Documentation', url: docsUrl }, { label: 'Database schema', url: schemaUrl },
  ])
  for (const url of ['file:///tmp', 'javascript:alert(1)', 'https://user:pass@docs.example', 'https://bad host', docsUrl + '?key=test', docsUrl + '#secret']) {
    for (const field of ['docsUrl', 'schemaUrl']) expect(validDraft({ ...draft, blocks: [{ ...draft.blocks[0], [field]: url }] })).toBe(false)
  }
  expect(validDraft({ ...draft, proposal: '\ud800' })).toBe(false)
})

it('clears only an expired handoff, preserving active sessions and replacements in another tab', async () => {
  const fetch = setup()
  const start = async (key: string) => {
    fetch.mockResolvedValueOnce(Response.json({ redirect, key, until: Date.now() + 900000 }))
    await startTemporarySession(approval, 'proof')
  }
  await start(key)
  for (const status of ['pending', 'connected']) {
    fetch.mockResolvedValueOnce(Response.json({ status }))
    expect(await temporaryStatus(key)).toBe(status)
    expect(activeTemporarySession()?.key).toBe(key)
  }
  fetch.mockResolvedValueOnce(new Response(null, { status: 503 }))
  await expect(temporaryStatus(key)).rejects.toThrow()
  expect(activeTemporarySession()?.key).toBe(key)
  fetch.mockResolvedValueOnce(Response.json({ status: 'expired' }))
  await temporaryStatus(key)
  expect(activeTemporarySession()).toBeNull()
  const replacement = 'r'.repeat(43)
  await start(replacement)
  fetch.mockResolvedValueOnce(Response.json({ status: 'expired' }))
  await temporaryStatus(key)
  await expect(stopTemporarySession(key)).rejects.toThrow()
  expect(activeTemporarySession()?.key).toBe(replacement)
})

it('accepts a connector address of its own while still calling the share service', async () => {
  vi.stubEnv('VITE_MCP_ORIGIN', 'https://mcp.example/')
  try {
    const fetch = setup()
    const answer = (iss: string) => Response.json({
      key, until: Date.now() + 60000, redirect: callback + '?' + new URLSearchParams({ code: 'code', state: 'state', iss }),
    })
    fetch.mockResolvedValueOnce(answer(issuer))
    await expect(startTemporarySession(approval, 'human')).rejects.toThrow('Invalid session')
    fetch.mockResolvedValueOnce(answer('https://mcp.example'))
    expect(await startTemporarySession(approval, 'human')).toContain('iss=https%3A%2F%2Fmcp.example')
    expect(fetch.mock.calls.map(call => call[0])).toEqual([issuer + '/mcp/temporary', issuer + '/mcp/temporary'])
  } finally {
    vi.unstubAllEnvs()
  }
})

it('sends sample permissions explicitly and discards a proposal if its browser session changes', async () => {
  const fetch = setup()
  const permissions = { checkout: true, shipping: false, drafts: true }
  const change = { title: 'Receipt queue', proposal: 'Store receipts', baseRevision: 'b'.repeat(43),
    addBlocks: [{ id: 'queue', type: 'queue', name: 'Receipts' }], addConnections: [], removeConnections: [] }
  const review = { name: 'Checkout', version: 1, change, base: {} }
  fetch.mockResolvedValueOnce(Response.json({ redirect, key, until: Date.now() + 60000 }))
    .mockResolvedValueOnce(Response.json(review)).mockResolvedValueOnce(Response.json(review))
    .mockResolvedValueOnce(Response.json({ ok: true }))
  await startTemporarySession(approval, 'proof', permissions)
  expect(fetch.mock.calls[0]![0]).toBe(issuer + '/mcp/temporary/sample')
  expect(JSON.parse(fetch.mock.calls[0]![1].body).permissions).toEqual(permissions)
  expect(await temporaryPreview('id')).toEqual(review)
  const pending = temporaryPreview('id')
  localStorage.removeItem('sruja-mcp-temporary')
  await expect(pending).rejects.toThrow()
})
