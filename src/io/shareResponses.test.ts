import { endTeamShare } from './ownedShares.ts'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { addTeamHook, listTeamHooks, removeTeamHook, sendTeamShare, testTeamHook } from './teamPublish.ts'
import {
  fetchTeamHead,
  fetchTeamShare,
  fetchTeamVersion,
  fetchTeamVersions,
  listWatching,
  unwatchTeam,
  watchTeam,
  shareFetchIs,
  shareServiceIs,
} from './share.ts'

const SERVICE = 'https://share.example'
const ID = 'abcdefghijklmnop'
const TOKEN = 'a-token'
const EPOCH = '2027-12-12T09:30:00.000Z'
const HOOK_URL = 'https://hooks.slack.com/services/ABCD/wxyz'
const SHARE = { title: 'Team link', days: 90 as const, diagram: { blocks: [] }, note: 'Added a queue', summary: '+ A queue', lastSeen: 3 }

function mockService(answer: (request: Request) => Response | Promise<Response>) {
  const asked: Request[] = []
  shareFetchIs(async (input, init) => {
    const request = new Request(input, init)
    asked.push(request)
    return answer(request)
  })
  return asked
}

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

const teamCalls = {
  publish: () => sendTeamShare(ID, SHARE, TOKEN),
  open: () => fetchTeamShare(ID, TOKEN),
  stop: () => endTeamShare(ID, TOKEN),
  head: () => fetchTeamHead(ID, TOKEN),
  history: () => fetchTeamVersions(ID, TOKEN),
  version: () => fetchTeamVersion(ID, 2, TOKEN),
  watch: () => watchTeam(ID, TOKEN),
  unwatch: () => unwatchTeam(ID, TOKEN),
  watching: () => listWatching(TOKEN),
  addHook: () => addTeamHook(ID, HOOK_URL, TOKEN),
  hooks: () => listTeamHooks(ID, TOKEN),
  removeHook: () => removeTeamHook(ID, 1, TOKEN),
  testHook: () => testTeamHook(ID, 1, TOKEN),
}

beforeEach(() => {
  shareServiceIs(SERVICE)
})

afterEach(() => {
  shareFetchIs((input, init) => globalThis.fetch(input, init))
  shareServiceIs(null)
})

describe.each(Object.entries(teamCalls))('team request %s', (name, call) => {
  it('skips the request when sharing is disabled', async () => {
    shareServiceIs('')
    const requests = mockService(() => json(500, {}))
    expect(await call()).toEqual({ ok: false, reason: 'no-answer' })
    expect(requests).toHaveLength(0)
  })

  it('reports a network failure separately from an access refusal', async () => {
    mockService(() => { throw new TypeError('offline') })
    expect(await call()).toEqual({ ok: false, reason: 'no-answer' })
    mockService(() => json(403, { error: 'team' }))
    expect(await call()).toEqual({ ok: false, reason: 'team', ...(name === 'stop' ? { status: 403 } : {}) })
  })
})

describe('team service response validation', () => {
  it('does not pass through an unknown error code', async () => {
    mockService(() => json(500, { error: 'bogus' }))
    expect(await teamCalls.open()).toEqual({ ok: false, reason: 'bad-answer' })
  })

  it.each([
    ['publish', { expiresAt: EPOCH, mode: 'team' }],
    ['open', { title: 'Missing expiry' }],
    ['head', { publishedAt: EPOCH }],
    ['head', { version: 2 }],
    ['history', { history: [] }],
    ['version', { publishedBy: 'a@example.org' }],
    ['version', { publishedAt: EPOCH }],
    ['watching', { watched: [] }],
    ['addHook', { host: 'hooks.slack.com', last4: 'wxyz' }],
    ['hooks', { channels: [] }],
    ['testHook', { sent: false }],
  ] as const)('rejects invalid JSON and incomplete success responses for %s (%j)', async (name, body) => {
    mockService(() => new Response('not JSON'))
    expect(await teamCalls[name]()).toEqual({ ok: false, reason: 'bad-answer' })
    mockService(() => json(200, body))
    expect(await teamCalls[name]()).toEqual({ ok: false, reason: 'bad-answer' })
  })

  it('keeps version preconditions out of the diagram payload', async () => {
    const requests = mockService(() => json(200, { id: ID, expiresAt: EPOCH, mode: 'team' }))
    const landing = { diagram: 'top', block: 'q' }
    expect(await sendTeamShare(ID, { ...SHARE, landing }, TOKEN)).toEqual({
      ok: true, value: { id: ID, expiresAt: EPOCH, mode: 'team' },
    })
    const request = requests[0]!
    expect(request.headers.get('If-Match')).toBe('3')
    expect(await request.json()).toEqual({
      title: SHARE.title, days: SHARE.days, diagram: SHARE.diagram, note: SHARE.note, summary: SHARE.summary, landing,
    })
  })

  it('accepts older team replies without optional fields', async () => {
    mockService(() => json(200, { expiresAt: EPOCH }))
    expect(await teamCalls.open()).toStrictEqual({ ok: true, value: { diagram: null, expiresAt: EPOCH, title: '' } })
    mockService(() => json(200, { publishedAt: EPOCH, publishedBy: 'a@example.org' }))
    expect(await teamCalls.version()).toStrictEqual({
      ok: true, value: { diagram: null, note: '', publishedAt: EPOCH, publishedBy: 'a@example.org', summary: '' },
    })
  })

  it.each([204, 404])('treats DELETE status %i as a stopped link', async status => {
    const requests = mockService(() => new Response(null, { status }))
    expect(await teamCalls.stop()).toEqual({ ok: true, value: undefined })
    expect(requests.map(request => [request.method, request.url, request.headers.get('Authorization')]))
      .toEqual([['DELETE', `${SERVICE}/s/${ID}`, `Bearer ${TOKEN}`]])
  })

  it('accepts a diagram landing without a block', async () => {
    const head = { version: 2, publishedAt: EPOCH, landing: { diagram: 'top' } }
    mockService(() => json(200, head))
    expect(await teamCalls.head()).toEqual({ ok: true, value: { ...head, note: '' } })
  })

  it.each([[{ diagram: '', block: 'q' }], [{ diagram: 'top', block: 7 }], [[]]])('ignores invalid landing %j', async landing => {
    mockService(() => json(200, { version: 2, publishedAt: EPOCH, landing }))
    expect(await teamCalls.head()).toStrictEqual({ ok: true, value: { version: 2, publishedAt: EPOCH, note: '' } })
  })

  it('preserves delivery failures and the disabled flag', async () => {
    const hook = { n: 1, host: 'hooks.slack.com', last4: 'wxyz', failures: 2, disabled: true }
    mockService(() => json(200, hook))
    expect(await teamCalls.addHook()).toEqual({ ok: true, value: hook })
  })
})
