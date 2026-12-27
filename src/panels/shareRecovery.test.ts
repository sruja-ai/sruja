import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { shareFetchIs, shareServiceIs } from '../io/share.ts'
import { emptyModel } from '../model/defaults.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { originOf, setOrigin, teamLinkRecordOf } from '../state/teamLinks.ts'
import type { ShareSheet, TeamPublish } from './share.ts'
import { madeTeamSheet, publishTeamUpdate, reloadLatestTeam, removeChannel, stopActiveShare, testChannel } from './shareFlows.ts'

const { idToken } = vi.hoisted(() => ({ idToken: vi.fn<() => Promise<string | null>>() }))
vi.mock('../io/firebaseAuth.ts', async (original) => ({ ...(await original<typeof import('../io/firebaseAuth.ts')>()), firebaseAuth: () => ({ idToken, current: () => ({ uid: 'owner' }) }) }))

const id = 'abcdefghijklmnop'
const diagramId = 'orders'
const until = '2027-04-01T00:00:00.000Z'
const team: TeamPublish = { url: 'https://example.invalid/team', version: 2, until, conflict: false, publishing: false, note: '', summary: null }
const link = { url: 'https://example.invalid/public', until, changed: false }
const origin = { share: id, version: 2 }
const request = vi.fn<typeof fetch>()
const entries = new Map<string, string>()
const storage = {
  getItem: (key: string) => entries.get(key) ?? null,
  setItem: (key: string, value: string) => void entries.set(key, value),
  removeItem: (key: string) => void entries.delete(key),
}

beforeEach(() => {
  entries.clear()
  setOrigin(diagramId, origin, storage)
  idToken.mockResolvedValue('session')
  shareServiceIs('https://service.invalid')
  shareFetchIs(request)
})

afterEach(() => {
  shareFetchIs(fetch)
  shareServiceIs(null)
  vi.restoreAllMocks()
  vi.resetAllMocks()
})

describe('stopping one link while the diagram has both kinds', () => {
  function open(mode: ShareSheet['mode']) {
    let sheet = madeTeamSheet({
      mode, link, ready: true, check: 'none', tooLarge: false, doing: 'sending', trouble: null, copying: 'copied',
      stopping: false, includeEvidence: false, canTeam: true, teamReady: true,
    }, team)
    const stopped = vi.fn()
    const stop = (teamId: string | null = id) => stopActiveShare({ mode, diagramId, teamId }, update => {
      sheet = update(sheet)
    }, stopped, storage)
    return { read: () => sheet, stopped, stop }
  }

  it('ignores a missing team ID and never falls back to stopping the public link', async () => {
    const publicStop = vi.spyOn(useDiagrams.getState(), 'stopSharing')
    const { read, stop } = open('team')
    const before = read()
    await stop(null)
    expect(read()).toBe(before)
    expect(request).not.toHaveBeenCalled()
    expect(publicStop).not.toHaveBeenCalled()
  })

  it('retains the team link and origin through sign-in failures until a retry succeeds', async () => {
    const { read, stopped, stop } = open('team')
    idToken.mockResolvedValueOnce(null)
    await stop()
    expect(request).not.toHaveBeenCalled()
    expect(read()).toMatchObject({ link, team, doing: 'nothing', trouble: expect.stringContaining('Sign in with Google') })

    request.mockResolvedValueOnce(Response.json({ error: 'word' }, { status: 403 }))
    await stop()
    expect(read()).toMatchObject({ link, team, doing: 'nothing', trouble: expect.stringContaining('Sign in again') })
    expect(originOf(diagramId, storage)).toEqual(origin)
    expect(stopped).not.toHaveBeenCalled()

    request.mockResolvedValueOnce(new Response(null, { status: 204 }))
    const pending = stop()
    expect(read()).toMatchObject({ doing: 'ending', stopping: false, trouble: null })
    await pending
    expect(request).toHaveBeenLastCalledWith(`https://service.invalid/s/${id}`, expect.objectContaining({ method: 'DELETE', headers: { Authorization: 'Bearer session' } }))
    expect(stopped).toHaveBeenCalledOnce()
    expect(originOf(diagramId, storage)).toBeNull()
    expect(read()).toMatchObject({ link, team: undefined, hooks: undefined, doing: 'nothing', copying: 'idle' })
  })

  it('leaves team settings alone when a public link stop fails and is retried', async () => {
    const { read, stopped, stop } = open('link')
    const hooks = read().hooks
    vi.spyOn(useDiagrams.getState(), 'stopSharing').mockResolvedValueOnce({ ok: false, reason: 'no-answer' }).mockResolvedValueOnce({ ok: true })
    await stop()
    expect(read()).toMatchObject({ link, doing: 'nothing', trouble: expect.stringContaining('may still work') })
    await stop()
    expect(read()).toMatchObject({ team, hooks, link: null, doing: 'nothing', trouble: null, copying: 'idle' })
    expect(originOf(diagramId, storage)).toEqual(origin)
    expect(stopped).not.toHaveBeenCalled()
    expect(idToken).not.toHaveBeenCalled()
  })
})

