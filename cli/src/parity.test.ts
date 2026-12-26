import { readFileSync } from 'node:fs'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { Ajv2020 } from 'ajv/dist/2020.js'
import { confirmEvidence } from '../../src/model/evidence.ts'
import { systemFromOutline } from '../../src/model/fromOutline.ts'
import { readPolicyRecords } from '../../src/model/policyRecords.ts'
import { parseModel } from '../../src/model/validate.ts'
import { core } from '../../src/packs/core/manifest.ts'
import { packRegistry, packsOfModel } from '../../src/packs/appRegistry.ts'
import { packRefsOf } from '../../src/packs/registry.ts'
import { mergeFindings, questionKey, runRules } from '../../src/rules/engine.ts'
import type { Question } from '../../src/rules/engine.ts'
import { policyRecordStandings } from '../../src/rules/policyRecordStanding.ts'
import { findingKey } from '../../src/rules/types.ts'
import type { Finding } from '../../src/rules/types.ts'
import { shownReview } from '../../src/rules/shown.ts'
import { TOOLS, TRUST } from './mcp/contract.ts'
import { allowedRoots } from './mcp/paths.ts'
import type { GrantedRoot } from './mcp/paths.ts'
import { handleMessage } from './mcp/server.ts'
import { callTool } from './mcp/tools.ts'
import type { McpContext, ToolResult } from './mcp/tools.ts'
import { nodeRegistry } from './packs.ts'
import { MAX_FILE_BYTES, revisionOf } from './readInput.ts'
import * as report from './reviewData.ts'
import { questionData, reviewData } from './reviewData.ts'
import { reviewText } from './report.ts'
import { reviewDiagram } from './review.ts'
import { runCli } from './run.ts'
import { CUSTOM } from './testing/custom.ts'
import { EVERY_KIND, READERS, RESTORE, TODAY, asWrittenAbout, twoLedgers } from './testing/records.ts'
import { accessReview, ledgerDrawing, recoveryReadiness } from './testing/policies.ts'

/*
 * One review, three ways of asking it: the app's own review function (over Vite's pack glob, which
 * the test runner also provides), the CLI's registry of imported manifests, and the MCP server over
 * JSON-RPC. The tuple is (pack, rule, severity, kind, outcome, targets), per question with its
 * targets joined, since one question can group several findings; a question's findings share a
 * kind and outcome. The gate is the same tuple for the invariant findings, dismissed and answered
 * ones included.
 */
const ROOT = fileURLToPath(new URL('../../', import.meta.url))

// Preserve order and multiplicity. Merging questions and sorting targets can hide a missing or reordered finding.
function rawFindings(visible: readonly Finding[], gate: readonly Finding[]) {
  const tuple = (finding: Finding) => ({
    packId: finding.packId, key: findingKey(finding), severity: finding.severity,
    kind: finding.kind ?? 'advisory', outcome: finding.outcome, propertyKey: finding.propertyKey,
  })
  return { visible: visible.map(tuple), gate: gate.filter((finding) => finding.kind === 'invariant').map(tuple) }
}

type Surface = { raw: ReturnType<typeof rawFindings>; packs: string[]; visible: string[]; gate: string[]; rules?: string[]; dismissed?: string[]; controls: string[] }

type Drawing = { path: string; text: string; diagram: Record<string, unknown> }

/** Every example that is one diagram, and the trap. A save holding several is refused by the CLI, and tested there. */
const DRAWINGS: Drawing[] = [...(await readdir(join(ROOT, 'examples'))).filter((name) => name.endsWith('.json')).sort().map((name) => `examples/${name}`), 'src/testing/trap.json']
  .flatMap((path) => {
    const text = readFileSync(join(ROOT, path), 'utf8')
    const diagram: unknown = JSON.parse(text)
    return typeof diagram === 'object' && diagram !== null && Array.isArray((diagram as { nodes?: unknown }).nodes) ? [{ path, text, diagram: diagram as Record<string, unknown> }] : []
  })

function tupleOf(question: Question): string {
  const targets = question.findings.map((finding) => finding.targetId).sort().join(',')
  return `${question.packId}:${question.ruleId}:${question.severity}:${question.kind ?? 'advisory'}:${question.outcome ?? ''}:${targets}`
}

/** The `rule@target` pairs inside a list of tuples, to say what is or is not in a review. */
function pairsOf(tuples: readonly string[]): string[] {
  return tuples.flatMap((tuple) => {
    const parts = tuple.split(':')
    const rule = parts[1] ?? ''
    return (parts.at(-1) ?? '').split(',').filter(Boolean).map((target) => `${rule}@${target}`)
  })
}

