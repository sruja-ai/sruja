import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { shareFetchIs, shareServiceIs } from '../io/share.ts'
import { model, node } from '../testing/fixtures.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { originOf, setTeamLinkRecord, teamLinkRecordOf } from '../state/teamLinks.ts'
import type { TeamLinkRecord } from '../state/teamLinks.ts'
import type { TeamPublish } from './share.ts'
import { publishTeamUpdate, reloadLatestTeam } from './shareFlows.ts'

const { idToken } = vi.hoisted(() => ({ idToken: vi.fn<() => Promise<string | null>>() }))
vi.mock('../io/firebaseAuth.ts', () => ({ firebaseAuth: () => ({ idToken, current: () => ({ uid: 'owner' }) }) }))

const id = 'abcdefghijklmnop'
const diagramId = 'orders'
const publishedAt = '2026-12-15T12:00:00.000Z'
const republishedAt = '2026-12-20T09:00:00.000Z'
const until = '2027-03-01T00:00:00.000Z'
const later = '2027-06-01T00:00:00.000Z'
const team: TeamPublish = { url: 'https://example.invalid/team', version: 2, until, conflict: false, publishing: false, note: 'Review queue', summary: null }
const update = { id, diagramId, title: 'Orders', note: 'Review queue', days: 90 as const, team }

// What the link carried at version 2, and what this browser would publish now: the drawing gains its store, then its cache.
const atTwo = { diagrams: [{ id: diagramId, name: 'Orders', model: model([node('orders-api', 'service')]) }] }
const withDb = { diagrams: [{ id: diagramId, name: 'Orders', model: model([node('orders-api', 'service'), node('orders-db', 'database')]) }] }
const withCache = { diagrams: [{ id: diagramId, name: 'Orders', model: model([node('orders-api', 'service'), node('orders-db', 'database'), node('orders-cache', 'cache')]) }] }

const recordAt = (version: number, diagramJson: string): TeamLinkRecord => ({
  version, note: 'Review queue', summary: '+ orders-db (database)', diagramJson, publishedAt, title: 'Orders', days: 90, publisherUid: 'owner',
})

const request = vi.fn<typeof fetch>()
const entries = new Map<string, string>()
const storage = {
  getItem: (key: string) => entries.get(key) ?? null,
  setItem: (key: string, value: string) => void entries.set(key, value),
  removeItem: (key: string) => void entries.delete(key),
}

beforeEach(() => {
  entries.clear()
  idToken.mockResolvedValue('session')
  shareServiceIs('https://service.invalid')
  shareFetchIs(request)
})

afterEach(() => {
  shareFetchIs((input, init) => globalThis.fetch(input, init))
  shareServiceIs(null)
  vi.restoreAllMocks()
  vi.resetAllMocks()
})

it('publishes the diagram that was open when Publish was pressed, whatever is opened while it waits', async () => {
  setTeamLinkRecord(id, recordAt(2, JSON.stringify(atTwo)), storage)
  const packed = vi.spyOn(useDiagrams.getState(), 'toTeamJson').mockReturnValue(JSON.stringify(withDb))
  const other = { diagrams: [{ id: 'payroll', name: 'Payroll', model: model([node('salaries', 'database')]) }] }
  idToken.mockImplementationOnce(async () => {
    packed.mockReturnValue(JSON.stringify(other))
    return 'session'
  })
  request.mockResolvedValueOnce(Response.json({ id, mode: 'team', title: 'Orders', expiresAt: later, version: 3, publishedAt: republishedAt }))
  await publishTeamUpdate(update, vi.fn(), storage)
  expect(JSON.parse(String(request.mock.calls[0]?.[1]?.body))).toMatchObject({ diagram: withDb })
  expect(teamLinkRecordOf(id, storage)).toMatchObject({ version: 3, diagramJson: JSON.stringify(withDb) })
})