const update = { id, diagramId, team, title: 'Orders', note: 'Review queue', days: 90 as const }

it('keeps a conflict recoverable across sign-out and a refused reload', async () => {
  idToken.mockResolvedValue(null)
  const say = vi.fn()
  await publishTeamUpdate(update, say, storage)
  expect(say).toHaveBeenLastCalledWith(team, expect.stringContaining('Sign in with Google'))
  const conflict = { id, team: { ...team, conflict: true } }
  await reloadLatestTeam(conflict, say, storage)
  expect(say).toHaveBeenLastCalledWith(conflict.team, expect.stringContaining('Sign in with Google'))
  expect(request).not.toHaveBeenCalled()
  idToken.mockResolvedValue('other-workspace')
  request.mockResolvedValueOnce(Response.json({ error: 'team' }, { status: 403 }))
  await reloadLatestTeam(conflict, say, storage)
  expect(say).toHaveBeenLastCalledWith(conflict.team, expect.stringContaining('one Workspace'))
  expect(originOf(diagramId, storage)).toEqual(origin)
  expect(teamLinkRecordOf(id, storage)).toBeNull()
})

it('rebuilds a missing publish base from the copy’s origin and preserves it when the service refuses the update', async () => {
  const publishedAt = '2026-12-15T12:00:00.000Z'
  const root = { id: diagramId, model: emptyModel() }
  const prior = { diagrams: [root, { id: 'old', name: 'Retired', model: emptyModel() }] }
  const next = { diagrams: [root, { id: 'new', name: 'Queue', model: emptyModel() }] }
  const bundle = vi.spyOn(useDiagrams.getState(), 'toTeamJson').mockReturnValue(JSON.stringify(next))
  request.mockResolvedValueOnce(Response.json({ publishedAt, publishedBy: 'editor', diagram: prior }))
    .mockResolvedValueOnce(Response.json({ error: 'word' }, { status: 401 }))
  const say = vi.fn()
  await publishTeamUpdate({ ...update, team: { ...team, version: null } }, say, storage)
  expect(bundle).toHaveBeenCalledWith(false)
  expect(request.mock.calls.map(([url]) => url)).toEqual(['/versions/2', ''].map(path => `https://service.invalid/s/${id}${path}`))
  const put = request.mock.calls[1]?.[1]
  expect(put).toMatchObject({ method: 'PUT', headers: { 'If-Match': '2' } })
  expect(JSON.parse(String(put?.body))).toMatchObject({ diagram: next, landing: { diagram: 'new' } })
  const summary = say.mock.lastCall?.[0].summary
  expect(summary).toContain('+ drawing "Queue"')
  expect(summary).toContain('− drawing "Retired"')
  expect(say).toHaveBeenLastCalledWith(expect.objectContaining({ publishing: false }), expect.stringContaining('Sign in again'))
  expect(teamLinkRecordOf(id, storage)).toMatchObject({ version: 2, diagramJson: JSON.stringify(prior) })
  expect(originOf(diagramId, storage)).toEqual(origin)
})

it('does not discard a channel or a draft URL on sign-out or refused removal', async () => {
  const hooks = { url: 'https://example.invalid/draft', adding: false, trouble: null, list: [{ n: 4, host: 'example.invalid', last4: '1234', failures: 0, disabled: false }] }
  const channel = { id, n: 4, hooks }
  const say = vi.fn()
  idToken.mockResolvedValue(null)
  for (const action of [testChannel, removeChannel]) {
    await action(channel, say)
    expect(say).toHaveBeenCalledExactlyOnceWith({ ...hooks, trouble: expect.stringContaining('Sign in with Google') })
    say.mockClear()
  }
  expect(request).not.toHaveBeenCalled()
  idToken.mockResolvedValue('session')
  request.mockResolvedValueOnce(Response.json({ error: 'team' }, { status: 403 }))
  await removeChannel(channel, say)
  expect(request).toHaveBeenCalledOnce()
  expect(say).toHaveBeenCalledExactlyOnceWith({ ...hooks, trouble: expect.stringContaining('one Workspace') }, 'team')
})
