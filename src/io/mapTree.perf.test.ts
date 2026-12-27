import { describe, expect, it, vi } from 'vitest'

vi.mock('../rules/engine.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../rules/engine.ts')>()
  return { ...actual, runRules: vi.fn(actual.runRules) }
})

import { filterMatches, systemTreeOf, visibleRows } from './mapTree.ts'
import type { DiagramFacet } from './mapTree.ts'
import { factsOf } from './systemMap.ts'
import { structuralSnapshot } from './reviewDelta.ts'
import { core } from '../packs/core/manifest.ts'
import { runRules } from '../rules/engine.ts'
import { edge, model, node, stored } from '../testing/fixtures.ts'
import type { ModelNode } from '../model/types.ts'
import type { StoredDiagram } from './storage.ts'

const DOMAIN_NAMES = ['Orders', 'Payments', 'Ledger', 'Billing', 'Fulfillment', 'Shipping', 'Inventory', 'Catalog']
const QUERIES = ['p', 'pa', 'pay', 'paym', 'ledger', 'db', 'service', 'view', 'node-2', 'zzz', '']
const FACETS: (DiagramFacet | null)[] = [null, 'blocked', 'changed']
const BRANCHING = 4

function percentile(samples: readonly number[], p: number): number {
  const sorted = [...samples].sort((a, b) => a - b)
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))
  return sorted[index]!
}

/** Deterministic system fixture with branching hierarchy, edges, and named views. */
function buildSystem(size: number, prefix: string): StoredDiagram[] {
  const nodesById = new Map<string, ModelNode[]>()
  const parentById = new Map<string, { diagramId: string; blockId: string } | null>()

  const makeId = (i: number) => `${prefix}-d${i}`
  parentById.set(makeId(0), null)

  for (let i = 0; i < size; i++) {
    const id = makeId(i)
    const nodes: ModelNode[] = [
      { ...node(`${id}-svc`, 'service'), name: `${DOMAIN_NAMES[i % DOMAIN_NAMES.length]} Service ${i}` },
      { ...node(`${id}-db`, 'database'), name: `${DOMAIN_NAMES[(i + 1) % DOMAIN_NAMES.length]} DB ${i}` },
      { ...node(`${id}-cache`, 'cache'), name: `Node-${i % 7} Cache` },
    ]
    nodesById.set(id, nodes)
  }

  for (let i = 1; i < size; i++) {
    const parentIndex = Math.floor((i - 1) / BRANCHING)
    const slot = (i - 1) % BRANCHING
    const parentId = makeId(parentIndex)
    const parentNodes = nodesById.get(parentId)!
    const childId = makeId(i)
    const blockId = `${parentId}-slot-${slot}`
    const isView = slot === BRANCHING - 1 && i % 5 === 0
    const existing = parentNodes.find((one) => one.id === blockId)
    if (existing === undefined) {
      parentNodes.push({
        ...node(blockId, 'service'),
        name: `${DOMAIN_NAMES[i % DOMAIN_NAMES.length]} Module ${i}`,
        ...(isView ? { views: [{ label: `Deployment view ${i}`, diagram: childId }] } : { opens: childId }),
      })
    } else if (isView) {
      existing.views = [...(existing.views ?? []), { label: `Deployment view ${i}`, diagram: childId }]
    }
    parentById.set(childId, { diagramId: parentId, blockId })
  }

  const diagrams: StoredDiagram[] = []
  for (let i = 0; i < size; i++) {
    const id = makeId(i)
    const nodes = nodesById.get(id)!
    const edges = [edge(`${id}-svc`, `${id}-db`), edge(`${id}-svc`, `${id}-cache`)]
    const m = model(nodes, edges)
    if (i % 3 === 0) {
      const snapshotModel = i % 6 === 0 ? { ...m, about: { owner: 'Old Team' } } : m
      m.checked = { by: 'Asha', at: '2026-12-20' }
      m.reviewBaseline = { at: '2026-12-20', by: 'Asha', snapshot: structuralSnapshot(snapshotModel) }
    }
    // Reverse vertical placement to exercise layout-order sorting on every parent.
    for (let k = 0; k < nodes.length; k++) {
      const n = nodes[k]!
      m.layout[n.id] = { x: (k % 2) * 240, y: (nodes.length - k) * 120, w: 200, h: 64 }
    }
    diagrams.push(
      stored(id, `${DOMAIN_NAMES[i % DOMAIN_NAMES.length]} System ${i}`, nodes, {
        systemId: `${prefix}-sys`,
        savedAt: 1,
        model: m,
        parent: parentById.get(id) ?? null,
      }),
    )
  }

  return diagrams
}

describe('mapTree performance (50 and 200 diagrams)', () => {
  it.each([50, 200])('builds and filters %i diagrams with p95 < 100ms and zero rule reruns per warm keystroke', (size) => {
    const diagrams = buildSystem(size, `perf-${size}`)
    const rootId = `perf-${size}-d0`
    const packsOf = () => [core]
    const readFacts = (diagram: StoredDiagram) => factsOf(diagram, packsOf)
    const runRulesMock = vi.mocked(runRules)

    // Cold pass fills saved question and freshness caches.
    runRulesMock.mockClear()
    const coldTree = systemTreeOf(diagrams, rootId, readFacts)
    expect(coldTree).not.toBeNull()
    expect(runRulesMock.mock.calls.length).toBeGreaterThanOrEqual(size)

    // Warm tree rebuild reuses cached questions and freshness with zero rule reruns.
    runRulesMock.mockClear()
    const treeSamples: number[] = []
    for (let i = 0; i < 20; i++) {
      const started = performance.now()
      const rebuilt = systemTreeOf(diagrams, rootId, readFacts)
      treeSamples.push(performance.now() - started)
      expect(rebuilt).not.toBeNull()
    }
    expect(runRulesMock).not.toHaveBeenCalled()

    // Warm filter keystrokes run against the built tree without calling facts or rules.
    const folded = new Set<string>(diagrams.filter((_, idx) => idx % 3 === 1).map((d) => d.id))
    const current = diagrams[Math.floor(size / 2)]!.id
    for (let w = 0; w < 33; w++) {
      const q = QUERIES[w % QUERIES.length]!
      const facet = FACETS[w % FACETS.length]!
      const matches = q.trim() === '' && facet === null ? null : filterMatches(coldTree!, q, { facet })
      visibleRows(coldTree!, folded, { matches, current })
    }

    runRulesMock.mockClear()
    const filterSamples: number[] = []
    for (let i = 0; i < 165; i++) {
      const q = QUERIES[i % QUERIES.length]!
      const facet = FACETS[i % FACETS.length]!
      const started = performance.now()
      const matches = q.trim() === '' && facet === null ? null : filterMatches(coldTree!, q, { facet })
      const rows = visibleRows(coldTree!, folded, { matches, current })
      filterSamples.push(performance.now() - started)
      expect(rows.length).toBeGreaterThan(0)
    }
    expect(runRulesMock).not.toHaveBeenCalled()

    const treeP95 = percentile(treeSamples, 95)
    const filterP50 = percentile(filterSamples, 50)
    const filterP95 = percentile(filterSamples, 95)
    const filterMax = Math.max(...filterSamples)

    console.info(
      `[mapTree perf] n=${size} filter(p50=${filterP50.toFixed(3)}ms, p95=${filterP95.toFixed(3)}ms, max=${filterMax.toFixed(3)}ms) warmTree(p95=${treeP95.toFixed(3)}ms)`,
    )

    expect(filterP95).toBeLessThan(100)
    expect(treeP95).toBeLessThan(100)
  })
})
