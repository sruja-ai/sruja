import { afterEach, expect, it, vi } from 'vitest'
import { model, node } from '../testing/fixtures.ts'
import { shareFetchIs, shareServiceIs } from './shareRequest.ts'
import { portfolioFacts, portfolioReport } from './portfolio.ts'
import { taskWorkload } from './taskWorkload.ts'
import { workspacePortfolio } from './workspacePortfolio.ts'

const diagram = model([node('api', 'service')])
const listing = (n: number) => Response.json({
  total: n, systems: Array.from({ length: n }, (_, i) => ({ id: String(i).padStart(16, 'a'), title: 'System ' + i, version: 1 })),
})
const file = (version: number, value: unknown = diagram) => Response.json({ version, expiresAt: '2027-01-01', diagram: value })
afterEach(() => { shareServiceIs(null); shareFetchIs(globalThis.fetch) })

it('marks inaccessible, changed and malformed results without opening or reporting their bodies', async () => {
  shareServiceIs('https://share.example')
  const fetch = vi.fn().mockResolvedValueOnce(listing(4))
    .mockResolvedValueOnce(file(1))
    .mockResolvedValueOnce(Response.json({ error: 'restricted' }, { status: 403 }))
    .mockResolvedValueOnce(file(2))
    .mockResolvedValueOnce(file(1, { version: 999 }))
  shareFetchIs(fetch)
  const progress = vi.fn()
  const report = await workspacePortfolio('private', () => true, progress)
  expect(progress).toHaveBeenLastCalledWith(4, 4)
  expect(report).toMatchObject({ complete: false, unavailable: 2 })
  expect(report?.systems.map(s => [s.version, s.incomplete]).sort()).toEqual([[1, false], [2, true]])
  expect(JSON.stringify(report)).not.toContain('private')
})

it('discards a scan on account change and starts at most three design reads at once', async () => {
  shareServiceIs('https://share.example')
  let active = true
  const fetch = vi.fn().mockResolvedValueOnce(listing(10)).mockImplementation(async () => {
    await Promise.resolve()
    active = false
    return file(1)
  })
  shareFetchIs(fetch)
  const progress = vi.fn()
  expect(await workspacePortfolio('token', () => active, progress)).toBeNull()
  expect(fetch).toHaveBeenCalledTimes(4)
  expect(progress).not.toHaveBeenCalled()
})

it('covers 100 published systems across five directory pages and checks every design with the same account', async () => {
  shareServiceIs('https://share.example')
  const visited = new Set<string>()
  const discussions = new Set<string>()
  const pages: number[] = []
  shareFetchIs(async (url, init) => {
    const path = new URL(String(url))
    expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer member')
    if (path.pathname === '/directory') {
      const at = Number(path.searchParams.get('cursor'))
      pages.push(at)
      return Response.json({
        systems: Array.from({ length: 20 }, (_, offset) => ({ id: String(at + offset).padStart(16, 'a'), title: 'System ' + (at + offset), version: 1 })),
        total: 100, cursor: at < 80 ? String(at + 20) : undefined,
      })
    }
    if (path.pathname.endsWith('/feedback')) {
      expect(path.searchParams.get('view')).toBe('tasks')
      discussions.add(path.pathname)
      return Response.json({ tasks: [
        { owner: 'Duty team', due: '2020-01-10', version: 1 },
        { owner: 'Reviewer ' + discussions.size, due: '2099-01-10', version: 1 },
      ] })
    }
    visited.add(path.pathname)
    return file(1)
  })
  const report = await workspacePortfolio('member', () => true, () => {}, true)
  expect(pages).toEqual([0, 20, 40, 60, 80])
  expect(visited.size).toBe(100)
  expect(discussions.size).toBe(100)
  if (!report) throw new Error('Expected a directory report')
  const { owners } = taskWorkload(report.systems, new Date(2027, 0, 1).getTime())
  expect(owners).toHaveLength(101)
  expect(owners[0]).toMatchObject({ owner: 'Duty team', systems: 100, open: 100, overdue: 100 })
  const exported = portfolioReport(report, portfolioFacts(report, 3, 100), 3, 100)
  expect(exported.systems.every(row => row.openFollowUps === 2)).toBe(true)
  expect(JSON.stringify(exported)).not.toContain('Duty team')
  expect(JSON.stringify(exported)).not.toContain('Reviewer ')
  expect(report?.complete).toBe(true)
  expect(report?.systems).toHaveLength(100)
})

it('keeps unknown discussion coverage distinct from an empty list of open tasks', async () => {
  shareServiceIs('https://share.example')
  for (const [body, expected] of [
    [{ threads: [] }, null],
    [{ tasks: [{ owner: 'Ops', due: '2027-02-29', version: 1 }] }, null],
    [{ tasks: [] }, []],
  ] as const) {
    const fetch = vi.fn().mockResolvedValueOnce(listing(1)).mockResolvedValueOnce(file(1)).mockResolvedValueOnce(Response.json(body))
    shareFetchIs(fetch)
    const report = await workspacePortfolio('private', () => true, vi.fn(), true)
    expect(report?.systems[0]?.tasks).toEqual(expected)
    expect(report?.complete).toBe(expected !== null)
    expect(fetch).toHaveBeenLastCalledWith(expect.stringContaining('/feedback?view=tasks'), expect.objectContaining({
      headers: { Authorization: 'Bearer private' },
    }))
  }
})

it('discards open tasks if accounts change while reading them', async () => {
  shareServiceIs('https://share.example')
  let active = true
  const fetch = vi.fn().mockResolvedValueOnce(listing(1)).mockResolvedValueOnce(file(1)).mockImplementationOnce(async () => {
    active = false
    return Response.json({ tasks: [{ owner: 'Ops', due: '2027-03-02', version: 1 }] })
  })
  shareFetchIs(fetch)
  expect(await workspacePortfolio('token', () => active, vi.fn(), true)).toBeNull()
  expect(fetch).toHaveBeenCalledTimes(3)
})

it('keeps only version-matched approvals and refuses results from a replacement link or later publish', async () => {
  shareServiceIs('https://share.example')
  const made = '2026-12-01T00:00:00.000Z'
  const standing = { outcome: 'approved', total: 2, approved: 2, changes: 0, lastApproved: 1 }
  shareFetchIs(async url => {
    const path = new URL(String(url))
    if (path.pathname === '/directory') return listing(4)
    if (path.pathname.endsWith('/review')) {
      expect(path.searchParams.get('view')).toBe('standing')
      const index = Number(path.pathname.split('/')[2]!.slice(-1))
      return Response.json({ ...standing, version: index === 1 ? 2 : 1, total: index === 3 ? 3 : 2,
        linkMadeAt: index === 2 ? '2026-12-02T00:00:00.000Z' : made, reason: 'Private', reviewers: ['private@example.org'] })
    }
    expect(path.searchParams.get('view')).toBe('portfolio')
    return Response.json({ version: 1, linkMadeAt: made, diagram, expiresAt: '2027-01-01' })
  })
  const report = await workspacePortfolio('token', () => true, vi.fn(), false, true)
  expect(report?.complete).toBe(false)
  const rows = portfolioFacts(report!, 1, 100)
  expect(rows.filter(row => row.flags['Version review unavailable'])).toHaveLength(3)
  expect(rows.find(row => row.system.name === 'System 0')?.system.standing).toEqual(standing)
  const saved = portfolioReport(report!, rows, 1, 100)
  expect(JSON.stringify(saved)).not.toMatch(/private|linkMadeAt|reviewers|reason/i)
  expect(saved.systems.filter(row => row.standing === null)).toHaveLength(3)
})