/** The gate as tuples: one per rule and target, with the severity and outcome kept. */
function gateOf(findings: readonly Finding[]): string[] {
  const tuples = findings
    .filter((finding) => finding.kind === 'invariant')
    .map((finding) => `${finding.ruleId}@${finding.targetId}:${finding.severity}:${finding.kind}:${finding.outcome ?? 'violated'}`)
  return [...new Set(tuples)].sort()
}

/** The app's review, through the store's own `shown`: packs resolved, rules run, dismissed and answered questions hidden. */
async function browserSurface(diagram: Record<string, unknown>): Promise<Surface> {
  await packRegistry.whenLoaded()
  const active = packRegistry.activeFor(packRefsOf(diagram))
  const opened = await parseModel(diagram, active.packs)
  if (!opened.ok) throw new Error(opened.errors.join('; '))
  // The same function the app's store calls to show a drawing, so this is the review the app shows.
  const shown = shownReview(opened.model, packRegistry)
  const gate = runRules(opened.model, shown.packs, { includeDismissed: true })
  return {
    raw: rawFindings(shown.findings, gate),
    packs: shown.packs.map((pack) => `${pack.id}@${pack.version}`),
    visible: mergeFindings(shown.findings).map(tupleOf),
    gate: gateOf(gate),
    rules: opened.model.enabledRules ?? [],
    dismissed: opened.model.dismissed,
    controls: mergeFindings(shown.findings).map((question) => JSON.stringify(question.control)),
  }
}

async function cliSurface(path: string, text: string, diagram: Record<string, unknown>): Promise<Surface> {
  const bytes = new TextEncoder().encode(text)
  const review = await reviewDiagram(diagram, nodeRegistry(), { path, bytes, revision: revisionOf(bytes) })
  return {
    raw: rawFindings(review.findings, review.blocking),
    packs: review.packs.map((pack) => `${pack.id}@${pack.version}`),
    visible: review.questions.map(tupleOf),
    gate: gateOf(review.blocking),
    rules: review.model.enabledRules ?? [],
    dismissed: review.model.dismissed,
    controls: review.questions.map((question) => JSON.stringify(questionData(question).control)),
  }
}

type McpQuestion = { packId: string; ruleId: string; severity: string; kind: string; outcome?: string; control?: Record<string, string>; targets: string[] }
type McpBlocking = { ruleId: string; targetId: string; severity: string; kind: string; outcome: string }

async function mcpSurface(context: McpContext, path: string): Promise<Surface> {
  const request = { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'review_open', arguments: { path } } }
  // Observe the review passed to the real serializer. The wire only carries grouped questions.
  const serializer = vi.spyOn(report, 'reviewData')
  let answer
  let raw
  try {
    answer = await handleMessage(JSON.stringify(request), context)
    expect(serializer).toHaveBeenCalledTimes(1)
    const [review] = serializer.mock.calls[0]!
    raw = rawFindings(review.findings, review.blocking)
  } finally {
    serializer.mockRestore()
  }
  const message = JSON.parse(answer ?? '') as { error?: { message: string }; result?: { content: { text: string }[] } }
  if (message.error) throw new Error(message.error.message)
  const data = JSON.parse(message.result?.content[0]?.text ?? '') as { packs: { id: string; version: string }[]; questions: McpQuestion[]; blocking: McpBlocking[] }
  return {
    raw,
    packs: data.packs.map((pack) => `${pack.id}@${pack.version}`),
    visible: data.questions.map((question) => [question.packId, question.ruleId, question.severity, question.kind, question.outcome ?? '', [...question.targets].sort().join(',')].join(':')),
    gate: data.blocking.map((finding) => `${finding.ruleId}@${finding.targetId}:${finding.severity}:${finding.kind}:${finding.outcome}`).sort(),
    controls: data.questions.map((question) => JSON.stringify(question.control)),
  }
}

function expectAgreement(browser: Surface, cli: Surface, mcp: Surface): void {
  expect(cli.raw).toEqual(browser.raw)
  expect(mcp.raw).toEqual(browser.raw)
  expect(cli.packs).toEqual(browser.packs)
  expect(mcp.packs).toEqual(browser.packs)
  expect(cli.visible).toEqual(browser.visible)
  expect(mcp.visible).toEqual(browser.visible)
  expect(cli.gate).toEqual(browser.gate)
  expect(mcp.gate).toEqual(browser.gate)
  // Where each question comes from is said the same too, or left out the same.
  expect(cli.controls).toEqual(browser.controls)
  expect(mcp.controls).toEqual(browser.controls)
  // The rules switched on and the questions put aside travel with the drawing, unchanged.
  expect(cli.rules).toEqual(browser.rules)
  expect(cli.dismissed).toEqual(browser.dismissed)
}

