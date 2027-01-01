import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AuthApi, SignedIn } from '../io/firebaseAuth.ts'
import { shareServiceIs } from '../io/shareRequest.ts'
import { approvalFor, approvedRedirect, ConflictError, requestsFor, SignInNeeded } from './request.ts'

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
    'https://chatgpt.com/connector/oauth/JZr30P1cyix_',
    'https://claude.ai/api/mcp/auth_callback', 'https://chatgpt.com/connector_platform_oauth_redirect',
  ])('displays only an approved callback %s and keeps the original query', url => {
    expect(approvalFor(params(url))).toEqual({ request: params(url), callback: url, state })
  })

  it.each([
    'http://localhost/callback', 'http://127.1:8080/callback', 'http://127.0.0.1:0/callback', 'http://localhost:65536/callback',
    'http://localhost.example.com:1280/callback', 'http://other@localhost:1280/callback', 'http://[::2]:1280/callback',
    'https://claude.ai/api/mcp/auth_callback/', 'https://claude.ai@example.org/api/mcp/auth_callback', callback + '?return=other',
    'https://chatgpt.com/connector_platform_oauth_redirect/', 'https://chatgpt.com/connector_platform_oauth_redirect?x',
    'https://chatgpt.com.example/connector_platform_oauth_redirect', 'https://chatgpt.com/connector/oauth/other',
    'https://chatgpt.com/connector/oauth/JZr30P1cyix_/', 'https://chatgpt.com/connector/oauth/JZr30P1cyix_?next=x', 'https://chatgpt.com/connector/oauth/JZr30P1cyix_#x',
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

  it('binds selected diagrams and decisions to each version and flags reader access in either position', async () => {
    shareServiceIs(issuer)
    const fetch = vi.fn().mockResolvedValueOnce(Response.json({ redirect })).mockResolvedValueOnce(Response.json({ redirect }))
    vi.stubGlobal('fetch', fetch)
    const api = requestsFor(auth(), user, new AbortController().signal)
    const decisions = [{ key: 'k', target: 'diagram', statement: 'Private statement' }]
    const owned = { ...snapshot, diagrams: [...snapshot.diagrams, { ...snapshot.diagrams[0]!, id: '1', decisions }] }
    const reader = { ...snapshot, delegated: true, link: 'other', version: 4 }
    const extra = { snapshot: owned, diagram: '1', decisionKeys: ['k'] }
    await api.approve(approval, owned, '0', false, [], [extra, { snapshot: reader, diagram: '0', decisionKeys: [] }])
    const delegated = { link: 'other', version: 4, createdAt: 123456, diagram: '0', delegated: true }
    const related = { link: 'link', version: 2, createdAt: 123456, diagram: '1', decisionKeys: ['k'] }
    expect(JSON.parse(fetch.mock.calls[0]![1].body)).toEqual({
      request: params(callback), link: 'link', version: 2, createdAt: 123456, diagram: '0', related: [related, delegated],
    })
    await api.approve(approval, reader, '0', false, [], [extra])
    expect(JSON.parse(fetch.mock.calls[1]![1].body)).toEqual({ request: params(callback), ...delegated, related: [related] })
  })

  it('refuses duplicate, stale or excessive context and reader decisions before submitting', async () => {
    shareServiceIs(issuer)
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    const api = requestsFor(auth(), user, new AbortController().signal)
    const decisions = Array.from({ length: 20 }, (_, index) => ({ key: String(index), target: 'diagram', statement: 'Decision' }))
    const owned = { ...snapshot, diagrams: [...snapshot.diagrams, { ...snapshot.diagrams[0]!, id: '1', decisions }] }
    const extra = { snapshot: owned, diagram: '1', decisionKeys: [] }
    for (const related of [
      [extra, extra], [{ ...extra, diagram: '0' }], [{ ...extra, snapshot: { ...owned, version: 3 } }],
      [{ ...extra, decisionKeys: ['0'], snapshot: { ...owned, link: 'other', delegated: true } }],
      Array.from({ length: 6 }, (_, index) => ({ ...extra, snapshot: { ...owned, link: String(index) } })),
    ]) await expect(api.approve(approval, owned, '0', false, [], related)).rejects.toThrow()
    await expect(api.approve(approval, undefined, '', true, [], [extra])).rejects.toThrow()
    await expect(api.approve(approval, { ...owned, delegated: true }, '1', false, ['0'])).rejects.toThrow()
    const more = { ...owned, link: 'other', diagrams: [{ ...snapshot.diagrams[0]!, decisions: [{ ...decisions[0]!, key: 'extra' }] }] }
    await expect(api.approve(approval, more, '0', false, ['extra'], [{ ...extra, decisionKeys: decisions.map(d => d.key) }])).rejects.toThrow()
    expect(fetch).not.toHaveBeenCalled()
  })

  it('honours restrictions on proposals for any selected diagram and still allows a private draft alone', async () => {
    shareServiceIs(issuer)
    const fetch = vi.fn().mockResolvedValueOnce(Response.json({ redirect }))
    vi.stubGlobal('fetch', fetch)
    const api = requestsFor(auth(), user, new AbortController().signal)
    const readOnly = { ...snapshot, link: 'other', proposalsAllowed: false }
    await expect(api.approve(approval, readOnly, '0', true)).rejects.toThrow()
    await expect(api.approve(approval, snapshot, '0', true, [], [{ snapshot: readOnly, diagram: '0', decisionKeys: [] }])).rejects.toThrow()
    expect(fetch).not.toHaveBeenCalled()
    await expect(api.approve(approval, undefined, '', true)).resolves.toBe(redirect)
  })

  it('sends the owner’s audience revision for enable and revoke and refuses ineligible diagrams', async () => {
    shareServiceIs(issuer)
    const fetch = vi.fn().mockResolvedValueOnce(Response.json({ ok: true })).mockResolvedValueOnce(Response.json({ ok: true }))
      .mockResolvedValueOnce(new Response(null, { status: 409 }))
    vi.stubGlobal('fetch', fetch)
    const api = requestsFor(auth(), user, new AbortController().signal)
    const owned = { ...snapshot, accessRevision: 'audience', diagrams: [{ ...snapshot.diagrams[0]!, readersEnabled: false }] }
    for (const version of [{ ...owned, delegated: true }, { ...owned, accessRevision: undefined }, { ...owned, diagrams: snapshot.diagrams }]) {
      await expect(api.delegate(version, '0', true)).rejects.toThrow()
    }
    expect(fetch).not.toHaveBeenCalled()
    for (const enabled of [true, false]) {
      await api.delegate({ ...owned, diagrams: [{ ...owned.diagrams[0]!, readersEnabled: !enabled }] }, '0', enabled)
      const [address, options] = fetch.mock.calls.at(-1)!
      expect(address).toBe(issuer + '/mcp/delegation')
      expect(JSON.parse(options.body)).toEqual({ link: 'link', version: 2, createdAt: 123456, diagram: '0', enabled, accessRevision: 'audience' })
    }
    await expect(api.delegate(owned, '0', true)).rejects.toThrow()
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

  it('loads and updates workspace MCP policy with revision checks and conflict errors', async () => {
    shareServiceIs(issuer)
    const policy = { domain: 'example.org', access: 'delegated' as const, decisions: true, proposals: false, canManage: true, revision: 'rev-1' }
    const updated = { ...policy, access: 'owners' as const, proposals: true, revision: 'rev-2' }
    const fetch = vi.fn()
      .mockResolvedValueOnce(Response.json(policy))
      .mockResolvedValueOnce(Response.json(updated))
      .mockResolvedValueOnce(new Response(null, { status: 409 }))
      .mockResolvedValueOnce(Response.json({ ...policy, access: 'invalid' }))
    vi.stubGlobal('fetch', fetch)
    const api = requestsFor(auth(), user, new AbortController().signal)
    await expect(api.policy()).resolves.toEqual(policy)
    const [getUrl, getOptions] = fetch.mock.calls[0]!
    expect(getUrl).toBe(issuer + '/mcp/policy')
    expect(getOptions).toMatchObject({
      method: 'GET',
      headers: { Authorization: 'Bearer test-token' },
      referrerPolicy: 'no-referrer', credentials: 'omit', redirect: 'error', cache: 'no-store',
    })
    expect(getOptions.body).toBeUndefined()
    await expect(api.updatePolicy({ ...updated, revision: policy.revision, domain: 'ignored', canManage: false } as typeof updated)).resolves.toEqual(updated)
    const [postUrl, postOptions] = fetch.mock.calls[1]!
    expect(postUrl).toBe(issuer + '/mcp/policy')
    expect(postOptions).toMatchObject({
      method: 'POST',
      headers: { Authorization: 'Bearer test-token', 'Content-Type': 'application/json' },
      referrerPolicy: 'no-referrer', credentials: 'omit', redirect: 'error', cache: 'no-store',
    })
    expect(JSON.parse(postOptions.body)).toEqual({ access: 'owners', decisions: true, proposals: true, revision: 'rev-1' })
    await expect(api.updatePolicy({ access: 'off', decisions: false, proposals: false, revision: 'rev-1' })).rejects.toBeInstanceOf(ConflictError)
    await expect(api.policy()).rejects.toThrow()
    await expect(api.updatePolicy({ access: 'bad' as 'off', decisions: false, proposals: false, revision: 'rev-2' })).rejects.toThrow()
    expect(fetch).toHaveBeenCalledTimes(4)
  })
})
