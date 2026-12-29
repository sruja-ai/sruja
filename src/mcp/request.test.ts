import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AuthApi, SignedIn } from '../io/firebaseAuth.ts'
import { shareServiceIs } from '../io/shareRequest.ts'
import { approvalFor, approvedRedirect, requestsFor, SignInNeeded } from './request.ts'

const issuer = 'https://share.example'
const callback = 'http://127.0.0.1:45678/callback/8v8SZAfS_u2G'
const state = 'random + ?&='
const params = (redirect_uri: string) => String(new URLSearchParams({ redirect_uri, state, resource: issuer + '/mcp', scope: 'diagram:read' }))
const approval = approvalFor(params(callback))!
const redirect = callback + '?' + new URLSearchParams({ state, iss: issuer, code: 'one-time' })
const user: SignedIn = { email: 'a@example.org', uid: 'user', hd: null }
const auth = (): AuthApi => ({
  available: true, current: () => user, idToken: async () => 'test-token',
  signInWithGithub: async () => null, signInWithGoogle: async () => null, signOut: async () => {},
  whenChanged: () => () => {},
})
const snapshot = {
  link: 'link', version: 2, createdAt: 123456, diagrams: [{ id: '0', name: 'Private', blocks: 1, connections: 0 }],
}

afterEach(() => {
  shareServiceIs(null)
  vi.unstubAllGlobals()
})

describe('MCP callback', () => {
  it.each([
    callback, 'http://localhost:1280/callback', 'http://[::1]:65535/oauth/callback',
    'https://claude.ai/api/mcp/auth_callback',
  ])('displays only an approved callback %s and keeps the original query', url => {
    expect(approvalFor(params(url))).toEqual({ request: params(url), callback: url, state })
  })

  it.each([
    'http://localhost/callback', 'http://127.1:8080/callback', 'http://127.0.0.1:0/callback', 'http://localhost:65536/callback',
    'http://localhost.example.com:1280/callback', 'http://other@localhost:1280/callback', 'http://[::2]:1280/callback',
    'https://claude.ai/api/mcp/auth_callback/', 'https://claude.ai@example.org/api/mcp/auth_callback', callback + '?return=other',
    callback + '#fragment', callback + '/extra', 'http://localhost:1280/../callback',
  ])('rejects a different address %s', url => expect(approvalFor(params(url))).toBeNull())

  it('requires one callback, one nonempty state and a matching, single-use response', () => {
    expect(approvalFor('redirect_uri=' + callback)).toBeNull()
    expect(approvalFor(params(callback) + '&state=extra')).toBeNull()
    expect(approvalFor(params(callback) + '&redirect_uri=' + callback)).toBeNull()
    expect(approvedRedirect(approval, redirect, issuer)).toBe(redirect)
    for (const value of [
      null, redirect.replace('45678', '45679'), redirect.replace('random', 'other'), redirect.replace('share.example', 'other.example'),
      redirect + '&state=bad', redirect + '&code=extra', redirect + '#extra', redirect.replace('one-time', ''),
    ]) expect(approvedRedirect(approval, value, issuer)).toBeNull()
  })
})

