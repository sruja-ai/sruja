import { spawn } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { structuralSnapshot } from '../../src/io/reviewDelta.ts'
import { edge, model, node } from '../../src/testing/fixtures.ts'
import { access, bindingFor, paymentsDrawing, withBindings } from '../../src/testing/decisionBindingsFixture.ts'
import { parseModel } from '../../src/model/validate.ts'
import { core } from '../../src/packs/core/manifest.ts'
import { runCli } from './run.ts'
import type { Io } from './run.ts'
import { CUSTOM } from './testing/custom.ts'

type Recorder = { io: Io; out: string[]; err: string[] }

function recorder(): Recorder {
  const out: string[] = []
  const err: string[] = []
  return { io: { out: (line) => out.push(line), err: (line) => err.push(line) }, out, err }
}

/** A call whose retries can outlast every caller: the timeout-budget rule proves this one. */
const BLOCKING = {
  version: 1,
  nodes: [
    { id: 'caller', type: 'service', name: 'Caller', props: { instances: 2 } },
    { id: 'svc', type: 'service', name: 'Service', props: { instances: 2 } },
    { id: 'db', type: 'database', name: 'DB', props: { replicas: 2, backups: true } },
  ],
  edges: [
    { id: 'e1', from: 'caller', to: 'svc', props: { call: 'sync', timeoutMs: 1000 } },
    { id: 'e2', from: 'svc', to: 'db', props: { call: 'sync', timeoutMs: 1000, retries: 3 } },
  ],
}

/** A drawing whose one question is advisory: a database with no cache in front of it. */
const ADVISORY = {
  version: 1,
  nodes: [
    { id: 'svc', type: 'service', name: 'Service', props: { instances: 2 } },
    { id: 'db', type: 'database', name: 'DB', props: { replicas: 2, backups: true } },
  ],
  edges: [{ id: 'e1', from: 'svc', to: 'db', props: { call: 'sync', timeoutMs: 500 } }],
}

/** A drawing whose one question is advisory at the highest severity: one load balancer carrying the system. */
const HIGH_ADVISORY = {
  version: 1,
  nodes: [
    { id: 'lb', type: 'loadBalancer', name: 'LB', props: { instances: 1 } },
    { id: 'api', type: 'service', name: 'API', props: { instances: 2 } },
  ],
  edges: [{ id: 'e1', from: 'lb', to: 'api', props: { call: 'sync', timeoutMs: 1000 } }],
}

/** A decided number at a boundary: a latency target smaller than the calls behind it. */
const NUMERIC = {
  version: 1,
  nodes: [
    { id: 'a', type: 'service', name: 'API', props: { instances: 2 } },
    { id: 'b', type: 'service', name: 'Worker', props: { instances: 2 } },
    { id: 'c', type: 'database', name: 'DB', props: { replicas: 2, backups: true } },
  ],
  edges: [
    { id: 'ab', from: 'a', to: 'b', props: { call: 'sync', timeoutMs: 500, latencyTargetMs: 100 } },
    { id: 'bc', from: 'b', to: 'c', props: { call: 'sync', timeoutMs: 500, latencyTargetMs: 200 } },
  ],
}

/** A retry budget that outlasts the least patient caller but not the most patient: an ambiguous path. */
const AMBIGUOUS = {
  version: 1,
  nodes: [
    { id: 'a', type: 'service', name: 'Patient API', props: { instances: 2 } },
    { id: 'c', type: 'service', name: 'Impatient API', props: { instances: 2 } },
    { id: 'b', type: 'service', name: 'Middle service', props: { instances: 2 } },
    { id: 'db', type: 'database', name: 'DB', props: { replicas: 2, backups: true } },
  ],
  edges: [
    { id: 'ea', from: 'a', to: 'b', props: { call: 'sync', timeoutMs: 10000 } },
    { id: 'ec', from: 'c', to: 'b', props: { call: 'sync', timeoutMs: 1000 } },
    { id: 'ed', from: 'b', to: 'db', props: { call: 'sync', timeoutMs: 1000, retries: 3 } },
  ],
}

/** The advisory drawing, with evidence on its one connection and a timeout that may be chosen. */
function guessed(evidence: Record<string, unknown>, timeoutMs = 500) {
  return {
    ...ADVISORY,
    edges: [{ id: 'e1', from: 'svc', to: 'db', props: { call: 'sync', timeoutMs }, evidence }],
  }
}

/** The blocking drawing, with evidence on the connection whose retries outlast its caller. */
function contradiction(evidence: Record<string, unknown>) {
  return {
    ...BLOCKING,
    edges: [
      { id: 'e1', from: 'caller', to: 'svc', props: { call: 'sync', timeoutMs: 1000 } },
      { id: 'e2', from: 'svc', to: 'db', props: { call: 'sync', timeoutMs: 1000, retries: 3 }, evidence },
    ],
  }
}