describe('recovering from a team version conflict', () => {
  it('requests sign-in before publishing or reloading without a token', async () => {
    idToken.mockResolvedValue(null)
    const say = vi.fn()
    await publishTeamUpdate(update, say, storage)
    expect(say).toHaveBeenLastCalledWith({ ...team, publishing: false }, expect.stringContaining('Workspace'))
    const conflicted: TeamPublish = { ...team, conflict: true, summary: '+ orders-db (database)' }
    await reloadLatestTeam({ id, team: conflicted }, say, storage)
    expect(say).toHaveBeenLastCalledWith(conflicted, expect.stringContaining('Workspace'))
    expect(request).not.toHaveBeenCalled()
    expect(teamLinkRecordOf(id, storage)).toBeNull()
  })

  it('preserves the last known version after a conflict and a refused reload', async () => {
    setTeamLinkRecord(id, recordAt(2, JSON.stringify(atTwo)), storage)
    vi.spyOn(useDiagrams.getState(), 'toTeamJson').mockReturnValue(JSON.stringify(withDb))
    request.mockResolvedValueOnce(Response.json({ error: 'version' }, { status: 409 }))
    const say = vi.fn()
    await publishTeamUpdate(update, say, storage)
    expect(request).toHaveBeenCalledOnce()
    const put = request.mock.calls[0]?.[1]
    expect(put).toMatchObject({ method: 'PUT', headers: expect.objectContaining({ 'If-Match': '2', Authorization: 'Bearer session' }) })
    expect(JSON.parse(String(put?.body))).toMatchObject({ diagram: withDb, note: 'Review queue' })
    const conflicted: TeamPublish = say.mock.lastCall?.[0]
    expect(conflicted).toMatchObject({ publishing: false, conflict: true, summary: expect.stringContaining('+ orders-db') })
    expect(teamLinkRecordOf(id, storage)).toMatchObject({ version: 2, diagramJson: JSON.stringify(atTwo) })

    request.mockResolvedValueOnce(Response.json({ error: 'team' }, { status: 403 }))
    await reloadLatestTeam({ id, team: conflicted }, say, storage)
    expect(say).toHaveBeenLastCalledWith(conflicted, expect.stringContaining('one Workspace'))
    expect(teamLinkRecordOf(id, storage)).toMatchObject({ version: 2, diagramJson: JSON.stringify(atTwo) })
  })

  it('opens the latest version alongside the local drawing and clears the conflict', async () => {
    setTeamLinkRecord(id, recordAt(2, JSON.stringify(atTwo)), storage)
    request.mockResolvedValueOnce(Response.json({ version: 4, expiresAt: later, title: 'Orders', diagram: withCache }))
    const openTeamVersion = vi.spyOn(useDiagrams.getState(), 'openTeamVersion').mockResolvedValue(true)
    const say = vi.fn()
    const conflicted: TeamPublish = { ...team, conflict: true }
    await reloadLatestTeam({ id, team: conflicted }, say, storage)
    expect(openTeamVersion).toHaveBeenCalledExactlyOnceWith(id, 4, JSON.stringify(withCache), expect.any(Function))
    expect(say).toHaveBeenCalledExactlyOnceWith({ ...conflicted, until: later, version: 4, conflict: false, summary: null }, expect.stringContaining('beside this one'))
    expect(teamLinkRecordOf(id, storage)).toMatchObject({
      version: 4, note: 'Review queue', title: 'Orders', days: 90, diagramJson: JSON.stringify(withCache), publishedAt,
    })
  })

  it('records and opens nothing when the sheet closed while the latest was on its way', async () => {
    setTeamLinkRecord(id, recordAt(2, JSON.stringify(atTwo)), storage)
    request.mockResolvedValueOnce(Response.json({ version: 4, expiresAt: later, title: 'Orders', diagram: withCache }))
    const openTeamVersion = vi.spyOn(useDiagrams.getState(), 'openTeamVersion').mockResolvedValue(true)
    const say = vi.fn()
    await reloadLatestTeam({ id, team, isWanted: () => false }, say, storage)
    expect(openTeamVersion).not.toHaveBeenCalled()
    expect(say).not.toHaveBeenCalled()
    expect(teamLinkRecordOf(id, storage)).toMatchObject({ version: 2, diagramJson: JSON.stringify(atTwo) })
  })

  it('leaves the record alone when the sheet closed while the latest was being opened', async () => {
    setTeamLinkRecord(id, recordAt(2, JSON.stringify(atTwo)), storage)
    request.mockResolvedValueOnce(Response.json({ version: 4, expiresAt: later, title: 'Orders', diagram: withCache }))
    let wanted = true
    vi.spyOn(useDiagrams.getState(), 'openTeamVersion').mockImplementation(async () => (wanted = false))
    const say = vi.fn()
    await reloadLatestTeam({ id, team, isWanted: () => wanted }, say, storage)
    expect(say).not.toHaveBeenCalled()
    expect(teamLinkRecordOf(id, storage)).toMatchObject({ version: 2, diagramJson: JSON.stringify(atTwo) })
  })

  it('keeps the conflict and the version last published when the latest cannot be opened', async () => {
    setTeamLinkRecord(id, recordAt(2, JSON.stringify(atTwo)), storage)
    request.mockResolvedValueOnce(Response.json({ version: 4, expiresAt: later, title: 'Orders', diagram: withCache }))
    vi.spyOn(useDiagrams.getState(), 'openTeamVersion').mockResolvedValue(false)
    const say = vi.fn()
    const conflicted: TeamPublish = { ...team, conflict: true }
    await reloadLatestTeam({ id, team: conflicted }, say, storage)
    expect(say).toHaveBeenCalledExactlyOnceWith(conflicted, expect.stringContaining('could not be opened'))
    expect(teamLinkRecordOf(id, storage)).toMatchObject({ version: 2, diagramJson: JSON.stringify(atTwo) })
  })

  it('publishes the next version on the recovered record', async () => {
    setTeamLinkRecord(id, recordAt(4, JSON.stringify(withDb)), storage)
    vi.spyOn(useDiagrams.getState(), 'toTeamJson').mockReturnValue(JSON.stringify(withCache))
    request.mockResolvedValueOnce(Response.json({ id, mode: 'team', title: 'Orders', expiresAt: later, version: 5, publishedAt: republishedAt }))
    const say = vi.fn()
    await publishTeamUpdate({ ...update, team: { ...team, version: 4 } }, say, storage)
    expect(request).toHaveBeenCalledOnce()
    const put = request.mock.calls[0]?.[1]
    expect(put).toMatchObject({ method: 'PUT', headers: expect.objectContaining({ 'If-Match': '4' }) })
    expect(JSON.parse(String(put?.body))).toMatchObject({ diagram: withCache, landing: { diagram: diagramId, block: 'orders-cache' } })
    expect(say).toHaveBeenLastCalledWith(
      {
        url: 'https://example.invalid/team', until: later, version: 5, publishing: false, conflict: false,
        note: 'Review queue', summary: expect.stringContaining('+ orders-cache'),
      },
      null,
    )
    expect(originOf(diagramId, storage)).toEqual({ share: id, version: 5 })
    expect(teamLinkRecordOf(id, storage)).toMatchObject({
      version: 5, note: 'Review queue', title: 'Orders', days: 90, publisherUid: 'owner',
      diagramJson: JSON.stringify(withCache), publishedAt: republishedAt,
    })
  })
})