describe('MCP requests', () => {
  it('sends only the owner token and the chosen version reference to the configured service', async () => {
    shareServiceIs(issuer)
    const fetch = vi.fn().mockResolvedValueOnce(Response.json({ active: false, links: [] }))
      .mockResolvedValueOnce(Response.json(snapshot)).mockResolvedValueOnce(Response.json({ redirect }))
      .mockResolvedValueOnce(Response.json({ ok: true }))
    vi.stubGlobal('fetch', fetch)
    const api = requestsFor(auth(), user, new AbortController().signal)
    await api.choices()
    const version = await api.diagrams('link')
    await expect(api.approve(approval, version, 'missing')).rejects.toThrow()
    expect(fetch).toHaveBeenCalledTimes(2)
    await expect(api.approve(approval, version, '0')).resolves.toBe(redirect)
    await api.revoke()
    expect(fetch.mock.calls.map(call => call[0])).toEqual(['choices', 'diagrams?link=link', 'approve', 'revoke'].map(path => issuer + '/mcp/' + path))
    for (const [, options] of fetch.mock.calls) expect(options).toMatchObject({
      headers: { Authorization: 'Bearer test-token' }, referrerPolicy: 'no-referrer', credentials: 'omit', redirect: 'error', cache: 'no-store',
    })
    expect(JSON.parse(fetch.mock.calls[2]![1].body)).toEqual({ link: 'link', version: 2, createdAt: 123456, diagram: '0', request: params(callback) })
    expect(fetch.mock.calls[3]![1].body).toBe('{}')
  })

  it('submits only chosen decision keys and rejects selections outside the current diagram', async () => {
    shareServiceIs(issuer)
    const fetch = vi.fn().mockResolvedValueOnce(Response.json({ redirect }))
    vi.stubGlobal('fetch', fetch)
    const api = requestsFor(auth(), user, new AbortController().signal)
    const decisions = [{ key: 'one', target: 'diagram', statement: 'Run in one region.' }]
    const version = { ...snapshot, diagrams: [{ ...snapshot.diagrams[0]!, decisions }, { ...snapshot.diagrams[0]!, id: '1' }] }
    await expect(api.approve(approval, version, '0', false, ['one', 'one'])).rejects.toThrow()
    await expect(api.approve(approval, version, '1', false, ['one'])).rejects.toThrow()
    await expect(api.approve(approval, undefined, '', true, ['one'])).rejects.toThrow()
    await expect(api.approve(approval, version, '0', false, ['one'])).resolves.toBe(redirect)
    expect(fetch).toHaveBeenCalledOnce()
    expect(JSON.parse(fetch.mock.calls[0]![1].body)).toEqual({
      request: params(callback), link: 'link', version: 2, createdAt: 123456, diagram: '0', decisionKeys: ['one'],
    })
  })

  it('stops when the account changes before token delivery or before receiving a callback', async () => {
    shareServiceIs(issuer)
    const account = auth()
    const fetch = vi.fn(async () => {
      account.current = () => null
      return Response.json({ redirect })
    })
    vi.stubGlobal('fetch', fetch)
    const api = requestsFor(account, user, new AbortController().signal)
    const pending = api.approve(approval, snapshot, '0')
    account.current = () => ({ ...user, uid: 'someone else' })
    await expect(pending).rejects.toThrow()
    expect(fetch).not.toHaveBeenCalled()
    account.current = () => user
    await expect(api.approve(approval, snapshot, '0')).rejects.toThrow()
    expect(fetch).toHaveBeenCalledOnce()
  })

  it('forwards cancellation without newer AbortSignal methods', async () => {
    shareServiceIs(issuer)
    const session = new AbortController()
    vi.stubGlobal('AbortSignal', {})
    vi.stubGlobal('fetch', vi.fn(async (_url: string, { signal }: RequestInit) => {
      expect(signal?.aborted).toBe(false)
      session.abort()
      expect(signal?.aborted).toBe(true)
      return Response.json({ links: [], active: false })
    }))
    await expect(requestsFor(auth(), user, session.signal).choices()).rejects.toMatchObject({ name: 'AbortError' })
    expect(fetch).toHaveBeenCalledOnce()
  })

  it('tells the owner when a fresh sign-in is required', async () => {
    shareServiceIs(issuer)
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 401 })))
    const api = requestsFor(auth(), user, new AbortController().signal)
    await expect(api.choices()).rejects.toBeInstanceOf(SignInNeeded)
  })

  it('rejects stale links, refusal responses and cancelled sessions', async () => {
    shareServiceIs(issuer)
    const fetch = vi.fn().mockResolvedValueOnce(Response.json(snapshot)).mockResolvedValueOnce(new Response(null, { status: 403 }))
    vi.stubGlobal('fetch', fetch)
    const controller = new AbortController()
    const api = requestsFor(auth(), user, controller.signal)
    await expect(api.diagrams('other')).rejects.toThrow()
    await expect(api.approve(approval, snapshot, '0')).rejects.toThrow()
    controller.abort()
    await expect(api.revoke()).rejects.toThrow()
    expect(fetch).toHaveBeenCalledTimes(2)
  })
})