describe('the same review on every surface', () => {
  let context: McpContext

  beforeAll(async () => {
    context = { roots: await allowedRoots([ROOT]), registry: nodeRegistry() }
  })

  it('keeps the custom service and its timeout violation on all three surfaces', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'sruja-custom-'))
    try {
      const path = join(dir, 'custom.json')
      const text = JSON.stringify(CUSTOM)
      await writeFile(path, text)
      const granted = { roots: await allowedRoots([dir]), registry: nodeRegistry() }
      const browser = await browserSurface(CUSTOM)
      expectAgreement(browser, await cliSurface(path, text, CUSTOM), await mcpSurface(granted, path))
      expect(browser.gate.join('\n')).toContain('core-timeout-budget@e2')
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it.each(DRAWINGS)('$path', async ({ path, text, diagram }) => {
    const browser = await browserSurface(diagram)
    const cli = await cliSurface(path, text, diagram)
    expectAgreement(browser, cli, await mcpSurface(context, path))
    // Pinned per fixture: what the drawing says about its rules and its put-aside questions.
    expect(cli.packs).toEqual(packRefsOf(diagram).map((pack) => `${pack.id}@${pack.version}`))
    expect(cli.rules).toEqual(Array.isArray(diagram.enabledRules) ? diagram.enabledRules : [])
    expect(cli.dismissed).toEqual(Array.isArray(diagram.dismissed) ? diagram.dismissed : [])
  })

  describe('a drawing the browser wrote evidence into', () => {
    let dir: string
    let before: Record<string, unknown>
    let after: Record<string, unknown>
    let beforePath: string
    let afterPath: string

    beforeAll(async () => {
      // The browser's own outline import records each guessed kind as inferred; one is then confirmed,
      // as the inspector's Confirm does. What the three surfaces ask of it must agree, before and after.
      const built = systemFromOutline(['Load balancer', '  Orders API', '    Orders DB', '    Kafka'].join('\n'), [core], ['', '', '', 'queue'])
      if (!built.ok) throw new Error(built.trouble)
      before = JSON.parse(JSON.stringify(built.model)) as Record<string, unknown>
      after = JSON.parse(JSON.stringify(confirmEvidence(built.model, 'svc1', '', 'Ada', '2026-12-18T00:00:00Z'))) as Record<string, unknown>
      dir = await mkdtemp(join(tmpdir(), 'sruja-parity-evidence-'))
      beforePath = join(dir, 'outline-evidence-before.json')
      afterPath = join(dir, 'outline-evidence-after.json')
      await writeFile(beforePath, JSON.stringify(before))
      await writeFile(afterPath, JSON.stringify(after))
    })

    afterAll(async () => {
      await rm(dir, { recursive: true, force: true })
    })

    const agrees = async (fixture: Record<string, unknown>, path: string) => {
      const granted: McpContext = { roots: await allowedRoots([ROOT, dir]), registry: nodeRegistry() }
      const browser = await browserSurface(fixture)
      expectAgreement(browser, await cliSurface(path, JSON.stringify(fixture), fixture), await mcpSurface(granted, path))
      return pairsOf(browser.visible)
    }

    it('agrees before a guess is confirmed, and asks about every guess', async () => {
      const visible = await agrees(before, beforePath)

      expect(visible).toContain('core-unconfirmed-evidence@lb1')
      expect(visible).toContain('core-unconfirmed-evidence@svc1')
      expect(visible).toContain('core-unconfirmed-evidence@db1')
      // A kind the person chose in the sheet is not a guess at all.
      expect(visible).not.toContain('core-unconfirmed-evidence@queue1')
    })

    it('agrees after one is confirmed, and asks about it no more', async () => {
      const visible = await agrees(after, afterPath)

      expect(visible).not.toContain('core-unconfirmed-evidence@svc1')
      expect(visible).toContain('core-unconfirmed-evidence@lb1')
      expect(visible).toContain('core-unconfirmed-evidence@db1')
    })
  })

  describe('with dismissals and an answered question', () => {
    let dir: string
    let path: string
    let fixture: Record<string, unknown>
    let answered: string

    beforeAll(async () => {
      const trap = JSON.parse(readFileSync(join(ROOT, 'src/testing/trap.json'), 'utf8')) as Record<string, unknown>
      const opened = await parseModel(trap, packRegistry.activeFor(packRefsOf(trap)).packs)
      if (!opened.ok) throw new Error(opened.errors.join('; '))
      const card = mergeFindings(runRules(opened.model, packsOfModel(opened.model))).find((question) => question.ruleId === 'core-shared-database')
      if (card === undefined) throw new Error('the trap no longer asks about the shared database')
      answered = questionKey(card)
      // e7's timeout and retry count are guesses, so the gate carries an unverified outcome that the visible review hides.
      const edges = (trap.edges as { id: string }[]).map((edge) => (edge.id === 'e7' ? { ...edge, evidence: { timeoutMs: { origin: 'inferred' }, retries: { origin: 'generated' } } } : edge))
      fixture = {
        ...trap,
        edges,
        // One invariant and one advisory put aside, the guessed invariant too, and one question answered in words.
        dismissed: ['core-timeout-budget:e4', 'core-load-balancer-one-instance:lb', 'core-unconfirmed-evidence:e7'],
        // A rule that is off unless switched on, so the pin on enabled rules has something to hold.
        enabledRules: ['core-no-owner'],
        comments: [{ id: 'c1', target: answered, author: 'Ada', at: '2026-12-18T00:00:00Z', text: 'One database on purpose.' }],
      }
      dir = await mkdtemp(join(tmpdir(), 'sruja-parity-'))
      path = join(dir, 'trap-dismissed.json')
      await writeFile(path, JSON.stringify(fixture))
    })

    afterAll(async () => {
      await rm(dir, { recursive: true, force: true })
    })

    it('agrees, and really hides them from the review while the gate keeps the invariants', async () => {
      const granted: McpContext = { roots: await allowedRoots([ROOT, dir]), registry: nodeRegistry() }
      const browser = await browserSurface(fixture)
      expectAgreement(browser, await cliSurface(path, JSON.stringify(fixture), fixture), await mcpSurface(granted, path))

      const visible = pairsOf(browser.visible)
      // Each is hidden for its own reason: a dismissed invariant, a dismissed advisory, an answered question, a dismissed guess.
      expect(visible).not.toContain('core-timeout-budget@e4')
      expect(visible).not.toContain('core-load-balancer-one-instance@lb')
      expect(visible.some((pair) => pair.startsWith('core-shared-database@'))).toBe(false)
      expect(visible).not.toContain('core-unconfirmed-evidence@e7')
      // A switched-on rule really runs: this one is off by default and the fixture turns it on.
      expect(visible.some((pair) => pair.startsWith('core-no-owner@'))).toBe(true)
      // And the gate still has them all, the unverified outcome included.
      expect(browser.gate.join('\n')).toContain('core-timeout-budget@e4')
      expect(browser.gate.join('\n')).toContain('core-unconfirmed-evidence@e7:warn:invariant:unverified')
      const guesses = browser.raw.gate.filter((finding) => finding.key === 'core-unconfirmed-evidence:e7')
      expect(guesses.map((finding) => finding.propertyKey)).toEqual(['timeoutMs', 'retries'])
      expect(answered).not.toBe('')
    })
  })
})

