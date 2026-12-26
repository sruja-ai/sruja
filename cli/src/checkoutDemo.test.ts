import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'
import { runCli } from './run.ts'

const example = (name: string) => fileURLToPath(new URL(`../../docs/examples/${name}.json`, import.meta.url))
const incident = example('checkout-incident')
const fixed = example('checkout-fixed')

type DiffReport = {
  settled: string[]
  addedInvariants: string[]
  unverifiedInvariants: string[]
}

type ReviewReport = {
  questions: { ruleId: string; kind: string; targets: string[] }[]
  blocking: { ruleId: string; targetId: string; severity: string; kind: string; outcome: string }[]
}

async function run(...args: string[]) {
  const out: string[] = []
  const err: string[] = []
  const code = await runCli(args, { out: line => out.push(line), err: line => err.push(line) })
  expect(err).toEqual([])
  return { code, text: out.join('\n') }
}

function parse<T>(text: string): T {
  return JSON.parse(text) as T
}

it('blocks reintroducing stacked retries and allows the repair', async () => {
  const regression = await run('diff', '--json', '--gate', fixed, incident)
  expect(regression.code).toBe(1)
  const regressionReport = parse<DiffReport>(regression.text)
  expect(regressionReport.addedInvariants).toEqual(['core-retry-amplification@e2:violated'])
  expect(regressionReport.unverifiedInvariants).toEqual([])

  const repair = await run('diff', '--json', '--gate', incident, fixed)
  expect(repair.code).toBe(0)
  const repairReport = parse<DiffReport>(repair.text)
  expect(repairReport.addedInvariants).toEqual([])
  expect(repairReport.unverifiedInvariants).toEqual([])
  expect(repairReport.settled).toHaveLength(2)
})

it('uses the downloadable finance policy as an advisory and asks only about the unowned ledger', async () => {
  const policy: unknown = JSON.parse(readFileSync(example('finance-policy'), 'utf8'))
  for (const path of [incident, fixed]) {
    expect(JSON.parse(readFileSync(path, 'utf8')).policies).toEqual([policy])
  }

  const before = await run('check', '--json', incident)
  expect(before.code).toBe(1)
  const beforeReview = parse<ReviewReport[]>(before.text)[0]
  if (!beforeReview) throw new Error('incident review missing')
  expect(beforeReview.questions.filter(question => question.ruleId === 'finance/store-owner')).toMatchObject([
    { kind: 'advisory', targets: ['ledger'] },
  ])
  expect(beforeReview.blocking).toEqual([
    { ruleId: 'core-retry-amplification', targetId: 'e2', severity: 'warn', kind: 'invariant', outcome: 'violated' },
  ])

  const after = await run('check', '--json', fixed)
  expect(after.code).toBe(0)
  const afterReview = parse<ReviewReport[]>(after.text)[0]
  if (!afterReview) throw new Error('fixed review missing')
  expect(afterReview.questions.some(question => question.ruleId === 'finance/store-owner')).toBe(false)
  expect(afterReview.blocking).toEqual([])
})