describe('reloading an older team response without a version', () => {
  it('uses the sheet version and restores defaults if local storage was cleared', async () => {
    request.mockResolvedValueOnce(Response.json({ expiresAt: later, diagram: withDb }))
    const open = vi.spyOn(useDiagrams.getState(), 'openTeamVersion').mockResolvedValue(true)
    const say = vi.fn()
    await reloadLatestTeam({ id, team }, say, storage)
    expect(open).toHaveBeenCalledExactlyOnceWith(id, 2, JSON.stringify(withDb), expect.any(Function))
    expect(teamLinkRecordOf(id, storage)).toMatchObject({
      version: 2, note: '', summary: '', title: '', days: 90, diagramJson: JSON.stringify(withDb),
    })
    expect(say).toHaveBeenCalledExactlyOnceWith({ ...team, until: later }, expect.stringContaining('beside this one'))
  })

  it('prefers the stored version and title to stale sheet metadata', async () => {
    setTeamLinkRecord(id, recordAt(4, JSON.stringify(withDb)), storage)
    request.mockResolvedValueOnce(Response.json({ expiresAt: later, diagram: withCache }))
    const open = vi.spyOn(useDiagrams.getState(), 'openTeamVersion').mockResolvedValue(true)
    await reloadLatestTeam({ id, team }, vi.fn(), storage)
    expect(open).toHaveBeenCalledExactlyOnceWith(id, 4, JSON.stringify(withCache), expect.any(Function))
    expect(teamLinkRecordOf(id, storage)).toMatchObject({ title: 'Orders', version: 4 })
  })

  it('does not invent a version when neither local nor remote state has one', async () => {
    request.mockResolvedValueOnce(Response.json({ expiresAt: later, diagram: withDb }))
    const open = vi.spyOn(useDiagrams.getState(), 'openTeamVersion').mockResolvedValue(true)
    const say = vi.fn()
    await reloadLatestTeam({ id, team: { ...team, version: null } }, say, storage)
    expect(open).not.toHaveBeenCalled()
    expect(teamLinkRecordOf(id, storage)).toBeNull()
    expect(say).toHaveBeenCalledExactlyOnceWith({ ...team, version: null }, expect.stringContaining('could not be opened'))
  })
})