it('reproduces the checkout retry walkthrough across the editor, CLI gate and MCP', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'sruja-checkout-'))
  try {
    const context = { roots: await allowedRoots([dir]), registry: nodeRegistry() }
    const stacked = JSON.parse(await readFile(join(ROOT, 'docs/examples/checkout-retries.json'), 'utf8'))
    const fixed = structuredClone(stacked)
    fixed.edges.find((edge: { id: string }) => edge.id === 'e2').props.retries = 0
    const bad = join(dir, 'stacked.json')
    const good = join(dir, 'single.json')
    for (const [path, diagram] of [[bad, stacked], [good, fixed]] as const) {
      const text = JSON.stringify(diagram)
      await writeFile(path, text)
      const browser = await browserSurface(diagram)
      expectAgreement(browser, await cliSurface(path, text, diagram), await mcpSurface(context, path))
      expect(browser.gate).toEqual(path === bad ? [expect.stringContaining('core-retry-amplification@e2:')] : [])
    }
    for (const [beforePath, afterPath, status] of [[good, bad, 1], [bad, good, 0]] as const) {
      const out: string[] = []
      const code = await runCli(['diff', '--gate', '--json', beforePath, afterPath], { out: line => out.push(line), err: message => { throw new Error(message) } })
      expect(code).toBe(status)
      const { added, settled } = JSON.parse(out.join(''))
      expect(status ? added : settled).toEqual(['What happens when retries stack on retries?'])
      const response = await callTool('review_diff', { beforePath, afterPath }, context)
      expect(response.structuredContent).toMatchObject({ added, settled })
    }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

it('calls a lost checkout retry count unverified in the CLI gate and MCP, and settles only an explicit 0', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'sruja-lost-retries-'))
  try {
    const context = { roots: await allowedRoots([dir]), registry: nodeRegistry() }
    const recorded = JSON.parse(await readFile(join(ROOT, 'docs/examples/checkout-retries.json'), 'utf8'))
    const withInner = async (name: string, retries: number | undefined) => {
      const diagram = structuredClone(recorded)
      if (retries === undefined) delete diagram.edges[1].props.retries
      else diagram.edges[1].props.retries = retries
      const path = join(dir, `${name}.json`)
      await writeFile(path, JSON.stringify(diagram))
      return path
    }
    const imported = join(dir, 'imported.json')
    const renumbered = structuredClone(recorded)
    renumbered.edges[1].id = 'new2'
    delete renumbered.edges[1].props.retries
    await writeFile(imported, JSON.stringify(renumbered))
    const [two, zero, omitted] = [await withInner('two', 2), await withInner('zero', 0), await withInner('omitted', undefined)]
    const question = ['What happens when retries stack on retries?']
    const named = 'core-retry-amplification@e2'
    const nothing = { settled: [], unverified: [], added: [] }
    const cases = [
      { files: [two, omitted], code: 1, said: { ...nothing, unverified: question }, gate: { addedInvariants: [], unverifiedInvariants: [`${named}:unverified`] } },
      { files: [two, imported], code: 1, said: { ...nothing, unverified: question }, gate: { addedInvariants: [], unverifiedInvariants: [`${named}:unverified`] } },
      { files: [two, zero], code: 0, said: { ...nothing, settled: question }, gate: { addedInvariants: [], unverifiedInvariants: [] } },
      { files: [two, two], code: 0, said: { ...nothing, kept: question }, gate: { addedInvariants: [], unverifiedInvariants: [] } },
      { files: [omitted, omitted], code: 0, said: nothing, gate: { addedInvariants: [], unverifiedInvariants: [] } },
      { files: [omitted, two], code: 1, said: { ...nothing, added: question }, gate: { addedInvariants: [`${named}:violated`], unverifiedInvariants: [] } },
      { files: [zero, two], code: 1, said: { ...nothing, added: question }, gate: { addedInvariants: [`${named}:violated`], unverifiedInvariants: [] } },
    ] as const
    for (const { files: [beforePath, afterPath], code, said, gate } of cases) {
      const run = async (...flags: string[]) => {
        const out: string[] = []
        const exit = await runCli(['diff', ...flags, beforePath, afterPath], { out: line => out.push(line), err: message => { throw new Error(message) } })
        return { exit, text: out.join('\n') }
      }
      const json = await run('--gate', '--json')
      expect(json.exit).toBe(code)
      expect(JSON.parse(json.text)).toMatchObject({ ...said, ...gate })
      const text = await run('--gate')
      expect(text.exit).toBe(code)
      expect(text.text.includes(`unverified invariant: ${named}:unverified`)).toBe(gate.unverifiedInvariants.length > 0)
      expect((await run()).exit).toBe(0)
      expect((await callTool('review_diff', { beforePath, afterPath }, context)).structuredContent).toMatchObject(said)
    }

    // A file that never recorded the count opens and passes as before.
    expect(await runCli(['check', omitted], { out: () => {}, err: () => {} })).toBe(0)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

describe('the control of a policy check on every surface', () => {
  let dir: string
  let roots: readonly GrantedRoot[]

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'sruja-parity-control-'))
    roots = await allowedRoots([dir])
  })

  afterAll(() => rm(dir, { recursive: true, force: true }))

  /** Writes a drawing to a file of its own, as a person would have it on disk. */
  async function written(name: string, diagram: Record<string, unknown>): Promise<string> {
    const path = join(dir, `${name}.json`)
    await writeFile(path, JSON.stringify(diagram))
    return path
  }

  /** The command line's text and JSON and the MCP server's answer, each with the folder the file sits in left out of it. */
  async function saidOf(diagram: Record<string, unknown>, path: string) {
    // The folder is replaced longest first: on macOS the real path holds the path as typed inside it.
    const withoutDir = (said: string) => roots.flatMap(({ given, real }) => [given, real]).toSorted((a, b) => b.length - a.length).reduce((text, folder) => text.split(folder).join('<dir>'), said)
    const bytes = new TextEncoder().encode(JSON.stringify(diagram))
    const review = await reviewDiagram(diagram, nodeRegistry(), { path, bytes, revision: revisionOf(bytes) })
    const answer = await callTool('review_open', { path }, { roots, registry: nodeRegistry() })
    expect(answer.isError).toBeUndefined()
    const structured = JSON.parse(withoutDir(JSON.stringify(answer.structuredContent))) as Record<string, unknown>
    return { review, text: reviewText(review).map(withoutDir), json: withoutDir(JSON.stringify(reviewData(review))), mcp: withoutDir(answer.content[0]!.text), structured }
  }

  // Two internal policies over one custom block, each saying where its control comes from and who owns it.
  const access = { source: 'Internal access standard, section 4', owner: 'Security team', evidence: 'The access list, and the date it was last read' }
  const recovery = { source: 'Recovery runbook 2026', owner: 'Platform team', reviewBy: '2027-02-28' }

  it('has each policy say its own source and owner, the same in the app, on the command line and over MCP', async () => {
    const diagram = ledgerDrawing([accessReview(access), recoveryReadiness(recovery)])
    const path = await written('controlled', diagram)
    const browser = await browserSurface(diagram)
    const cli = await cliSurface(path, JSON.stringify(diagram), diagram)
    const mcp = await mcpSurface({ roots, registry: nodeRegistry() }, path)
    expectAgreement(browser, cli, mcp)

    expect(browser.controls).toEqual([JSON.stringify(recovery), JSON.stringify(access)])
    expect(cli.controls).toEqual([JSON.stringify(recovery), JSON.stringify(access)])
    expect(mcp.controls).toEqual([JSON.stringify(recovery), JSON.stringify(access)])

    const said = await saidOf(diagram, path)
    expect(said.text).toEqual([
      '<dir>/controlled.json · 2 questions',
      '  HIGH  policy/recovery-readiness/recovery-readiness/ledger-restore · Orders ledger · advisory',
      '    What is restored from, and when was that last tried?',
      '    Why: A backup nobody has restored from is a hope.',
      '    From: Recovery readiness 2.1.0',
      '    Source: Recovery runbook 2026',
      '    Owner: Platform team',
      '    Review by: 2027-02-28',
      '  WARN  policy/access-review/access-review/ledger-readers · Orders ledger · advisory',
      '    Who can read this ledger?',
      '    Why: Access that nobody named is access nobody checks.',
      '    From: Access review 1.0.0',
      '    Source: Internal access standard, section 4',
      '    Owner: Security team',
      '    Evidence: The access list, and the date it was last read',
    ])
    const questions = (JSON.parse(said.json) as { questions: { control?: unknown }[] }).questions.map((question) => question.control)
    expect(questions).toEqual([recovery, access])
    // The server's answer holds to its own contract, and says the same as data and as text.
    const validOutput = new Ajv2020().compile(TOOLS.find((tool) => tool.name === 'review_open')!.outputSchema)
    expect(validOutput(said.structured), JSON.stringify(validOutput.errors)).toBe(true)
    expect(said.structured).toEqual(JSON.parse(said.mcp))
    expect(JSON.parse(said.mcp).questions.map((question: { control?: unknown }) => question.control)).toEqual([recovery, access])
    expect(said.mcp).toContain('"control": {')
  })

  // Pinned from the command line as it stood before a check could carry a control: a policy without one reads exactly as it did.
  it('is left out whole where a policy has none, and the text, the JSON and the MCP answer stay as they were, byte for byte', async () => {
    const diagram = ledgerDrawing([accessReview(), recoveryReadiness()])
    const path = await written('plain', diagram)
    const said = await saidOf(diagram, path)
    const revision = said.review.file.revision

    expect(said.text).toEqual([
      '<dir>/plain.json · 2 questions',
      '  HIGH  policy/recovery-readiness/recovery-readiness/ledger-restore · Orders ledger · advisory',
      '    What is restored from, and when was that last tried?',
      '    Why: A backup nobody has restored from is a hope.',
      '    From: Recovery readiness 2.1.0',
      '  WARN  policy/access-review/access-review/ledger-readers · Orders ledger · advisory',
      '    Who can read this ledger?',
      '    Why: Access that nobody named is access nobody checks.',
      '    From: Access review 1.0.0',
    ])
    expect(said.json).toBe(
      `{"file":"<dir>/plain.json","revision":"${revision}","packs":[{"id":"core","version":"1.0.0"},{"id":"custom","version":"1.0.0"},{"id":"policy/access-review","version":"1.0.0","name":"Access review 1.0.0"},{"id":"policy/recovery-readiness","version":"2.1.0","name":"Recovery readiness 2.1.0"}],"questions":[{"ruleId":"recovery-readiness/ledger-restore","packId":"policy/recovery-readiness","severity":"high","kind":"advisory","question":"What is restored from, and when was that last tried?","why":"A backup nobody has restored from is a hope.","targets":["ledger"]},{"ruleId":"access-review/ledger-readers","packId":"policy/access-review","severity":"warn","kind":"advisory","question":"Who can read this ledger?","why":"Access that nobody named is access nobody checks.","targets":["ledger"]}],"blocking":[]}`,
    )
    expect(said.mcp).toBe(`{
  "trust": "${TRUST}",
  "file": "<dir>/plain.json",
  "revision": "${revision}",
  "packs": [
    {
      "id": "core",
      "version": "1.0.0"
    },
    {
      "id": "custom",
      "version": "1.0.0"
    },
    {
      "id": "policy/access-review",
      "version": "1.0.0",
      "name": "Access review 1.0.0"
    },
    {
      "id": "policy/recovery-readiness",
      "version": "2.1.0",
      "name": "Recovery readiness 2.1.0"
    }
  ],
  "questions": [
    {
      "ruleId": "recovery-readiness/ledger-restore",
      "packId": "policy/recovery-readiness",
      "severity": "high",
      "kind": "advisory",
      "question": "What is restored from, and when was that last tried?",
      "why": "A backup nobody has restored from is a hope.",
      "targets": [
        "ledger"
      ]
    },
    {
      "ruleId": "access-review/ledger-readers",
      "packId": "policy/access-review",
      "severity": "warn",
      "kind": "advisory",
      "question": "Who can read this ledger?",
      "why": "Access that nobody named is access nobody checks.",
      "targets": [
        "ledger"
      ]
    }
  ],
  "blocking": []
}`)
    expect(JSON.stringify(said.structured)).not.toContain('"control"')
  })

  it('keeps a saved policy whose control is written wrong, and says only what can be read of it', async () => {
    const diagram = ledgerDrawing([accessReview({ ...access, owner: 42, reviewBy: '2027-02-30', internalId: 'c-1' })])
    const path = await written('wrong', diagram)
    const read = { source: access.source, evidence: access.evidence }

    expect((await cliSurface(path, JSON.stringify(diagram), diagram)).controls).toEqual([JSON.stringify(read)])
    const said = await saidOf(diagram, path)
    expect(said.text.filter((line) => /^    (Source|Source version|Scope|Owner|Evidence|Review by):/.test(line))).toEqual([`    Source: ${access.source}`, `    Evidence: ${access.evidence}`])
    expect(JSON.parse(said.mcp).questions[0].control).toEqual(read)
  })
})

