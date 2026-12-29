import { shownReview } from '../../../src/rules/shown.ts'
import { Ajv2020 } from 'ajv/dist/2020.js'
import { projectTools } from './projectContext.ts'
import { mkdir, mkdtemp, readdir, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { settingStatus } from '../../../src/model/serviceSettings.ts'
import { sharedModel } from '../../../src/model/sharedModel.ts'
import { nodeRegistry } from '../packs.ts'
import { drawDiagram } from './draw.ts'
import { allowedRoots, projectRoot } from './paths.ts'
import { callTool } from './tools.ts'

const draft = {
  proposal: 'Retain orders for reconciliation.',
  questions: ['How long should we keep orders?'],
  blocks: [
    { id: 'api', type: 'service', name: 'Orders', docsUrl: 'https://example.org/design' },
    { id: 'db', type: 'database', name: 'Ledger', schemaUrl: 'https://example.org/schema.sql' },
  ],
  connections: [{ from: 'api', to: 'db', interaction: 'writes', label: 'New order' }],
}

it('hands a new draft to the client for a team folder without writing or approving it', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'sruja-draft-'))
  try {
    const context = { roots: [await projectRoot(dir)], registry: nodeRegistry() }
    const answer = await callTool('draw_diagram', draft, context)
    expect(answer.isError).toBeUndefined()
    expect(answer.structuredContent).toMatchObject({ next: expect.stringContaining('architecture/') })
    const plain = await callTool('draw_diagram', draft, { ...context, roots: await allowedRoots([dir]) })
    expect(plain.structuredContent).toMatchObject({ next: expect.stringContaining('allowed directory') })
    expect(await readdir(dir)).toEqual([])
    const { diagram } = JSON.parse(answer.content[0]!.text)
    expect(diagram.layout.api.x).toBeLessThan(diagram.layout.db.x)
    expect(diagram.nodes[1].externalLinks).toEqual([{ label: 'Database schema', url: draft.blocks[1]!.schemaUrl }])
    expect(diagram.edges[0]).toMatchObject({ props: { interaction: 'writes' }, evidence: { '': { origin: 'generated' } } })
    const path = 'orders/proposals/ledger.json'
    await mkdir(join(dir, 'architecture/orders/proposals'), { recursive: true })
    await writeFile(join(dir, 'architecture', path), JSON.stringify(diagram), { flag: 'wx' })
    const review = await callTool('review_questions', { path }, context)
    expect(review.structuredContent).toHaveProperty('questions')
    const shared = sharedModel(diagram, false, 'workspace')
    expect(JSON.stringify(shared)).not.toContain('example.org')
    expect(shared.nodes.at(-1)?.name).toContain(draft.questions[0])
    expect(shared.nodes[0]?.evidence?.['']?.origin).toBe('generated')
    expect(settingStatus('instances', undefined, shared.nodes[0]?.evidence)).toBe('unknown')
    expect(shared).not.toHaveProperty('decisions')
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

it('places cycles and disconnected blocks without overlap', () => {
  const { layout } = drawDiagram({ ...draft, blocks: [...draft.blocks, { id: 'web', type: 'client', name: 'App' }],
    connections: [...draft.connections, { from: 'db', to: 'api' }] })
  expect(new Set(Object.values(layout).map(({ x, y }) => x + ',' + y)).size).toBe(4)
})

it.each([
  { blocks: [...draft.blocks, draft.blocks[0]] },
  { connections: [{ from: 'api', to: 'missing' }] },
  { blocks: [{ ...draft.blocks[0], id: 'constructor' }] },
  { blocks: [{ ...draft.blocks[0], docsUrl: 'https://user:pwd@example.org/' }] },
  { blocks: [{ ...draft.blocks[0], schemaUrl: 'file:///secret' }] },
  { blocks: [{ ...draft.blocks[0], evidence: { '': { confirmed: true } } }] },
  { decisions: [] },
])('refuses invalid references and claims of approval %#', extra => {
  expect(() => drawDiagram({ ...draft, ...extra })).toThrow()
})

it('discovers existing systems, preserves private code references locally and detects stale context', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'sruja-discovery-'))
  try {
    const context = { roots: [await projectRoot(dir)], registry: nodeRegistry() }
    const query = () => callTool('project_context', {}, context)
    expect((await query()).structuredContent).toMatchObject({ files: [], incomplete: false })
    const diagram = drawDiagram({ ...draft, blocks: [{ ...draft.blocks[0], source: 'src/orders.ts:42' }, draft.blocks[1]] })
    expect(diagram.nodes[0]?.evidence?.['']).toMatchObject({ origin: 'inferred', certainty: 'assumed' })
    expect(JSON.stringify(sharedModel(diagram, false))).not.toContain('src/orders.ts')
    const path = 'payments/ledger.json'
    const file = join(dir, 'architecture', path)
    await mkdir(join(dir, 'architecture/payments'), { recursive: true })
    await writeFile(file, JSON.stringify(diagram))
    await writeFile(join(dir, 'outside.json'), JSON.stringify(diagram))
    await symlink(dir, join(dir, 'architecture/escape'), 'dir')
    await writeFile(join(dir, 'architecture/unrelated.json'), '{"secret":"omitted"}')
    const found = await query()
    const tool = projectTools(context)[0]!
    expect(new Ajv2020().compile(tool.outputSchema)(found.structuredContent)).toBe(true)
    const { files, incomplete } = JSON.parse(found.content[0]!.text)
    expect(incomplete).toBe(true)
    expect(files[0].diagrams[0]).toContain('AI draft for human review')
    expect(files).toEqual([expect.objectContaining({ path, components: expect.arrayContaining(['Orders', 'Ledger']) })])
    expect(found.content[0]!.text).not.toMatch(/omitted|src\/orders|example\.org/)
    const args = { path, revision: files[0].revision, component: 'api' }
    expect((await callTool('system_context', args, context)).structuredContent).toMatchObject({ view: 'derived-neighborhood' })
    await writeFile(file, JSON.stringify(diagram, null, 2))
    expect((await callTool('system_context', args, context)).structuredContent).toMatchObject({ code: 'stale_revision' })
    const plain = { ...context, roots: await allowedRoots([dir]) }
    expect(projectTools(plain)).toEqual([])
    expect((await callTool('project_context', {}, plain)).isError).toBe(true)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

it('rechecks suggested questions as the design changes without changing blocking rules', async () => {
  const check = {
    blockType: 'database', incoming: 'writes',
    question: 'Could the ledger record a replay twice?',
    why: 'A client may retry after the first write succeeds.',
    suggestion: 'Compare the recorded order IDs after a retry.',
  }
  const model = drawDiagram({ ...draft, checks: [check] })
  expect(drawDiagram({ ...draft, checks: [check, check, { ...check, blockType: 'queue' }] }).policies?.[0]?.rules).toHaveLength(1)
  const registry = nodeRegistry()
  await registry.whenLoaded()
  const findings = (diagram: typeof model) => shownReview(diagram, registry).findings
  const ai = (diagram: typeof model) => findings(diagram).filter(f => f.packId === 'policy/ai-draft')
  expect(ai(model)).toMatchObject([{ targetId: 'db', kind: 'advisory', severity: 'info', question: check.question, why: check.why }])
  expect(ai({ ...model, edges: [] })).toEqual([])
  expect(ai({ ...model, edges: model.edges.map(edge => ({ ...edge, props: { interaction: 'reads' } })) })).toEqual([])
  expect(findings(model).filter(f => f.kind === 'invariant')).toEqual(findings(drawDiagram(draft)).filter(f => f.kind === 'invariant'))
  for (const extra of [{ kind: 'invariant' }, { turnsOff: ['core'] }, { evaluate: 'run' }, { severity: 'high' }]) {
    expect(() => drawDiagram({ ...draft, checks: [{ ...check, ...extra }] })).toThrow()
  }
})
