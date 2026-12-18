import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { REPORT_PATH, evaluateCorpus, invariantReport } from './invariantReport.ts'

const spoken = (finding: { invariant: string; target: string; outcome: string }) => `${finding.invariant}@${finding.target} (${finding.outcome})`

describe('the labelled invariant corpus', () => {
  it('finds exactly what each case is labelled with', async () => {
    const { corpus, actual } = await evaluateCorpus()
    for (const one of corpus.cases) {
      expect((actual.get(one.id) ?? []).map(spoken).sort(), one.id).toEqual(one.expect.map(spoken).sort())
    }
  })

  it('has the report under docs/evaluation as it is generated', async () => {
    const committed = await readFile(fileURLToPath(REPORT_PATH), 'utf8').catch(() => '')
    expect(committed).toBe(await invariantReport())
  })
})