describe('the records of policy checks on every surface', () => {
  it('have two policies on one custom block stand the same in the browser functions, on the command line and over MCP', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'sruja-parity-records-'))
    try {
      const drawing = twoLedgers()
      const diagram = { ...drawing, policyRecords: await asWrittenAbout(drawing, EVERY_KIND) }
      const path = join(dir, 'records.json')
      await writeFile(path, JSON.stringify(diagram))

      const opened = await parseModel(diagram, packRegistry.activeFor(packRefsOf(diagram)).packs)
      if (!opened.ok) throw new Error(opened.errors.join('; '))
      const { model } = opened
      const subjects = [RESTORE, READERS].flatMap((one) => ['ledger', 'archive'].map((target) => ({ ...one, target })))
      const browser = policyRecordStandings({ model, ...readPolicyRecords(model.policyRecords), policies: model.policies ?? [], today: TODAY, subjects })

      const lines: string[] = []
      await runCli(['questions', '--json', path], { out: (line) => lines.push(line), err: () => {} }, () => TODAY)
      const cli = (JSON.parse(lines.join('\n')) as { policyRecords: unknown }[])[0]!.policyRecords
      const mcp = await callTool('review_open', { path }, { roots: await allowedRoots([dir]), registry: nodeRegistry(), today: () => TODAY })
      expect(mcp.structuredContent.policyRecords).toEqual(cli)

      const standingOf = ({ policy, check, target, standing, evidenceStanding }: Record<string, unknown>) => ({ policy, check, target, standing, evidenceStanding })
      const said = cli as { standings: Record<string, unknown>[]; detached: { gone: string[] }[] }
      expect(said.standings.map(standingOf)).toEqual(browser.standings.map(standingOf))
      expect(said.detached.map((one) => one.gone)).toEqual(browser.detached.map((one) => one.gone))
      expect(browser.standings.map((one) => one.standing)).toEqual(['exception expired', 'no evidence', 'decided', 'restricted'])
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})