describe('sruja on the command line', () => {
  let dir: string
  const file = (name: string, value: unknown) => writeFile(join(dir, name), JSON.stringify(value))

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'sruja-cli-'))
    await file('blocking.json', BLOCKING)
    await file('dismissed.json', { ...BLOCKING, dismissed: ['core-timeout-budget:e2'] })
    await file('advisory.json', ADVISORY)
    await file('high-advisory.json', HIGH_ADVISORY)
    await file('numeric.json', NUMERIC)
    await file('ambiguous.json', AMBIGUOUS)
    await file('guessed.json', guessed({ timeoutMs: { origin: 'generated', tool: 'outline import' } }))
    await file('one-guess.json', guessed({ timeoutMs: { origin: 'generated' } }))
    await file('two-guesses.json', {
      ...ADVISORY,
      edges: [{ id: 'e1', from: 'svc', to: 'db', props: { call: 'sync', timeoutMs: 500, retries: 1 }, evidence: { timeoutMs: { origin: 'generated' }, retries: { origin: 'generated' } } }],
    })
    await file('confirmed.json', guessed({ timeoutMs: { origin: 'generated', tool: 'outline import', confirmedBy: 'Ada', confirmedAt: '2026-12-18T00:00:00Z' } }))
    await file('confirmed-contradiction.json', contradiction({ retries: { origin: 'generated', confirmedBy: 'Ada', confirmedAt: '2026-12-18T00:00:00Z' } }))
    await file('guessed-contradiction.json', contradiction({ retries: { origin: 'generated', tool: 'outline import' } }))
    // Two subjects a joined text would read as one: a connection whose id carries a colon, and a
    // connection whose guessed property is that text after the colon.
    await file('colon-target.json', { ...ADVISORY, edges: [{ id: 'e:timeoutMs', from: 'svc', to: 'db', props: { call: 'sync', timeoutMs: 500 }, evidence: { '': { origin: 'generated' } } }] })
    await file('colon-property.json', { ...ADVISORY, edges: [{ id: 'e', from: 'svc', to: 'db', props: { call: 'sync', timeoutMs: 500 }, evidence: { timeoutMs: { origin: 'generated' } } }] })
    await file('inferred-nobody.json', guessed({ timeoutMs: { origin: 'inferred' } }))
    await file('changed.json', { ...ADVISORY, nodes: [...ADVISORY.nodes, { id: 'api', type: 'service', name: 'API', props: { instances: 2 } }] })
    // A drawing marked as checked, with the baseline of what it meant then: the same meaning, and one edited after.
    const opened = await parseModel(ADVISORY, [core])
    if (!opened.ok) throw new Error(opened.errors.join('; '))
    const snapshot = structuralSnapshot(opened.model)
    await file('reviewed.json', { ...ADVISORY, checked: { by: 'Asha', at: '2026-12-01' }, reviewBaseline: { at: '2026-12-01', by: 'Asha', snapshot } })
    await file('changed-since.json', {
      ...ADVISORY,
      nodes: [...ADVISORY.nodes, { id: 'api', type: 'service', name: 'API', props: { instances: 2 } }],
      checked: { by: 'Asha', at: '2026-12-01' },
      reviewBaseline: { at: '2026-12-01', by: 'Asha', snapshot },
    })
    // A saved review that cannot be read, and one whose checked record is gone but whose date is not.
    await file('unreadable-baseline.json', { ...ADVISORY, checked: { by: 'Asha', at: '2026-12-01' }, reviewBaseline: { at: '2026-12-01', by: 'Asha', snapshot: 'oops' } })
    await file('empty-baseline.json', { ...ADVISORY, checked: { by: 'Asha', at: '2026-12-01' }, reviewBaseline: { at: '2026-12-01', by: 'Asha', snapshot: '' } })
    await file('baseline-only.json', { ...ADVISORY, reviewBaseline: { at: '2026-12-01', by: 'Asha', snapshot } })
    await file('custom.json', CUSTOM)
    // Files the browser would open with a warning, which a headless review must not read as less than they say.
    await file('dangling.json', { ...ADVISORY, edges: [{ id: 'e1', from: 'svc', to: 'ghost', props: {} }] })
    await file('bad-parent.json', { ...ADVISORY, nodes: [...ADVISORY.nodes, { id: 'child', type: 'service', name: 'Child', parent: 'svc', props: {} }] })
    await file('no-pack.json', { version: 1, packs: [{ id: 'not-here' }], nodes: [], edges: [] })
    await file('schema-error.json', { version: 1, nodes: [{ id: 'a' }] })
    await file('duplicate.json', { ...ADVISORY, nodes: [...ADVISORY.nodes, ADVISORY.nodes[0]] })
    // Text that is too much, and text that is only unusual: a control character, and a multiline note.
    await file('hostile-text.json', { ...ADVISORY, nodes: ADVISORY.nodes.map((one, at) => (at === 0 ? { ...one, name: 'bad\u0000name' } : one)) })
    await file('multiline.json', { ...ADVISORY, nodes: ADVISORY.nodes.map((one, at) => (at === 0 ? { ...one, notes: 'First line\n\tSecond line\r\nThird' } : one)) })
    await file('one-of-two.json', { version: 3, diagrams: [{ id: 'a', name: 'A', model: ADVISORY }] })
    await file('two.json', { version: 3, diagrams: [{ id: 'a', name: 'A', model: ADVISORY }, { id: 'b', name: 'B', model: ADVISORY }] })
    await writeFile(join(dir, 'broken.json'), '{ not json')
    await writeFile(join(dir, 'huge.json'), Buffer.alloc(5 * 1024 * 1024 + 1))
  })

  afterAll(async () => {
    await rm(dir, { recursive: true, force: true })
  })

  it('matches diagrams by name across reordering and gates new diagrams independently', async () => {
    const before = join(dir, 'before-bundle.json')
    const after = join(dir, 'after-bundle.json')
    const same = { name: 'Unchanged', model: BLOCKING }
    const api = { name: 'API', model: ADVISORY }
    const changed = { ...ADVISORY, nodes: ADVISORY.nodes.map((node) => ({ ...node, name: node.name + ' v2' })) }
    await writeFile(before, JSON.stringify({ diagrams: [same, api, { name: 'Old', model: ADVISORY }] }))
    await writeFile(after, JSON.stringify({ diagrams: [{ ...api, model: changed }, same, { name: 'New', model: BLOCKING }] }))
    const result = recorder()
    expect(await runCli(['diff', before, after], result.io)).toBe(0)
    expect(result.out.join('\n')).toContain('"API": Service → Service v2')
    expect(result.out.join('\n')).not.toContain('Unchanged')
    const gated = recorder()
    expect(await runCli(['diff', '--gate', '--json', before, after], gated.io)).toBe(1)
    const report = JSON.parse(gated.out.join(''))
    expect(report.lines).toEqual(expect.arrayContaining(['removed diagram "Old"', 'added diagram "New"']))
    expect(report.addedInvariants).toEqual([expect.stringContaining('"New": core-timeout-budget')])

    await writeFile(after, JSON.stringify({ diagrams: [api, api] }))
    const duplicate = recorder()
    expect(await runCli(['diff', before, after], duplicate.io)).toBe(2)
    expect(duplicate.err.join('')).toContain('duplicate name')
  })

  it('exits 1 when an invariant is violated, and shows which one', async () => {
    const { io, out } = recorder()
    expect(await runCli(['check', join(dir, 'blocking.json')], io)).toBe(1)
    expect(out.join('\n')).toContain('core/core-timeout-budget')
    expect(out.join('\n')).toContain('invariant')
  })

  it('check exits 1 for a violated decision binding, for an unresolved one, and 0 without a binding', async () => {
    const edges = [access('svc-payments', 'db-payments', 'reads'), access('svc-reporting', 'db-payments', 'writes')]
    const violated = join(dir, 'binding-violated.json')
    const unresolved = join(dir, 'binding-unresolved.json')
    const unbound = join(dir, 'binding-unbound.json')
    await writeFile(violated, JSON.stringify(withBindings(paymentsDrawing(edges), [bindingFor()])))
    await writeFile(unresolved, JSON.stringify(withBindings(paymentsDrawing(edges), [bindingFor({ serviceId: 'svc-gone' })])))
    await writeFile(unbound, JSON.stringify(paymentsDrawing(edges)))

    const conflicted = recorder()
    expect(await runCli(['check', violated], conflicted.io)).toBe(1)
    expect(conflicted.out.join('\n')).toContain('core/core-decision-database-access')

    const open = recorder()
    expect(await runCli(['check', unresolved], open.io)).toBe(1)
    expect(open.out.join('\n')).toContain('blocked by 1 unresolved decision check')
    expect(open.out.join('\n')).toContain('The permitted service is not in this drawing.')

    expect(await runCli(['check', unbound], recorder().io)).toBe(0)
  })

  it('a conflict with a bound decision dismissed in the drawing still blocks, and the summary says why', async () => {
    const path = join(dir, 'binding-dismissed.json')
    const drawn = withBindings(paymentsDrawing([access('svc-reporting', 'db-payments', 'writes')]), [bindingFor()])
    await writeFile(path, JSON.stringify({ ...drawn, dismissed: ['core-decision-database-access:svc-reporting->db-payments'] }))
    const { io, out } = recorder()
    expect(await runCli(['check', path], io)).toBe(1)
    expect(out.join('\n')).toContain('core-decision-database-access')
    expect(out.join('\n')).toContain('(dismissed in the drawing)')
  })

  it('diff --gate exits 1 when the change leaves a decision check unresolved', async () => {
    const before = join(dir, 'binding-before.json')
    const after = join(dir, 'binding-after.json')
    await writeFile(before, JSON.stringify(paymentsDrawing([access('svc-payments', 'db-payments', 'reads')])))
    // The change binds the decision and removes the permitted service: nothing is contradicted, but nothing can be checked either.
    const drawn = paymentsDrawing([access('svc-payments', 'db-payments', 'reads')])
    const removed = { ...drawn, nodes: drawn.nodes.filter((one) => one.id !== 'svc-payments'), edges: [] }
    await writeFile(after, JSON.stringify(withBindings(removed, [bindingFor()])))

    const gated = recorder()
    expect(await runCli(['diff', '--gate', '--json', before, after], gated.io)).toBe(1)
    expect(JSON.parse(gated.out.join('')).newUnresolvedChecks).toEqual([{ source: 'decision-binding', decisionId: 'd1', reasons: ['service-not-found'] }])

    const plain = recorder()
    expect(await runCli(['diff', '--gate', before, after], plain.io)).toBe(1)
    expect(plain.out.join('\n')).toContain('new unresolved decision check: decision d1 · The permitted service is not in this drawing.')
  })

  it('check and diff --gate exit 1 when a connection into the database cannot be read, even on a line no other rule asks about', async () => {
    // A line that says one block depends on the other reaches into the database as far as the binding is concerned, and the check cannot say how.
    const depends = edge('svc-reporting', 'db-payments', { interaction: 'depends' }, 'rpt-depends')
    const before = join(dir, 'binding-plain.json')
    const after = join(dir, 'binding-depends.json')
    await writeFile(before, JSON.stringify(paymentsDrawing([access('svc-payments', 'db-payments', 'reads')])))
    await writeFile(after, JSON.stringify(withBindings(paymentsDrawing([access('svc-payments', 'db-payments', 'reads'), depends]), [bindingFor()])))

    const checked = recorder()
    expect(await runCli(['check', after], checked.io)).toBe(1)
    expect(checked.out.join('\n')).toContain('unresolved decision check: decision d1 · The connection does not say whether it reaches the data.')

    const gated = recorder()
    expect(await runCli(['diff', '--gate', before, after], gated.io)).toBe(1)
    expect(gated.out.join('\n')).toContain('new unresolved decision check: decision d1')
  })

  it('diff --gate does not treat an existing unresolved check as new when a single diagram in a bundle is renamed', async () => {
    const diagram = withBindings(paymentsDrawing([access('svc-payments', 'db-payments', 'reads')]), [bindingFor({ serviceId: 'svc-gone' })])
    const before = join(dir, 'bundle-before.json')
    const after = join(dir, 'bundle-after.json')
    await writeFile(before, JSON.stringify({ version: 3, diagrams: [{ id: 'top', name: 'Old name', model: diagram }] }))
    await writeFile(after, JSON.stringify({ version: 3, diagrams: [{ id: 'top', name: 'New name', model: diagram }] }))

    const gated = recorder()
    expect(await runCli(['diff', '--gate', '--json', before, after], gated.io)).toBe(0)
    expect(JSON.parse(gated.out.join('')).newUnresolvedChecks).toEqual([])
  })

  it('blocks on an invariant a policy names in turnsOff, and says only what was not asked', async () => {
    const rule = { id: 'who', severity: 'warn', appliesTo: ['database'], question: 'Who runs this?', why: 'Someone has to.' }
    const policy = { schemaVersion: 1, id: 'acme', name: 'Acme rules', version: '1.0.0', maintainer: 'Platform', description: '', rules: [rule], turnsOff: ['core-timeout-budget', 'core-no-cache'] }
    const path = join(dir, 'policy.json')
    await writeFile(path, JSON.stringify({ ...BLOCKING, policies: [policy] }))
    const { io, out } = recorder()
    expect(await runCli(['check', path], io)).toBe(1)
    expect(out.join('\n')).toContain('core-timeout-budget')
    expect(out.join('\n')).toContain('acme/who')
    expect(out).toContain('    From: Acme rules 1.0.0')
    const notAsked = ['  not asked, turned off by Acme rules 1.0.0: core-no-cache']
    expect(out.filter((line) => line.includes('not asked'))).toEqual(notAsked)

    // A dismissed invariant is not among the questions, and it still blocks.
    const asData = recorder()
    await runCli(['check', '--json', path], asData.io)
    const { blocking } = JSON.parse(asData.out.join('\n'))[0] as { blocking: { ruleId: string; targetId: string }[] }
    await writeFile(path, JSON.stringify({ ...BLOCKING, policies: [policy], dismissed: blocking.map((one) => `${one.ruleId}:${one.targetId}`) }))
    const again = recorder()
    expect(await runCli(['check', path], again.io)).toBe(1)
    expect(again.out.join('\n')).toContain('(dismissed in the drawing)')
    expect(again.out.filter((line) => line.includes('not asked'))).toEqual(notAsked)
  })

  it('exits 0 when every question is advisory, however serious', async () => {
    const { io, out } = recorder()
    expect(await runCli(['check', join(dir, 'high-advisory.json')], io)).toBe(0)
    // It is still shown, at its severity, and said to be a question rather than a proven fact.
    expect(out.join('\n')).toContain('HIGH')
    expect(out.join('\n')).toContain('advisory')
  })

  it('blocks on a decided number at a boundary', async () => {
    const { io, out } = recorder()
    expect(await runCli(['check', join(dir, 'numeric.json')], io)).toBe(1)
    expect(out.join('\n')).toContain('core/core-latency-budget-chain')
    expect(out.join('\n')).toContain('invariant')
  })

  it('does not block on an ambiguous path, which is only advisory', async () => {
    const { io, out } = recorder()
    expect(await runCli(['check', join(dir, 'ambiguous.json')], io)).toBe(0)
    expect(out.join('\n')).toContain('core/core-timeout-budget')
    expect(out.join('\n')).toContain('advisory')
  })

  it('runs the rules with the block types the drawing defines, as the browser does', async () => {
    const { io, out } = recorder()
    expect(await runCli(['check', join(dir, 'custom.json')], io)).toBe(1)
    expect(out.join('\n')).toContain('core/core-timeout-budget')
  })

  it('reviews a save that holds one diagram with unchanged output, and reviews every diagram in a bundle', async () => {
    const single = recorder()
    expect(await runCli(['check', '--json', join(dir, 'one-of-two.json')], single.io)).toBe(0)
    const [only] = JSON.parse(single.out.join('\n')) as Record<string, unknown>[]
    expect(only).toHaveProperty('name', 'A')
    expect(only).not.toHaveProperty('diagram')

    const singleStandalone = recorder()
    expect(await runCli(['check', '--json', join(dir, 'advisory.json')], singleStandalone.io)).toBe(0)
    const [standalone] = JSON.parse(singleStandalone.out.join('\n')) as Record<string, unknown>[]
    expect(standalone).not.toHaveProperty('name')
    expect(standalone).not.toHaveProperty('diagram')

    const singleText = recorder()
    expect(await runCli(['check', join(dir, 'advisory.json')], singleText.io)).toBe(0)
    expect(singleText.out[0]).toMatch(new RegExp(`^${join(dir, 'advisory.json').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} · \\d+ questions?$`))

    const bundle = recorder()
    expect(await runCli(['check', join(dir, 'two.json')], bundle.io)).toBe(0)
    expect(bundle.out.join('\n')).toContain(`${join(dir, 'two.json')}#a (A) ·`)
    expect(bundle.out.join('\n')).toContain(`${join(dir, 'two.json')}#b (B) ·`)

    const bundleJson = recorder()
    expect(await runCli(['check', '--json', join(dir, 'two.json')], bundleJson.io)).toBe(0)
    const entries = JSON.parse(bundleJson.out.join('\n')) as { file: string; name: string; diagram: string; blocking: unknown[] }[]
    expect(entries.map(({ name, diagram }) => ({ name, diagram }))).toEqual([
      { name: 'A', diagram: 'a' },
      { name: 'B', diagram: 'b' },
    ])

    // Single-diagram-only commands still refuse multi-diagram files and name the commands that work.
    const stale = recorder()
    expect(await runCli(['freshness', join(dir, 'two.json')], stale.io)).toBe(2)
    expect(stale.err.join('\n')).toContain('holds 2 diagrams')
    expect(stale.err.join('\n')).toContain('check, questions, diff or context')
  })

  it('exits 1 for check and 0 for questions when only an inner diagram has a blocking finding, naming that diagram', async () => {
    const path = join(dir, 'inner-blocking.json')
    await writeFile(
      path,
      JSON.stringify({
        documentId: 'doc',
        diagrams: [
          {
            id: 'overview',
            name: 'Overview',
            model: {
              ...ADVISORY,
              nodes: ADVISORY.nodes.map((one) => (one.id === 'svc' ? { ...one, opens: 'inside' } : one)),
            },
          },
          { id: 'inside', name: 'Service inside', model: BLOCKING },
        ],
      }),
    )

    const checked = recorder()
    expect(await runCli(['check', path], checked.io)).toBe(1)
    const text = checked.out.join('\n')
    expect(text).toContain(`${path}#overview (Overview) ·`)
    expect(text).toContain(`${path}#inside (Service inside) ·`)
    expect(text).toContain('core/core-timeout-budget')

    const checkedJson = recorder()
    expect(await runCli(['check', '--json', path], checkedJson.io)).toBe(1)
    const data = JSON.parse(checkedJson.out.join('\n')) as { diagram: string; name: string; blocking: { ruleId: string }[] }[]
    expect(data).toHaveLength(2)
    expect(data[0]).toMatchObject({ diagram: 'overview', name: 'Overview', blocking: [] })
    expect(data[1]).toMatchObject({ diagram: 'inside', name: 'Service inside' })
    expect(data[1]?.blocking).toContainEqual(expect.objectContaining({ ruleId: 'core-timeout-budget' }))

    const asked = recorder()
    expect(await runCli(['questions', path], asked.io)).toBe(0)
    expect(asked.out.join('\n')).toContain(`${path}#inside (Service inside) ·`)
    expect(asked.out.join('\n')).toContain('core/core-timeout-budget')
  })

  it('exits 2 and names the broken inner diagram even when another diagram has a blocking finding', async () => {
    const brokenCases: [string, unknown, string][] = [
      [
        'broken-inner-edge.json',
        {
          diagrams: [
            { id: 'overview', name: 'Overview', model: BLOCKING },
            { id: 'inside', name: 'Inside', model: { ...ADVISORY, edges: [{ id: 'e1', from: 'svc', to: 'ghost', props: {} }] } },
          ],
        },
        '#inside (Inside)',
      ],
      [
        'broken-inner-schema.json',
        {
          diagrams: [
            { id: 'overview', name: 'Overview', model: BLOCKING },
            { id: 'inside', name: 'Inside', model: { version: 1, nodes: [{ id: 'a' }] } },
          ],
        },
        '#inside (Inside)',
      ],
      [
        'broken-inner-missing-model.json',
        {
          diagrams: [
            { id: 'overview', name: 'Overview', model: BLOCKING },
            { id: 'inside', name: 'Inside' },
          ],
        },
        'diagram 2',
      ],
      [
        'broken-inner-missing-id.json',
        {
          diagrams: [
            { id: 'overview', name: 'Overview', model: BLOCKING },
            { name: 'Inside', model: ADVISORY },
          ],
        },
        'non-empty ID',
      ],
      [
        'broken-inner-duplicate-id.json',
        {
          diagrams: [
            { id: 'same', name: 'Overview', model: BLOCKING },
            { id: 'same', name: 'Inside', model: ADVISORY },
          ],
        },
        'duplicate id "same"',
      ],
      [
        'broken-inner-flow.json',
        {
          diagrams: [
            {
              id: 'overview',
              name: 'Overview',
              model: {
                ...ADVISORY,
                flows: [{ id: 'f1', name: 'Flow', steps: [{ id: 's1', type: 'message', caption: 'Jump', diagram: 'missing', nodes: ['x'] }] }],
              },
            },
            { id: 'inside', name: 'Inside', model: ADVISORY },
          ],
        },
        'missing',
      ],
    ]
    for (const [name, content, expected] of brokenCases) {
      const path = join(dir, name)
      await writeFile(path, JSON.stringify(content))
      for (const command of ['check', 'questions'] as const) {
        const result = recorder()
        expect(await runCli([command, path], result.io), `${command} ${name}`).toBe(2)
        expect(result.err.join('\n'), `${command} ${name}`).toContain(expected)
      }
    }
  })

  it('enforces whole-file limits across diagrams in check and questions', async () => {
    const many = join(dir, 'too-many-diagrams.json')
    await writeFile(
      many,
      JSON.stringify({ diagrams: Array.from({ length: 101 }, (_, i) => ({ id: `d${i}`, name: `D${i}`, model: { version: 1, nodes: [], edges: [] } })) }),
    )
    const manyResult = recorder()
    expect(await runCli(['check', many], manyResult.io)).toBe(2)
    expect(manyResult.err.join('\n')).toContain('100 diagrams')

    const tooManyBlocks = join(dir, 'too-many-blocks.json')
    const nodesOf = (count: number, prefix: string) =>
      Array.from({ length: count }, (_, i) => ({ id: `${prefix}${i}`, type: 'service', name: `${prefix}${i}`, props: {} }))
    await writeFile(
      tooManyBlocks,
      JSON.stringify({
        diagrams: [
          { id: 'a', name: 'A', model: { version: 1, nodes: nodesOf(5001, 'a'), edges: [] } },
          { id: 'b', name: 'B', model: { version: 1, nodes: nodesOf(5000, 'b'), edges: [] } },
        ],
      }),
    )
    const blocksResult = recorder()
    expect(await runCli(['check', tooManyBlocks], blocksResult.io)).toBe(2)
    expect(blocksResult.err.join('\n')).toContain('block or connection limit')

    const badMeta = join(dir, 'bad-bundle-meta.json')
    await writeFile(badMeta, JSON.stringify({ documentId: 'bad\u0000id', diagrams: [{ id: 'a', name: 'A', model: ADVISORY }, { id: 'b', name: 'B', model: ADVISORY }] }))
    const metaResult = recorder()
    expect(await runCli(['questions', badMeta], metaResult.io)).toBe(2)
    expect(metaResult.err.join('\n')).toContain('control character')
  })

  it('escapes control-like newlines in multi-diagram headings', async () => {
    const path = join(dir, 'newline-heading.json')
    await writeFile(
      path,
      JSON.stringify({
        diagrams: [
          { id: 'a', name: 'One\n  fake line', model: ADVISORY },
          { id: 'b', name: 'Two', model: ADVISORY },
        ],
      }),
    )
    const result = recorder()
    expect(await runCli(['check', path], result.io)).toBe(0)
    expect(result.out).not.toContain('  fake line')
    expect(result.out.join('\n')).toContain('\\u000a')
  })

  it('blocks an otherwise valid generated value until it is confirmed', async () => {
    const { io, out } = recorder()
    expect(await runCli(['check', join(dir, 'guessed.json')], io)).toBe(1)
    expect(out.join('\n')).toContain('core/core-unconfirmed-evidence')
    expect(out.join('\n')).toContain('unverified')
  })

  it('passes a confirmed generated value', async () => {
    const { io } = recorder()
    expect(await runCli(['check', join(dir, 'confirmed.json')], io)).toBe(0)
  })

  it('still blocks a confirmed contradiction', async () => {
    const { io, out } = recorder()
    expect(await runCli(['check', join(dir, 'confirmed-contradiction.json')], io)).toBe(1)
    expect(out.join('\n')).toContain('core/core-timeout-budget')
    expect(out.join('\n')).toContain('violated')
  })

  it('marks a guess-made overrun unverified, beside the guess itself', async () => {
    const { io, out } = recorder()
    expect(await runCli(['check', '--json', join(dir, 'guessed-contradiction.json')], io)).toBe(1)
    const [review] = JSON.parse(out.join('\n')) as { blocking: { ruleId: string; outcome: string }[] }[]
    // The overrun rests on a retry count nobody confirmed, and the count is unverified beside it:
    // nothing here is proven, and nothing passes. Exactly two findings, both unverified.
    expect(review?.blocking.map((finding) => `${finding.ruleId}:${finding.outcome}`).sort()).toEqual([
      'core-timeout-budget:unverified',
      'core-unconfirmed-evidence:unverified',
    ])
  })

  it('blocks a valid guessed value on the unverified finding alone', async () => {
    const { io, out } = recorder()
    expect(await runCli(['check', '--json', join(dir, 'guessed.json')], io)).toBe(1)
    const [review] = JSON.parse(out.join('\n')) as { blocking: { ruleId: string; outcome: string }[] }[]
    expect(review?.blocking).toEqual([expect.objectContaining({ ruleId: 'core-unconfirmed-evidence', outcome: 'unverified' })])
  })

  it('does not fail a change that only confirms a value', async () => {
    const { io, out } = recorder()
    // The invariant was already there as unverified; the confirmation proves it, and the gate diff
    // reads the invariant, not the outcome, so this is not a new one.
    expect(await runCli(['diff', '--gate', join(dir, 'guessed-contradiction.json'), join(dir, 'confirmed-contradiction.json')], io)).toBe(0)
    expect(out.join('\n')).toContain('no invariant was added')
  })

  it('tells two findings apart however their names read', async () => {
    const { io, out } = recorder()
    // A guess on a connection whose id carries a colon, and a guess on the property that text names:
    // different findings on different subjects, so the second is a new invariant to the gate.
    expect(await runCli(['diff', '--gate', join(dir, 'colon-target.json'), join(dir, 'colon-property.json')], io)).toBe(1)
    expect(out.join('\n')).toContain('new invariant: core-unconfirmed-evidence@e:unverified:timeoutMs')
  })

  it('does not let missing author details turn an unverified result into a pass', async () => {
    const { io, out } = recorder()
    expect(await runCli(['check', join(dir, 'inferred-nobody.json')], io)).toBe(1)
    expect(out.join('\n')).toContain('unverified')
  })

  it('still blocks on a finding dismissed in the drawing', async () => {
    const { io, out } = recorder()
    expect(await runCli(['check', join(dir, 'dismissed.json')], io)).toBe(1)
    expect(out.join('\n')).toContain('dismissed in the drawing')
  })

  it('keeps a multiline note, and refuses a control character', async () => {
    expect(await runCli(['check', join(dir, 'multiline.json')], recorder().io)).toBe(0)
    const { io, err } = recorder()
    expect(await runCli(['check', join(dir, 'hostile-text.json')], io)).toBe(2)
    expect(err.join('\n')).toContain('control character')
    expect(err.join('\n')).toContain('nodes[0].name')
  })

  it('exits 0 for questions even when an invariant is violated', async () => {
    const { io } = recorder()
    expect(await runCli(['questions', join(dir, 'blocking.json')], io)).toBe(0)
  })

  it('exits 2 for input that cannot be read, before saying anything about rules', async () => {
    for (const name of ['broken.json', 'huge.json', 'missing.json']) {
      const { io, err } = recorder()
      expect(await runCli(['check', join(dir, name)], io)).toBe(2)
      expect(err.length).toBeGreaterThan(0)
    }
  })

  it('exits 2 for a diagram that does not hold together as written, rather than reading less of it', async () => {
    const cases: [name: string, said: string][] = [
      ['dangling.json', 'left out'],
      ['bad-parent.json', 'not a group'],
      ['no-pack.json', 'not installed'],
      ['schema-error.json', 'is missing'],
      ['duplicate.json', 'share the id'],
    ]
    for (const [name, said] of cases) {
      const { io, err } = recorder()
      expect(await runCli(['check', join(dir, name)], io), name).toBe(2)
      expect(err.join('\n'), name).toContain(said)
    }
  })

  it('exits 2 for an unsupported diagram version with guidance and leaves the file bytes unchanged', async () => {
    const path = join(dir, 'unsupported-version.json')
    const raw = JSON.stringify({ ...ADVISORY, version: 2 }, null, 2) + '\n'
    await writeFile(path, raw, 'utf8')
    const { io, err } = recorder()
    expect(await runCli(['check', path], io)).toBe(2)
    const said = err.join('\n')
    expect(said).toContain('unsupported diagram version 2 (supported: 1).')
    expect(said).toContain('Keep the original file unchanged.')
    expect(said).toContain('Upgrade Sruja')
    expect(said).toContain('restore a backup saved in version 1')
    expect(await readFile(path, 'utf8')).toBe(raw)
  })

  it('exits 2 for a usage error', async () => {
    const { io, err } = recorder()
    expect(await runCli(['check'], io)).toBe(2)
    expect(err.join('\n')).toContain('name at least one diagram file')
    expect(await runCli(['check', '--nope', join(dir, 'blocking.json')], recorder().io)).toBe(2)
    expect(await runCli(['nonsense'], recorder().io)).toBe(2)
  })

  it('writes a review as labelled JSON when asked', async () => {
    const { io, out } = recorder()
    expect(await runCli(['check', '--json', join(dir, 'blocking.json')], io)).toBe(1)
    const [review] = JSON.parse(out.join('\n')) as { revision: string; packs: { id: string }[]; questions: { kind: string }[]; blocking: { ruleId: string; targetId: string; outcome: string }[] }[]
    expect(review?.revision).toMatch(/^sha256:[0-9a-f]{64}$/)
    expect(review?.packs[0]?.id).toBe('core')
    expect(review?.questions.some((question) => question.kind === 'invariant')).toBe(true)
    expect(review?.blocking).toContainEqual(expect.objectContaining({ ruleId: 'core-timeout-budget', targetId: 'e2', outcome: 'violated' }))
  })

  it('says nothing changed between a drawing and itself', async () => {
    const { io, out } = recorder()
    expect(await runCli(['diff', join(dir, 'advisory.json'), join(dir, 'advisory.json')], io)).toBe(0)
    expect(out.join('\n')).toContain('nothing changed')
  })

  it('names a block that became another type and a connection that was reversed', async () => {
    const before = model([node('api', 'service'), node('store', 'database')], [edge('api', 'store', {}, 'e1')])
    const after = { ...before, nodes: [before.nodes[0]!, { ...before.nodes[1]!, type: 'cache' }], edges: [edge('store', 'api', {}, 'e1')] }
    const [one, two] = [join(dir, 'type-before.json'), join(dir, 'type-after.json')]
    await writeFile(one, JSON.stringify(before))
    await writeFile(two, JSON.stringify(after))

    const { io, out } = recorder()
    expect(await runCli(['diff', one, two], io)).toBe(0)
    const said = out.join('\n')
    expect(said).toContain('type database → cache')
    expect(said).toContain(`${after.nodes[1]!.name} → ${after.nodes[0]!.name}: was ${after.nodes[0]!.name} → ${after.nodes[1]!.name}`)
  })

  it('names what a change adds', async () => {
    const { io, out } = recorder()
    expect(await runCli(['diff', join(dir, 'advisory.json'), join(dir, 'changed.json')], io)).toBe(0)
    expect(out.join('\n')).toContain('+ API (service)')
  })

  it('exits 2 for a diff that does not name exactly two files', async () => {
    const { io } = recorder()
    expect(await runCli(['diff', join(dir, 'advisory.json')], io)).toBe(2)
  })

  it('gates a change that adds an invariant, and only then', async () => {
    const worse = recorder()
    expect(await runCli(['diff', '--gate', join(dir, 'advisory.json'), join(dir, 'blocking.json')], worse.io)).toBe(1)
    // Named as every release since v0.2.0 has named it, with how it came out: a CI that reads the text keeps reading it.
    expect(worse.out.join('\n')).toContain('new invariant: core-timeout-budget@e2:violated')

    // The same change without the gate is only read.
    expect(await runCli(['diff', join(dir, 'advisory.json'), join(dir, 'blocking.json')], recorder().io)).toBe(0)

    const settled = recorder()
    expect(await runCli(['diff', '--gate', join(dir, 'blocking.json'), join(dir, 'advisory.json')], settled.io)).toBe(0)
    expect(settled.out.join('\n')).toContain('no invariant was added')

    const same = recorder()
    expect(await runCli(['diff', '--gate', join(dir, 'advisory.json'), join(dir, 'advisory.json')], same.io)).toBe(0)
  })

  it('keeps two guesses on one target apart, so the gate sees the second', async () => {
    const one = join(dir, 'one-guess.json')
    const two = join(dir, 'two-guesses.json')
    const worse = recorder()
    expect(await runCli(['diff', '--gate', '--json', one, two], worse.io)).toBe(1)
    expect((JSON.parse(worse.out.join('\n')) as { addedInvariants: string[] }).addedInvariants).toEqual(['core-unconfirmed-evidence@e1:unverified:retries'])

    const better = recorder()
    expect(await runCli(['diff', '--gate', '--json', two, one], better.io)).toBe(0)
    expect((JSON.parse(better.out.join('\n')) as { addedInvariants: string[] }).addedInvariants).toEqual([])
  })

  it('says what changed since the saved review, and gates only on a change after it', async () => {
    const clean = recorder()
    expect(await runCli(['freshness', '--gate', join(dir, 'reviewed.json')], clean.io)).toBe(0)
    expect(clean.out.join('\n')).toContain('Reviewed by Asha on 2026-12-01')
    expect(clean.out.join('\n')).toContain('no changes since review')

    const stale = recorder()
    expect(await runCli(['freshness', '--gate', join(dir, 'changed-since.json')], stale.io)).toBe(1)
    expect(stale.out.join('\n')).toContain('1 change since review')

    // Without the gate it is only read; a drawing never reviewed is not a failure.
    expect(await runCli(['freshness', join(dir, 'changed-since.json')], recorder().io)).toBe(0)
    expect(await runCli(['freshness', '--gate', join(dir, 'advisory.json')], recorder().io)).toBe(0)
  })

  it('never passes a saved review it cannot read, and reads the date a baseline carries', async () => {
    const broken = recorder()
    expect(await runCli(['freshness', '--gate', join(dir, 'unreadable-baseline.json')], broken.io)).toBe(2)
    expect(broken.out.join('\n')).toContain('the saved review could not be read')
    // An empty snapshot is kept by the reader, so it is a review that cannot be read, not no review.
    expect(await runCli(['freshness', '--gate', join(dir, 'empty-baseline.json')], recorder().io)).toBe(2)

    // The baseline is the review's own record: a missing checked date does not make it never reviewed.
    const only = recorder()
    expect(await runCli(['freshness', '--gate', join(dir, 'baseline-only.json')], only.io)).toBe(0)
    expect(only.out.join('\n')).toContain('Reviewed by Asha on 2026-12-01')
  })

  it('writes the freshness as JSON when asked', async () => {
    const { io, out } = recorder()
    expect(await runCli(['freshness', '--json', join(dir, 'reviewed.json'), join(dir, 'changed-since.json')], io)).toBe(0)
    const [fresh, stale] = JSON.parse(out.join('\n')) as { file: string; reviewed: { by: string; at: string }; changedSince: number }[]
    expect(fresh?.file).toBe(join(dir, 'reviewed.json'))
    expect(fresh?.reviewed).toEqual({ by: 'Asha', at: '2026-12-01' })
    expect(fresh?.changedSince).toBe(0)
    expect(stale?.changedSince).toBe(1)
  })

  it('takes --gate only where it means something', async () => {
    const { io, err } = recorder()
    expect(await runCli(['check', '--gate', join(dir, 'advisory.json')], io)).toBe(2)
    expect(err.join('\n')).toContain('unknown option "--gate"')
  })

  it('goes on when the host closed the command\'s stderr, instead of ending on the next word said there', async () => {
    // The real streams of a real process: its stderr pipe is closed under it, as a host can close the command's.
    const script = [
      `const { consoleIo } = await import(${JSON.stringify(new URL('./run.ts', import.meta.url).href)})`,
      `process.stdout.write('ready\\n')`,
      `process.stdin.once('data', () => {`,
      `  consoleIo.err('said to a closed pipe')`,
      `  consoleIo.err('and again')`,
      `  setTimeout(() => { process.stdout.write('alive\\n'); process.exit(0) }, 300)`,
      `})`,
    ].join('\n')
    const child = spawn(process.execPath, ['--input-type=module', '-e', script], { stdio: ['pipe', 'pipe', 'pipe'] })
    let stdout = ''
    child.stdout!.on('data', (chunk: Buffer) => (stdout += chunk.toString()))
    child.stderr!.on('error', () => undefined)
    const exited = new Promise<number | null>((done) => child.once('close', done))
    await new Promise<void>((done) => child.stdout!.once('data', () => done()))

    child.stderr!.destroy()
    child.stdin!.write('go\n')

    // The word on the closed pipe fails to go out, and the command is still there a moment later.
    expect(await exited).toBe(0)
    expect(stdout).toContain('alive')
  })

  it('names --project in the usage text, and refuses an mcp run that grants nothing', async () => {
    const { io, out } = recorder()
    expect(await runCli(['--help'], io)).toBe(0)
    expect(out.join('\n')).toContain('sruja mcp --project <dir>')
    const nothing = recorder()
    expect(await runCli(['mcp'], nothing.io)).toBe(2)
    expect(nothing.err.join('\n')).toContain('--project')
  })

  it('serves only the architecture folder of a project, before and after the folder exists', async () => {
    const project = await mkdtemp(join(tmpdir(), 'sruja-mcp-project-'))
    await writeFile(join(project, 'package.json'), '{}')
    // The server runs until its input ends, so the whole conversation is one child process.
    const main = fileURLToPath(new URL('./main.ts', import.meta.url))
    const conversation = (path: string) =>
      new Promise<{ code: number; stdout: string; stderr: string }>((resolve) => {
        const child = spawn(process.execPath, [main, 'mcp', '--project', project], { cwd: project })
        let stdout = ''
        let stderr = ''
        child.stdout.on('data', (chunk: Buffer) => (stdout += chunk.toString()))
        child.stderr.on('data', (chunk: Buffer) => (stderr += chunk.toString()))
        child.on('close', (code) => resolve({ code: code ?? 0, stdout, stderr }))
        child.stdin.end(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'review_open', arguments: { path } } }) + '\n')
      })
    type Answer = { result: { isError?: boolean; structuredContent: { code?: string; error?: string; file?: string } } }
    const answer = (run: { stdout: string }) => (JSON.parse(run.stdout) as Answer).result
    try {
      // Before the folder exists the server starts, and a request is refused in clear words.
      const early = await conversation('system.json')
      expect(early.code).toBe(0)
      expect(early.stderr).toBe('')
      expect(answer(early).isError).toBe(true)
      expect(answer(early).structuredContent.code).toBe('input_error')
      expect(answer(early).structuredContent.error).toContain('architecture')

      // The project's own files are not reachable, whether named relatively or absolutely.
      for (const path of ['../package.json', 'package.json', join(project, 'package.json')]) {
        expect(answer(await conversation(path)).isError, path).toBe(true)
      }
      await expect(readFile(join(project, 'package.json'), 'utf8')).resolves.toBe('{}')

      // Once an agent makes the folder, the same command reads it; the server never made it.
      await mkdir(join(project, 'architecture'))
      await writeFile(join(project, 'architecture', 'system.json'), JSON.stringify(ADVISORY))
      const opened = answer(await conversation('system.json'))
      // A successful result leaves isError out, as the protocol allows.
      expect(opened.isError).not.toBe(true)
      expect(opened.structuredContent.file).toContain('architecture')
    } finally {
      await rm(project, { recursive: true, force: true })
    }
  }, 20_000)

  it('refuses to start for a project folder that does not exist, and for one whose architecture is a link', async () => {
    const missing = recorder()
    expect(await runCli(['mcp', '--project', join(dir, 'nowhere')], missing.io)).toBe(2)
    expect(missing.err.join('\n')).toContain('not a directory that exists')

    const base = await mkdtemp(join(tmpdir(), 'sruja-mcp-linked-'))
    const project = join(base, 'project')
    const outside = join(base, 'outside')
    await mkdir(project)
    await mkdir(outside)
    await symlink(outside, join(project, 'architecture'))
    const linked = recorder()
    expect(await runCli(['mcp', '--project', project], linked.io)).toBe(2)
    expect(linked.err.join('\n')).toContain('symbolic link')
    await rm(base, { recursive: true, force: true })
  })

  it('takes one project, and not together with --allow, so a path always means the same file', async () => {
    for (const args of [['--project', dir, '--allow', dir], ['--project', dir, '--project', dir], ['--project', '']]) {
      expect(await runCli(['mcp', ...args], recorder().io), args.join(' ')).toBe(2)
    }
  })

  it('refuses an unknown option to mcp, and a --project or --allow without a directory', async () => {
    for (const args of [['mcp', '--nope', dir], ['mcp', '--project'], ['mcp', '--allow'], ['mcp', 'extra']]) {
      const { io, err } = recorder()
      expect(await runCli(args, io), args.join(' ')).toBe(2)
      expect(err.length, args.join(' ')).toBeGreaterThan(0)
    }
  })

  it('names --link in the usage text, and refuses it without a file, with a file outside the grant, or without a grant', async () => {
    const { io, out } = recorder()
    expect(await runCli(['--help'], io)).toBe(0)
    expect(out.join('\n')).toContain('sruja mcp --project <dir> --link <file>')

    const project = await mkdtemp(join(tmpdir(), 'sruja-mcp-link-'))
    try {
      await mkdir(join(project, 'architecture'))
      const file = join(project, 'architecture', 'system.json')
      await writeFile(file, JSON.stringify(ADVISORY))
      await writeFile(join(project, 'package.json'), '{}')
      const refused = [
        ['mcp', '--project', project, '--link'],
        ['mcp', '--project', project, '--link', 'system.json'],
        ['mcp', '--project', project, '--link', join(project, 'package.json')],
        ['mcp', '--project', project, '--link', join(dir, 'advisory.json')],
        ['mcp', '--link', file],
        ['mcp', '--allow', dir, '--link', file],
        ['mcp', '--project', project, '--link', file, '--no-open', '--nope'],
        ['mcp', '--project', project, '--no-open'],
        ['mcp', '--project', project, '--link', file, '--link', file],
      ]
      for (const args of refused) {
        const { io, err } = recorder()
        expect(await runCli(args, io), args.join(' ')).toBe(2)
        expect(err.length, args.join(' ')).toBeGreaterThan(0)
      }
      // A file under a plain --allow grant passes the file checks the same way, and fails later on the missing editor.
      const allowed = recorder()
      expect(await runCli(['mcp', '--allow', dir, '--link', join(dir, 'advisory.json')], allowed.io)).toBe(2)
      expect(allowed.err.join('\n')).toContain('packed command')
    } finally {
      await rm(project, { recursive: true, force: true })
    }
  })

  it('refuses --link from a checkout before serving, since only the packed command carries the editor', async () => {
    const project = await mkdtemp(join(tmpdir(), 'sruja-mcp-link-source-'))
    try {
      await mkdir(join(project, 'architecture'))
      const file = join(project, 'architecture', 'system.json')
      await writeFile(file, JSON.stringify(ADVISORY))
      const { io, err, out } = recorder()
      expect(await runCli(['mcp', '--project', project, '--link', file], io)).toBe(2)
      expect(err.join('\n')).toContain('packed command')
      expect(out).toEqual([])
    } finally {
      await rm(project, { recursive: true, force: true })
    }
  })

  it('refuses --link before serving for a file the editor could not open, and takes a blank one as a new file', async () => {
    const project = await mkdtemp(join(tmpdir(), 'sruja-mcp-link-unreadable-'))
    try {
      await mkdir(join(project, 'architecture'))
      const broken = join(project, 'architecture', 'broken.json')
      await writeFile(broken, '{ "version": 1, "nodes": [{"id": "a"}] }')
      const refused = recorder()
      expect(await runCli(['mcp', '--project', project, '--link', broken], refused.io)).toBe(2)
      expect(refused.err.join('\n')).toContain('broken.json')
      expect(refused.err.join('\n')).toContain('cannot be opened by the editor')
      expect(refused.err.join('\n')).not.toContain('packed command')

      // A file that is not UTF-8 is refused the same way, before anything is served.
      await writeFile(broken, Buffer.from([0xff, 0xfe, 0xfd]))
      expect(await runCli(['mcp', '--project', project, '--link', broken], recorder().io)).toBe(2)

      // An empty file is a new one: it passes this check, and fails later only on the missing editor.
      await writeFile(broken, '')
      const blank = recorder()
      expect(await runCli(['mcp', '--project', project, '--link', broken], blank.io)).toBe(2)
      expect(blank.err.join('\n')).toContain('packed command')
    } finally {
      await rm(project, { recursive: true, force: true })
    }
  })

  it('names --ask in the usage text, takes only codex and only with --project, and passes it with --link to the editor check', async () => {
    const { io, out } = recorder()
    expect(await runCli(['--help'], io)).toBe(0)
    expect(out.join('\n')).toContain('--ask codex')

    const project = await mkdtemp(join(tmpdir(), 'sruja-mcp-ask-'))
    try {
      await mkdir(join(project, 'architecture'))
      const file = join(project, 'architecture', 'system.json')
      await writeFile(file, JSON.stringify(ADVISORY))
      // A client it does not have, none named, twice, without a project, or with --allow instead.
      for (const args of [
        ['mcp', '--project', project, '--ask'],
        ['mcp', '--project', project, '--ask', 'claude'],
        ['mcp', '--project', project, '--ask', 'codex', '--ask', 'codex'],
        ['mcp', '--ask', 'codex'],
        ['mcp', '--allow', dir, '--ask', 'codex'],
      ]) {
        const { io, err } = recorder()
        expect(await runCli(args, io), args.join(' ')).toBe(2)
        expect(err.length, args.join(' ')).toBeGreaterThan(0)
      }
      // Accepted with --project, and the client is only made where a link starts: from a checkout that fails, as --link does, on the missing editor.
      const accepted = recorder()
      expect(await runCli(['mcp', '--project', project, '--link', file, '--ask', 'codex'], accepted.io)).toBe(2)
      expect(accepted.err.join('\n')).toContain('packed command')
      expect(accepted.err.join('\n')).not.toContain('--ask')
    } finally {
      await rm(project, { recursive: true, force: true })
    }
  })
  it('locks applied policies independently of new violations and reports edited IDs', async () => {
    const rule = { id: 'owner', appliesTo: ['database'], severity: 'warn', question: 'Who owns this?', why: 'Route incidents.', when: { prop: 'owner', isEmpty: true } }
    const policy = { schemaVersion: 1, id: 'risk', name: 'Risk', version: '1', maintainer: 'Security', description: '', rules: [rule] }
    const original = join(dir, 'locked.json')
    const edit = join(dir, 'edit.json')
    const fixed = join(dir, 'repaired-owner.json')
    const removed = join(dir, 'advisory.json')
    await writeFile(original, JSON.stringify({ ...ADVISORY, policies: [policy] }))
    await writeFile(edit, JSON.stringify({ ...ADVISORY, policies: [{ ...policy, description: 'New guidance' }] }))
    await writeFile(fixed, JSON.stringify({ ...ADVISORY, policies: [policy], nodes: ADVISORY.nodes.map(n => n.id === 'db' ? { ...n, props: { ...n.props, owner: 'Operations' } } : n) }))
    for (const [a, b] of [[original, edit], [original, removed], [removed, original]] as const) {
      const result = recorder()
      expect(await runCli(['diff', '--lock-policies', '--json', a, b], result.io)).toBe(1)
      expect(JSON.parse(result.out.join('')).changedPolicyIds).toEqual(['risk'])
    }
    const unlocked = recorder()
    expect(await runCli(['diff', '--json', '--gate', original, removed], unlocked.io)).toBe(0)
    const data = JSON.parse(unlocked.out.join(''))
    expect(data).not.toHaveProperty('changedPolicyIds')
    expect(data.settled).not.toContain(rule.question)
    expect(data.lines.join(' ')).toContain('risk/owner')
    const locked = recorder()
    expect(await runCli(['diff', '--gate', '--lock-policies', original, removed], locked.io)).toBe(1)
    expect(locked.out.join(' ')).toContain('changed policy: risk')
    expect(await runCli(['diff', '--lock-policies', '--gate', original, fixed], recorder().io)).toBe(0)
    expect(await runCli(['diff', '--lock-policies', '--gate', removed, join(dir, 'blocking.json')], recorder().io)).toBe(1)
    expect(await runCli(['check', '--lock-policies', original], recorder().io)).toBe(2)
    expect(await runCli(['diff', '--lock-policies', original], recorder().io)).toBe(2)
  })
})
