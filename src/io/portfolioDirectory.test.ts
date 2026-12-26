import { describe, expect, it, vi } from 'vitest'
import type { DirectorySystem } from './workspaceDirectory.ts'
import { listPortfolio } from './portfolioDirectory.ts'

const system = (id: string): DirectorySystem => ({ id, title: id, purpose: '', team: '', version: 1, publishedAt: '', matches: [], matchCount: 0 })
const page = (ids: string[], total: number, cursor?: string) => ({ ok: true as const, value: { systems: ids.map(system), total, teams: [], ...(cursor ? { cursor } : {}) } })

describe('listPortfolio', () => {
  it('pages through the directory, deduplicates ids, and reports complete', async () => {
    const search = vi.fn().mockResolvedValueOnce(page(['a', 'b'], 3, 'next')).mockResolvedValueOnce(page(['b', 'c'], 3))
    const result = await listPortfolio('token', () => true, search)
    expect(search.mock.calls.map((call) => call[1])).toEqual([null, 'next'])
    expect(search.mock.calls[0]?.[0]).toEqual({ words: '', team: '' })
    expect(result).toEqual({ systems: [system('a'), system('b'), system('c')], complete: true })
  })

  it('stops at 200 and marks a larger portfolio incomplete', async () => {
    const search = vi.fn().mockResolvedValue(page(Array.from({ length: 200 }, (_, i) => `s${i}`), 220, 'more'))
    const result = await listPortfolio('token', () => true, search)
    expect(result.systems).toHaveLength(200)
    expect(result.complete).toBe(false)
    expect(search).toHaveBeenCalledTimes(1)
  })

  it('marks changing totals, repeated cursors, partial pages, and errors incomplete', async () => {
    const changed = vi.fn().mockResolvedValueOnce(page(['a'], 2, 'x')).mockResolvedValueOnce(page(['b'], 3))
    expect((await listPortfolio('t', () => true, changed)).complete).toBe(false)
    const repeated = vi.fn().mockResolvedValue(page(['a'], 3, 'x'))
    expect((await listPortfolio('t', () => true, repeated)).complete).toBe(false)
    const missing = vi.fn().mockResolvedValue(page(['a'], 2))
    expect((await listPortfolio('t', () => true, missing)).complete).toBe(false)
    const failed = vi.fn().mockRejectedValue(new Error('offline'))
    expect((await listPortfolio('t', () => true, failed)).complete).toBe(false)
  })

  it('discards accumulated data when the request becomes stale', async () => {
    let active = true
    const search = vi.fn().mockImplementation(async () => { active = false; return page(['a'], 2, 'next') })
    expect(await listPortfolio('t', () => active, search)).toEqual({ systems: [], complete: false })
  })
})
