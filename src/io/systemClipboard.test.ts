import { afterEach, describe, expect, it, vi } from 'vitest'
import { confirmEvidence, evidenceAfterChange, needsConfirmation } from '../model/evidence.ts'
import { copyOf, pasted } from '../model/clipboard.ts'
import type { ModelEdge, ModelNode } from '../model/types.ts'
import { parseModel } from '../model/validate.ts'
import { core } from '../packs/core/manifest.ts'
import { edge, model, node } from '../testing/fixtures.ts'
import { clipboardText, clipboardToPaste, copyText, readClipboard } from './systemClipboard.ts'

const clip = {
  nodes: [node('svc1', 'service', { instances: 2 })],
  edges: [edge('svc1', 'db1', { call: 'async' })],
  layout: { svc1: { x: 0, y: 0, w: 200, h: 64 } },
}

const externalLinks = [{ url: 'https://tracker.example.com/issues/42', label: 'Plan' }]
const detailedBlock: ModelNode = {
  concerns: [{ category: "Cost", status: "Hypothesis", impact: "High fees", source: "https://reports.example/cost" }],
  ...node('svc1', 'service', { instances: 2 }),
  about: {
    owner: 'Payments',
    repository: 'https://example.com/repository',
    docs: 'https://example.com/docs',
    api: 'https://example.com/api',
    dashboard: 'https://example.com/dashboard',
    runbook: 'https://example.com/runbook',
  },
  evidence: {
    instances: { origin: 'inferred', actor: 'Planner', tool: 'Outline', at: '2026-12-23T00:00:00Z', confidence: 0.5 },
    '': { origin: 'human', confirmedBy: 'Reviewer', confirmedAt: '2026-12-23T12:00:00Z' },
  },
  externalLinks,
}
const detailedConnection: ModelEdge = {
  ...edge('svc1', 'db1', { call: 'async' }),
  label: 'Writes payments',
  line: 'angled',
  evidence: { call: { origin: 'generated' } },
  externalLinks,
}
const database = node('db1', 'database')
const detailedDiagram = model([detailedBlock, database], [detailedConnection])

