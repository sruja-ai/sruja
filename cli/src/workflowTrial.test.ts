import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { parseDrawing } from '../../src/io/parseDrawing.ts'
import { packRegistry } from '../../src/packs/appRegistry.ts'
import { mergeFindings } from '../../src/rules/engine.ts'
import { shownReview } from '../../src/rules/shown.ts'
import { allowedRoots } from './mcp/paths.ts'
import { callTool } from './mcp/tools.ts'
import { nodeRegistry } from './packs.ts'
import { questionData } from './reviewData.ts'
import { runCli } from './run.ts'
import { expand, workflow, type Fact } from './testing/workflowTrial.ts'

const fact = (step: string, patch: Partial<Fact> = {}): Fact => ({ step, outcome: step === 'owner' ? 'approved' : 'verified', revision: 'r2', by: 'Fixture reviewer', expires: '2027-01-01', ...patch })
const api = [fact('contract', { expires: '2026-12-01' })]
const database = [fact('rollback'), fact('owner', { revision: 'r1' })]

it.each(['api', 'migration'] as const)('agrees on the next step for %s with and without an agent proposal', async kind => {
  const dir = await mkdtemp(join(tmpdir(), 'workflow-trial-'))
  try {
    const path = join(dir, 'change.json')
    const context = { roots: await allowedRoots([dir]), registry: nodeRegistry(), today: () => '2026-12-25' }
    const trial = expand(workflow, kind, 'r2', kind === 'api' ? api : database)
    const expected = kind === 'api' ? 'contract' : 'rehearse'
    expect(trial.next?.id).toBe(expected)
    const bytes = await readFile(new URL('../../docs/examples/workflow-' + kind + '.json', import.meta.url), 'utf8')
    expect(JSON.parse(bytes)).toEqual(trial.diagram)
    await writeFile(path, bytes)
    const opened = await parseDrawing(bytes, packRegistry)
    if (!opened.ok) throw Error(opened.errors.join())
    expect(opened.warnings).toEqual([])
    const questions = mergeFindings(shownReview(opened.model, packRegistry).findings).map(questionData)
    expect(questions.map(q => q.ruleId)).toEqual(['change-review/' + expected])
    expect(questions[0]?.suggestion).toContain(trial.next!.owner)
    const output: string[] = []
    expect(await runCli(['questions', '--json', path], { out: line => output.push(line), err: () => {} })).toBe(0)
    expect(JSON.parse(output.join('\n'))[0].questions).toEqual(questions)
    const read = (await callTool('review_open', { path }, context)).structuredContent
    expect(read.questions).toEqual(questions)
    const preview = (await callTool('review_preview', { path, baseRevision: read.revision, evidence: [
      { agent: 'fixture-agent', policy: 'change-review', check: expected, target: kind, says: 'supports', words: 'Example claim, pending independent review.' },
    ] }, context)).structuredContent
    expect(preview.questions).toEqual(questions)
    expect(preview.proposedEvidence).toMatchObject({ records: [{ by: { agent: 'fixture-agent', revision: read.revision } }] })
    expect(await readFile(path, 'utf8')).toBe(bytes)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

it('keeps stale, missing, superseded and proposed records separate from current evidence', () => {
  const run = (facts: Fact[]) => expand(workflow, 'migration', 'r2', facts)
  expect(run(database).steps.map(item => item.status)).toEqual(['current', 'missing', 'superseded'])
  expect(run([...database, fact('rehearse')]).next?.id).toBe('owner')
  expect(run([fact('rollback'), fact('rehearse'), fact('owner', { agent: true })]).next?.id).toBe('owner')
  const done = [fact('rollback'), fact('rehearse')]
  expect(run([...done, fact('owner', { outcome: 'rejected' })]).next?.id).toBe('owner')
  expect(run([...done, fact('owner', { outcome: 'verified' })]).next?.id).toBe('owner')
  expect(run([...done, fact('owner', { by: '' })]).next?.id).toBe('owner')
  expect(run([...done, fact('owner')]).next).toBeUndefined()
  expect(expand(workflow, 'api', 'r2', api).steps[0]?.status).toBe('expired')
})

it('refuses duplicates, cycles, unknown dependencies and oversized plans before expansion', () => {
  const steps = workflow.steps
  for (const bad of [[...steps, steps[0]!], steps.map(s => ({ ...s, needs: s.id })), steps.map(s => ({ ...s, needs: 'unknown' })), Array.from({ length: 33 }, (_, i) => ({ ...steps[0]!, id: 'step' + i }))]) {
    expect(() => expand({ ...workflow, steps: bad }, 'api', 'r2', [])).toThrow()
  }
})

it('upgrades and rolls back explicitly without changing evidence', () => {
  const upgraded = { ...workflow, version: '1.1.0', steps: [...workflow.steps, { ...workflow.steps[0]!, id: 'compatibility', needs: 'contract', question: 'Can previous clients read the new response', why: 'Clients upgrade independently.', action: 'Run the previous client against this revision.' }] }
  const facts = [fact('contract')]
  expect([workflow, upgraded, workflow].map(plan => expand(plan, 'api', 'r2', facts).next?.id)).toEqual([undefined, 'compatibility', undefined])
  expect(facts).toEqual([fact('contract')])
})

it('keeps earlier revisions and proposals without overriding independent evidence', () => {
  const facts = [...database, fact('rehearse'), fact('owner'), fact('owner', { agent: true })]
  const trial = expand(workflow, 'migration', 'r2', facts)
  expect(trial.next).toBeUndefined()
  expect(trial.steps.at(-1)?.records).toHaveLength(3)
  expect(expand(workflow, 'migration', 'r2', [...facts, fact('owner', { outcome: 'rejected' })]).next?.status).toBe('ambiguous')
})

it('keeps approval mandatory after renaming a step', () => {
  const steps = workflow.steps.map(step => step.id === 'owner' ? { ...step, id: 'signoff' } : step)
  const facts = [fact('rollback'), fact('rehearse'), fact('signoff')]
  expect(expand({ ...workflow, steps }, 'migration', 'r2', facts).next?.id).toBe('signoff')
})
