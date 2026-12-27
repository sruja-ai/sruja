import { afterEach, expect, it, vi } from 'vitest'
import { scanAccess } from './scanAccess.ts'
import { shareFetchIs, shareServiceIs } from './share.ts'

afterEach(() => {
  shareServiceIs(null)
  shareFetchIs(fetch)
})

const links = Array.from({ length: 100 }, (_, i) => ({ id: String(i).padStart(16, '0'), mode: 'team', title: 'Service ' + i, expiresAt: '', updatedAt: '' }))
const roster = {
  part: 'owner', revision: 'private-revision',
  owned: {
    audience: 'named', readers: [{ email: 'qa@example.org', bound: true }, { email: 'private@example.org', bound: false }],
    publishers: [], changes: [],
  },
}

it('checks a hundred team links with at most three requests at once, omitting unrelated data and preserving failures', async () => {
  shareServiceIs('https://share.example')
  let active = 0
  let peak = 0
  const calls: string[] = []
  shareFetchIs(async (url, init) => {
    calls.push(init?.method + ' ' + String(url))
    const path = new URL(String(url)).pathname
    if (path === '/me/shares') return Response.json({ shares: [...links, { mode: 'link', id: 'anonymous' }] })
    active++
    peak = Math.max(peak, active)
    await new Promise(resolve => setTimeout(resolve, 0))
    active--
    if (path.includes(links[0]!.id)) return Response.json({ error: 'restricted' }, { status: 403 })
    if (path.includes(links[1]!.id)) return Response.json({ part: 'reader' })
    return Response.json(roster)
  })
  const progress = vi.fn()
  const result = await scanAccess('QA@example.org', 'token', () => true, progress)
  expect(progress).toHaveBeenLastCalledWith(100, 100)
  expect(peak).toBe(3)
  expect(result?.map(row => row.link)).toEqual(links)
  expect(result?.slice(0, 2).map(row => row.roles)).toEqual([null, null])
  expect(result?.slice(2).every(row => row.roles?.reader === 'bound')).toBe(true)
  expect(calls).toEqual(['GET https://share.example/me/shares', ...links.map(link => 'GET https://share.example/s/' + link.id + '/access')])
  expect(JSON.stringify(result)).not.toMatch(/@|private-revision/)
})

it('discards results and stops scheduling when the account or query changes', async () => {
  shareServiceIs('https://share.example')
  let current = true
  const progress = vi.fn()
  const request = vi.fn<typeof fetch>(async url => {
    if (String(url).endsWith('/me/shares')) return Response.json({ shares: links })
    current = false
    return Response.json(roster)
  })
  shareFetchIs(request)
  expect(await scanAccess('qa@example.org', 'token', () => current, progress)).toBeNull()
  expect(request.mock.calls.length).toBeLessThanOrEqual(4)
  expect(progress.mock.calls).toEqual([[0, 100]])
})

it('distinguishes a failed inventory from no owned team links', async () => {
  shareServiceIs('https://share.example')
  shareFetchIs(async () => Response.json({}, { status: 503 }))
  expect(await scanAccess('qa@example.org', 'token', () => true, vi.fn())).toBeNull()
  shareFetchIs(async () => Response.json({ shares: [] }))
  expect(await scanAccess('qa@example.org', 'token', () => true, vi.fn())).toEqual([])
})

it('matches outstanding reviewer assignments locally without keeping other addresses or partial answers', async () => {
  shareServiceIs('https://share.example')
  const calls: string[] = []
  shareFetchIs(async (url, init) => {
    const path = new URL(String(url))
    calls.push(String(url))
    expect(init?.body).toBeUndefined()
    if (path.pathname === '/me/shares') return Response.json({ shares: links.slice(0, 5) })
    if (path.pathname.endsWith('/access')) return Response.json(roster)
    expect(path.search).toBe('?view=assignments')
    const index = Number(path.pathname.split('/')[2])
    if (index === 1) return Response.json({ reviews: [] })
    if (index === 2) return Response.json({ assignments: [] })
    if (index === 3) return Response.json({ error: 'word' }, { status: 403 })
    return Response.json({ assignments: [
      { version: 1, email: 'handover@example.org' }, { version: 3, email: 'other@example.org' },
      { version: 2, email: 'HANDOVER@example.org' }, { version: index === 4 ? 0 : 1, email: 'handover@example.org' },
    ] })
  })
  const results = await scanAccess(' Handover@example.org ', 'token', () => true, vi.fn(), true)
  expect(results?.map(row => row.versions)).toEqual([[2, 1], null, [], null, null])
  expect(results?.every(row => row.roles?.reader === null)).toBe(true)
  expect(JSON.stringify({ results, calls })).not.toMatch(/handover|@|%40|private-revision/i)
})

it('discards assignment responses after a change of account', async () => {
  shareServiceIs('https://share.example')
  let current = true
  shareFetchIs(async url => {
    if (String(url).endsWith('/me/shares')) return Response.json({ shares: links.slice(0, 1) })
    if (String(url).endsWith('/access')) return Response.json(roster)
    current = false
    return Response.json({ assignments: [{ version: 1, email: 'qa@example.org' }] })
  })
  expect(await scanAccess('qa@example.org', 'token', () => current, vi.fn(), true)).toBeNull()
})
