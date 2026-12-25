import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { svgOf } from '../../src/io/exports.ts'
import type { ExportColours } from '../../src/io/exports.ts'
import { decision, evidence } from '../../src/testing/policyRecords.ts'
import { allowedRoots } from './mcp/paths.ts'
import { callTool } from './mcp/tools.ts'
import { nodeRegistry } from './packs.ts'
import { reviewDiagram } from './review.ts'
import { runCli } from './run.ts'
import { CUSTOM } from './testing/custom.ts'
import { accessReview, ledgerDrawing, recoveryReadiness } from './testing/policies.ts'

/* The records of policy checks change no question, no exit code, no invariant and no picture. `check` says exactly the same with them, and the others only add how the checks stand. */

const colours: ExportColours = {
  canvas: '#f5f6f8', panel: '#ffffff', ink: '#15181e', inkSoft: '#667085', linkWords: '#3b4252', line: '#d2d7e0', link: '#9aa3b2', accent: '#4f6bed', accentSoft: '#edf1fe', font: 'sans-serif',
  groups: { region: '#0d8096', zone: '#2f9e6e', cluster: '#117a8b', project: '#4f6bed', network: '#7a5af8', team: '#d98e04', generic: '#64748b' },
}
const subject = (check: string, target: string, policy: string) => ({ policy, check, target })
const LEDGER_RECORDS = [
  evidence(subject('ledger-readers', 'ledger', 'access-review')),
  decision(subject('ledger-readers', 'ledger', 'access-review')),
  decision({ ...subject('ledger-restore', 'ledger', 'recovery-readiness'), id: 'd2', decision: 'exception', until: '2999-12-31' }),
]

describe('a diagram with policy records', () => {
  let dir: string
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'sruja-records-'))
  })
  afterAll(() => rm(dir, { recursive: true, force: true }))

  /** What is said about a drawing without its records, and without the revision, which is of the bytes of the file. */
  async function saidOf(diagram: Record<string, unknown>) {
    const path = join(dir, 'diagram.json')
    await writeFile(path, JSON.stringify(diagram))
    const bytes = new TextEncoder().encode(JSON.stringify(diagram))
    const review = await reviewDiagram(diagram, nodeRegistry(), { path, bytes, revision: '' })
    const lines: string[] = []
    const codes: number[] = []
    const run = async (...args: string[]) => codes.push(await runCli([...args, path], { out: (line) => lines.push(line), err: (line) => lines.push(line) }))
    await run('check')
    await run('check', '--json')
    const asked: string[] = []
    codes.push(await runCli(['questions', '--json', path], { out: (line) => asked.push(line), err: (line) => asked.push(line) }))
    codes.push(await runCli(['questions', path], { out: () => {}, err: (line) => lines.push(line) }))
    const context = { roots: await allowedRoots([dir]), registry: nodeRegistry() }
    const opened = await callTool('review_open', { path }, context)
    const alone = await callTool('review_questions', { path }, context)
    for (const said of [...JSON.parse(asked.join('\n')) as Record<string, unknown>[], opened.structuredContent]) {
      const { policyRecords: _records, ...rest } = said
      lines.push(JSON.stringify(rest))
    }
    const svg = svgOf(review.model, review.packs, { look: 'light', scale: 1, legend: true }, colours)
    return { codes, svg, said: [...lines, JSON.stringify(alone)].join('\n').replace(/sha256:[0-9a-f]+/g, 'REVISION') }
  }

  it.each<[string, Record<string, unknown>, unknown[], number]>([
    ['two policies on one custom block', ledgerDrawing([accessReview(), recoveryReadiness()]), LEDGER_RECORDS, 0],
    ['an invariant, and a decision to accept it', CUSTOM, [decision(subject('core-timeout-budget', 'e2', 'core')), decision({ ...subject('core-timeout-budget', 'worker', 'core'), id: 'd2' })], 1],
  ])('says exactly what it says without them: %s', async (_what, diagram, policyRecords, code) => {
    const without = await saidOf(diagram)
    expect(without.codes[0]).toBe(code)
    expect(without.said).toContain('REVISION')
    expect(await saidOf({ ...diagram, policyRecords })).toEqual(without)
  })

  it.each<[string, Record<string, unknown>, number]>([
    ['advisory questions only', ledgerDrawing([accessReview()]), 0],
    ['an invariant', CUSTOM, 1],
  ])('is not refused for a record that does not read, and says the same: %s', async (_what, diagram, code) => {
    const without = await saidOf(diagram)
    expect(without.codes[0]).toBe(code)
    for (const policyRecords of [[decision({ decision: 'exception' })], 'records']) expect(await saidOf({ ...diagram, policyRecords })).toEqual(without)
  })

  it('is still refused for what else does not hold together', async () => {
    const edges = [{ id: 'e1', from: 'ledger', to: 'gone' }]
    await expect(saidOf({ ...ledgerDrawing([accessReview()]), edges, policyRecords: ['words'] })).rejects.toThrow(/edges\[0\]/)
  })
})
