import { describe, expect, it } from 'vitest'
import { benchmarkOptions, drawingOf, summary } from './benchmark-data.ts'

describe('scale benchmarks', () => {
  it('preserves the original graphs and adds a distinct 1,500-connection case', () => {
    const { sizes, samples, extraConnections } = benchmarkOptions([])
    expect(samples).toBe(10)
    expect(sizes.map(size => drawingOf(size, extraConnections).edges.length)).toEqual([126, 1326, 6659])
    const options = benchmarkOptions(['--sizes', '1000', '--1500-edges'])
    const { nodes, edges } = drawingOf(1000, options.extraConnections)
    const ids = new Set(nodes.map(node => node.id))
    expect(new Set(edges.map(edge => edge.id)).size).toBe(1500)
    expect(new Set(edges.map(edge => [edge.from, edge.to].join('/'))).size).toBe(1500)
    expect(edges.every(edge => ids.has(edge.from) && ids.has(edge.to))).toBe(true)
  })

  it('rejects empty samples and incomplete size lists', () => {
    expect(() => benchmarkOptions(['--samples', '0'])).toThrow()
    expect(() => benchmarkOptions(['--sizes', '100,'])).toThrow()
    expect(() => benchmarkOptions(['--sizes', '100', '--1500-edges'])).toThrow()
  })

  it('uses nearest rank for both columns', () => {
    const times = Array.from({ length: 20 }, (_, index) => 20 - index)
    expect(summary(times)).toEqual({ median: 10, p95: 19 })
  })
})
