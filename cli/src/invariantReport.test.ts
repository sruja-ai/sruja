import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { REPORT_PATH, evaluateCorpus, invariantReport, rate, said, tallyOf } from './invariantReport.ts'

describe('the labelled invariant corpus', () => {
  it('finds exactly what each case is labelled with', async () => {
    const { corpus, actual } = await evaluateCorpus()
    for (const one of corpus.cases) {
      expect((actual.get(one.id) ?? []).map(said).sort(), one.id).toEqual(one.expect.map(said).sort())
    }
  })

  it('has the report under docs/evaluation as it is generated', async () => {
    // Byte for byte, but for the line endings a checkout may have changed.
    const committed = (await readFile(fileURLToPath(REPORT_PATH), 'utf8').catch(() => '')).replace(/\r\n/g, '\n')
    expect(committed).toBe(await invariantReport())
  })

  it('scores a wrong outcome as a false positive and a false negative', () => {
    const cases = [
      {
        expect: [{ invariant: 'asks', target: 't', outcome: 'violated' as const }],
        actual: [{ invariant: 'asks', target: 't', outcome: 'unverified' as const }],
      },
    ]

    expect(tallyOf(cases, (finding) => finding.invariant === 'asks')).toEqual({ tp: 0, fp: 1, fn: 1 })
    // Matching on the target alone, something was found there.
    expect(tallyOf(cases, (finding) => finding.invariant === 'asks', (finding) => `${finding.invariant}:${finding.target}`)).toEqual({ tp: 1, fp: 0, fn: 0 })
  })

  it('tells a false positive from a false negative', () => {
    const onlyFound = [{ expect: [], actual: [{ invariant: 'asks', target: 't', outcome: 'violated' as const }] }]
    const onlyExpected = [{ expect: [{ invariant: 'asks', target: 't', outcome: 'violated' as const }], actual: [] }]

    expect(tallyOf(onlyFound, (finding) => finding.invariant === 'asks')).toEqual({ tp: 0, fp: 1, fn: 0 })
    expect(tallyOf(onlyExpected, (finding) => finding.invariant === 'asks')).toEqual({ tp: 0, fp: 0, fn: 1 })
  })

  it('keeps both outcomes of one target apart when a rule raises two', () => {
    const both = [
      { invariant: 'asks', target: 't', outcome: 'violated' as const },
      { invariant: 'asks', target: 't', outcome: 'unverified' as const },
    ]

    expect(tallyOf([{ expect: both, actual: both }], (finding) => finding.invariant === 'asks')).toEqual({ tp: 2, fp: 0, fn: 0 })
    // On the target alone they are one finding, not two.
    expect(tallyOf([{ expect: both, actual: both }], (finding) => finding.invariant === 'asks', (finding) => `${finding.invariant}:${finding.target}`)).toEqual({ tp: 1, fp: 0, fn: 0 })
  })

  it('scores the independent labels, and does not pass them off as a person\'s', async () => {
    const report = await invariantReport()

    expect(report).toContain('## Independent labels')
    expect(report).toContain('independent agent pass')
    expect(report).toContain('it is not a person')
    expect(report).not.toContain('Not recorded yet.')
  })

  it('says N/A when there is nothing to divide by', () => {
    expect(rate(0, 0)).toBe('N/A')
    expect(rate(1, 2)).toBe('0.50')
  })
})