describe('the system clipboard', () => {
  it('carries what was copied as text, and gives it back the same', () => {
    expect(readClipboard(clipboardText(clip))).toEqual(clip)
  })

  it('preserves property investigations across paste and records confirmation of a timeout', async () => {
    const row = { state: 'assumed' as const, at: '2026-01-01', by: 'Ada', note: '😀'.repeat(251), source: '😀'.repeat(500) }
    const timeoutMs = { origin: 'human' as const, certainty: row.state, reviewHistory: [row] }
    const connection = { ...detailedConnection, props: { timeoutMs: 500 }, evidence: { timeoutMs } }
    const copied = copyOf({ ...detailedDiagram, edges: [connection] }, ['svc1', 'db1'])
    const result = pasted(readClipboard(clipboardText(copied))!, model(), [core])
    const parsed = await parseModel(result.model, [core])
    if (!parsed.ok) throw Error(parsed.errors.join(' '))
    const target = parsed.model.edges[0]!
    expect(target.evidence?.timeoutMs).toEqual(timeoutMs)
    const confirmed = confirmEvidence(parsed.model, target.id, 'timeoutMs', 'Sam', '2026-01-02')
    const entry = confirmed.edges[0]!.evidence!.timeoutMs!
    expect(needsConfirmation(entry)).toBe(false)
    expect(entry.reviewHistory).toEqual([row, { state: 'verified', by: 'Sam', at: '2026-01-02' }])
    expect(evidenceAfterChange({ timeoutMs: entry }, ['timeoutMs'], [])?.timeoutMs).toEqual({
      origin: 'human', certainty: 'assumed', reviewHistory: entry.reviewHistory,
    })
  })

  it('retains the retry investigation after paste and reload, without verifying a different value', async () => {
    const at = '2026-01-02T03:04:05Z'
    const by = 'Sam'
    const reviewHistory = [
      { state: 'assumed' as const, count: 3, at, by },
      { state: 'verified' as const, count: 0, at, by, source: '😀'.repeat(251), note: '😀'.repeat(500) },
    ]
    const retries = { origin: 'human' as const, certainty: 'verified' as const, confirmedBy: by, confirmedAt: at, reviewHistory }
    const connection = { ...detailedConnection, props: { retries: 0 }, evidence: { retries } }
    const copied = copyOf({ ...detailedDiagram, edges: [connection] }, ['svc1', 'db1'])
    const read = readClipboard(clipboardText(copied))!
    const result = pasted(read, model(), [core])
    const parsed = await parseModel(result.model, [core])
    expect(parsed.ok && parsed.model.edges[0]!.evidence?.retries).toEqual(retries)
    copied.edges[0]!.props.retries = 2
    expect(readClipboard(clipboardText(copied))!.edges[0]!.evidence?.retries?.certainty).toBe('assumed')
  })

  it('round trips About details, evidence, connection labels and line styles as text', () => {
    const copied = copyOf(detailedDiagram, ['svc1', 'db1'])
    expect(readClipboard(clipboardText(copied))).toEqual(copied)
  })

  it.each([{ keepIds: false }, { keepIds: true }])('pastes metadata with keepIds=$keepIds and drops diagram links', ({ keepIds }) => {
    const linkedBlock = { ...detailedBlock, opens: 'inside', views: [{ label: 'Deployment', diagram: 'deploy' }] }
    const copied = copyOf({ ...detailedDiagram, nodes: [linkedBlock, database] }, ['svc1', 'db1'])
    const read = readClipboard(clipboardText(copied))!
    const destination = keepIds ? model() : detailedDiagram
    const result = pasted(read, destination, [core], undefined, keepIds)
    const [from, to] = result.nodeIds
    const [id] = result.edgeIds

    expect(result.nodeIds).toHaveLength(2)
    expect(result.edgeIds).toHaveLength(1)
    if (keepIds) {
      expect([from, to, id]).toEqual(['svc1', 'db1', detailedConnection.id])
    } else {
      expect(from).not.toBe('svc1')
      expect(to).not.toBe('db1')
      expect(id).not.toBe(detailedConnection.id)
    }
    expect(result.model.nodes.find((candidate) => candidate.id === from)).toEqual({ ...detailedBlock, id: from })
    expect(result.model.edges.find((candidate) => candidate.id === id)).toEqual({ ...detailedConnection, from, to, id })
  })

  it('keeps valid metadata while dropping malformed fields and evidence entries', () => {
    const text = JSON.stringify({
      app: 'sruja:blocks',
      version: 1,
      nodes: [
        {
          ...node('svc1', 'service'),
          about: { owner: ' Payments ', docs: 4, api: ' ', extra: 'unknown' },
          evidence: {
            instances: { origin: 'inferred', actor: 'Planner', tool: 7, at: '', confidence: 1.1, confirmedBy: '', confirmedAt: [], confirmed: 'yes', extra: true },
            badOrigin: { origin: 'other' },
            noOrigin: { confidence: 0.4 },
            array: [],
          },
        },
        { ...node('db1', 'database'), about: [], evidence: { '': null } },
      ],
      edges: [
        { ...edge('svc1', 'db1'), line: 'wavy', label: 9, evidence: [] },
        { ...edge('db1', 'svc1'), label: '', line: 'smooth', evidence: { '': { origin: 'imported', confidence: 0, confirmed: true } } },
      ],
    })

    expect(readClipboard(text)).toEqual({
      nodes: [
        { ...node('svc1', 'service'), about: { owner: 'Payments' }, evidence: { instances: { origin: 'inferred', actor: 'Planner' } } },
        node('db1', 'database'),
      ],
      edges: [
        edge('svc1', 'db1'),
        { ...edge('db1', 'svc1'), label: '', line: 'smooth', evidence: { '': { origin: 'imported', confidence: 0 } } },
      ],
      layout: {},
    })
  })

  it('reopens a saved paste after dropping the review baseline confirmation flag', async () => {
    const text = JSON.stringify({
      app: 'sruja:blocks',
      version: 1,
      nodes: [
        { ...node('svc1', 'service', { instances: 2 }), evidence: { instances: { origin: 'inferred', confidence: 0.5, confirmed: true } } },
        database,
      ],
      edges: [{ ...edge('svc1', 'db1'), evidence: { '': { origin: 'generated', confirmed: true } } }],
    })
    const read = readClipboard(text)!
    const result = pasted(read, model(), [core])
    const reopened = await parseModel(JSON.parse(JSON.stringify(result.model)), [core])

    expect(reopened).toMatchObject({
      ok: true,
      model: {
        nodes: [{ evidence: { instances: { origin: 'inferred', confidence: 0.5 } } }, { type: 'database' }],
        edges: [{ evidence: { '': { origin: 'generated' } } }],
      },
    })
  })

  it('carries which diagram a block opens, when it is a word', () => {
    const linked = { ...clip, nodes: [{ ...node('svc1', 'service', { instances: 2 }), opens: 'dk2j4' }] }
    expect(readClipboard(clipboardText(linked))).toEqual(linked)

    const standIn = { ...clip, nodes: [{ ...node('svc1', 'service', { instances: 2 }), standIn: true }] }
    expect(readClipboard(clipboardText(standIn))).toEqual(standIn)

    const edited = JSON.stringify({ app: 'sruja:blocks', version: 1, nodes: [{ ...node('svc2', 'service'), opens: 7, standIn: 'yes' }], edges: [], layout: {} })
    expect(readClipboard(edited)?.nodes).toEqual([node('svc2', 'service')])
  })

  it('carries the outside links of blocks and connections, and leaves out one that is not safe to open', () => {
    const link = { url: 'https://tracker.internal/t/42', label: 'Plan' }
    const text = JSON.stringify({
      app: 'sruja:blocks',
      version: 1,
      nodes: [{ id: 'a', type: 'service', externalLinks: [link, { url: 'javascript:alert(1)' }] }, { id: 'b', type: 'service', externalLinks: 'no' }],
      edges: [{ id: 'e', from: 'a', to: 'b', externalLinks: [link] }],
      layout: {},
    })
    const read = readClipboard(text)
    expect(read?.nodes.map((one) => one.externalLinks)).toEqual([[link], undefined])
    expect(read?.edges[0]?.externalLinks).toEqual([link])
  })

  it('holds nothing of ours when the text is something else', () => {
    expect(readClipboard('Orders API')).toBeNull()
    expect(readClipboard('{"nodes":[]}')).toBeNull()
    expect(readClipboard('not json')).toBeNull()
    expect(readClipboard(JSON.stringify({ app: 'sruja:blocks', version: 2, nodes: [], edges: [] }))).toBeNull()
  })

  it('keeps only what is well formed from text that was edited by hand', () => {
    const edited = JSON.stringify({
      app: 'sruja:blocks',
      version: 1,
      nodes: [node('svc1', 'service'), { id: 7 }, { id: 'x', type: 'service' }, 'junk'],
      edges: [edge('svc1', 'x'), { id: 'e', from: 'svc1' }, null],
      layout: { svc1: { x: 1, y: 2, w: 3 }, x: 'nope' },
    })

    expect(readClipboard(edited)).toEqual({
      nodes: [node('svc1', 'service'), { id: 'x', type: 'service', name: 'x', props: {} }],
      edges: [edge('svc1', 'x')],
      layout: {},
    })
  })

  // Built by hand: JSON.stringify would overflow its own stack on a payload this deep.
  const deepText = (levels: number): string =>
    `{"app":"sruja:blocks","version":1,"nodes":[{"id":"x","type":"service","props":{"deep":${'['.repeat(levels)}1${']'.repeat(levels)}}}],"edges":[],"layout":{}}`

  it('reads a payload nested 70 deep without throwing, leaving the too-deep prop out', () => {
    const read = readClipboard(deepText(70))
    expect(read?.nodes[0]?.props).toEqual({})
  })

  it('reads a payload nested far past the depth bound without throwing, leaving the too-deep prop out', () => {
    const read = readClipboard(deepText(10_000))
    expect(read?.nodes[0]?.props).toEqual({})
  })

  it('pastes what the system clipboard holds when it is ours, and otherwise what was copied in the tab', () => {
    const copiedInTab = { text: clipboardText(clip), reachedSystem: false }

    expect(clipboardToPaste(null, copiedInTab)).toEqual(clip)
    // Something else was copied afterwards, but only inside this tab.
    expect(clipboardToPaste('Orders API', copiedInTab)).toEqual(clip)
  })

  it('has nothing to paste when the tab copy is known to have reached the system clipboard, and the system holds something else', () => {
    expect(clipboardToPaste('Orders API', { text: clipboardText(clip), reachedSystem: true })).toBeNull()
    expect(clipboardToPaste(null, null)).toBeNull()
  })

  it('gives blocks from a hand-edited clipboard a name, so they can be shown', () => {
    const bare = JSON.stringify({ app: 'sruja:blocks', version: 1, nodes: [{ id: 'x', type: 'service', name: 'X' }], edges: [] })

    expect(readClipboard(bare)?.nodes[0]).toEqual({ id: 'x', type: 'service', name: 'X', props: {} })
  })

  describe('copying plain text (Safari fallback)', () => {
    afterEach(() => vi.unstubAllGlobals())

    it('uses navigator.clipboard.writeText when available', async () => {
      const writeText = vi.fn().mockResolvedValue(undefined)
      vi.stubGlobal('navigator', { clipboard: { writeText } })

      expect(await copyText('graph LR')).toBe(true)
      expect(writeText).toHaveBeenCalledWith('graph LR')
    })

    it('falls back to execCommand when clipboard.writeText is absent or refused', async () => {
      vi.stubGlobal('navigator', { clipboard: { writeText: () => Promise.reject(new Error('not allowed')) } })
      const area = { value: '', style: {} as Record<string, string>, setAttribute: vi.fn(), select: vi.fn(), remove: vi.fn() }
      const execCommand = vi.fn().mockReturnValue(true)
      vi.stubGlobal('document', {
        body: { appendChild: vi.fn() },
        createElement: () => area,
        execCommand,
      })

      expect(await copyText('https://sruja-ai.github.io/#s=abc')).toBe(true)
      expect(area.value).toBe('https://sruja-ai.github.io/#s=abc')
      expect(execCommand).toHaveBeenCalledWith('copy')
      expect(area.remove).toHaveBeenCalledOnce()
    })

    it('returns false without throwing when neither clipboard API nor document is available', async () => {
      vi.stubGlobal('navigator', {})
      vi.stubGlobal('document', undefined)

      expect(await copyText('hello')).toBe(false)
    })
  })
})