describe('resource inventory comparison parity', () => {
  let dir: string
  let context: McpContext
  const secret = 'secret-observation-value'
  const unlisted = 'unlisted-observation-value'
  const diagram = {
    version: 1, nodes: [{ id: 'orders', type: 'database', name: 'Renamed block', props: { replicas: 2 } }], edges: [],
    resourceMatches: [{
      source: 'registry', environment: 'prod', resourceId: '__proto__', block: 'orders',
      name: 'Previous resource name', observedAt: '2026-12-24T08:00:00Z', revision: 'export-41',
    }],
  }
  const inventory = {
    schemaVersion: 'sruja.resource-inventory/1', source: 'registry', environment: 'prod', observedAt: '2026-12-24T08:00:00Z', revision: 'export-42',
    resources: [{ id: '__proto__', type: 'ledger', name: 'New resource name', attributes: { copies: 3, token: secret, other: unlisted }, sensitive: ['token'] }],
  }
  const mapping = { schemaVersion: 'sruja.resource-mapping/1', id: 'registry', name: 'Registry', version: '1', resources: [
    { resource: 'ledger', block: 'database', fields: [{ from: 'copies', to: 'replicas' }, { from: 'token', to: 'backups' }] },
  ] }
  const files = { mappingPath: 'mapping.json', inventoryPath: 'inventory.json', diagramPath: 'diagram.json' }

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'sruja-parity-resource-'))
    for (const [name, data] of [['mapping', mapping], ['inventory', inventory], ['diagram', diagram]] as const) {
      await writeFile(join(dir, name + '.json'), JSON.stringify(data))
    }
    context = { roots: await allowedRoots([dir]), registry: nodeRegistry() }
  })

  afterAll(() => rm(dir, { recursive: true, force: true }))

  async function compare(args: Record<string, unknown>) {
    const request = { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'resource_compare', arguments: args } }
    const reply = await handleMessage(JSON.stringify(request), context)
    return (JSON.parse(reply ?? '') as { result: ToolResult }).result
  }

  it('returns the same comparison as CLI JSON, without sensitive or unlisted attribute values', async () => {
    const paths = Object.fromEntries(Object.entries(files).map(([key, path]) => [key, join(dir, path)]))
    const stdout: string[] = []
    const stderr: string[] = []
    const code = await runCli(['resources', '--json', '--max-age-days', '14', ...Object.values(paths)],
      { out: (line) => stdout.push(line), err: (line) => stderr.push(line) })
    expect(code, stderr.join('\n')).toBe(0)
    const result = await compare({ ...paths, maxAgeDays: 14 })
    expect(result.isError).toBeUndefined()
    const { trust, ...data } = result.structuredContent
    expect(trust).toBe(TRUST)
    expect(JSON.parse(result.content[0]!.text)).toEqual(result.structuredContent)
    expect(data).toEqual(JSON.parse(stdout.join('\n')))
    expect(data).toMatchObject({
      revision: revisionOf(new TextEncoder().encode(JSON.stringify(diagram))),
      matched: [{ resource: { id: '__proto__' }, properties: [{ property: 'replicas', inventory: 3, diagram: 2 }] }],
      mappingProblems: [{ kind: 'sensitiveAttribute', attribute: 'token' }],
    })
    expect(JSON.stringify([result, stdout, stderr])).not.toMatch(new RegExp(`${secret}|${unlisted}`))
    expect(await readFile(join(dir, files.diagramPath), 'utf8')).toBe(JSON.stringify(diagram))
  })

  it.each(Object.keys(files))('refuses an ungranted file for %s and enforces the same byte cap', async (key) => {
    const answer = await compare({ ...files, [key]: '../outside.json' })
    expect(answer).toMatchObject({ isError: true, structuredContent: { code: 'input_error', error: expect.stringContaining('outside the directories') } })
    await writeFile(join(dir, 'oversized.json'), 'x'.repeat(MAX_FILE_BYTES + 1))
    const large = await compare({ ...files, [key]: 'oversized.json' })
    expect(large).toMatchObject({ isError: true, structuredContent: { code: 'input_error', error: expect.stringContaining('byte limit') } })
  })
})
