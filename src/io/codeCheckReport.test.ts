import { describe, expect, it } from 'vitest'
import { readCodeReport } from './codeCheckReport.ts'

const REQUEST = 'Does the billing retry loop stop after three attempts?'
const TARGETS = ['src/billing/retry.ts', 'src/billing/retry.test.ts', 'docs/retries.md'] as const

const SUPPORTED = { target: TARGETS[0], status: 'supported', reason: 'The guard returns after three attempts.', file: 'src/billing/retry.ts', line: 42 }
const CONTRADICTED = { target: TARGETS[1], status: 'contradicted', reason: 'The test asserts five attempts.', file: 'src/billing/retry.test.ts', line: 17 }
const INCONCLUSIVE = { target: TARGETS[2], status: 'inconclusive', reason: 'The document states no limit.' }

const report = (findings: unknown[], request: string = REQUEST) => JSON.stringify({ request, findings })

describe('readCodeReport', () => {
  it('reads one finding per asked target, in the order the targets were asked', () => {
    expect(readCodeReport(report([INCONCLUSIVE, CONTRADICTED, SUPPORTED]), REQUEST, TARGETS)).toEqual([SUPPORTED, CONTRADICTED, INCONCLUSIVE])
  })

  it('collapses repeated asks and accepts an inconclusive finding that still names its evidence', () => {
    const located = { ...INCONCLUSIVE, file: 'docs/retries.md', line: 3 }
    expect(readCodeReport(report([located]), REQUEST, [TARGETS[2], TARGETS[2]])).toEqual([located])
  })

  it('accepts twenty asked targets and a reason of exactly the limit', () => {
    const asked = Array.from({ length: 20 }, (_, at) => `src/f${at}.ts`)
    const findings = asked.map((target) => ({ target, status: 'inconclusive', reason: 'r'.repeat(600) }))
    expect(readCodeReport(report(findings), REQUEST, asked)).toEqual(findings)
  })

  it('rejects text that is not one plain report object', () => {
    expect(readCodeReport('', REQUEST, TARGETS)).toBeNull()
    expect(readCodeReport('not json', REQUEST, TARGETS)).toBeNull()
    expect(readCodeReport('[]', REQUEST, TARGETS)).toBeNull()
    expect(readCodeReport('"report"', REQUEST, TARGETS)).toBeNull()
  })

  it('rejects oversized reports, unknown or missing envelope keys and a findings list that is not an array', () => {
    expect(readCodeReport(' '.repeat(20_001), REQUEST, TARGETS)).toBeNull()
    expect(readCodeReport('{"request":"r","findings":[],"note":"extra"}', 'r', ['src/a.ts'])).toBeNull()
    expect(readCodeReport('{"findings":[]}', REQUEST, TARGETS)).toBeNull()
    expect(readCodeReport('{"request":"r"}', 'r', ['src/a.ts'])).toBeNull()
    expect(readCodeReport('{"request":"r","findings":{}}', 'r', ['src/a.ts'])).toBeNull()
  })

  it('rejects a stale report that answers another request', () => {
    expect(readCodeReport(report([SUPPORTED, CONTRADICTED, INCONCLUSIVE]), 'An older question.', TARGETS)).toBeNull()
  })

  it('rejects a settled claim without evidence, with half of one, or with an unknown status', () => {
    const unproven = { target: TARGETS[0], status: 'supported', reason: 'Trust me.' }
    const halfFile = { ...SUPPORTED, line: undefined }
    const halfLine = { ...SUPPORTED, file: undefined }
    const forged = { ...INCONCLUSIVE, status: 'confirmed' }
    expect(readCodeReport(report([unproven, CONTRADICTED, INCONCLUSIVE]), REQUEST, TARGETS)).toBeNull()
    expect(readCodeReport(report([halfFile, CONTRADICTED, INCONCLUSIVE]), REQUEST, TARGETS)).toBeNull()
    expect(readCodeReport(report([halfLine, CONTRADICTED, INCONCLUSIVE]), REQUEST, TARGETS)).toBeNull()
    expect(readCodeReport(report([SUPPORTED, CONTRADICTED, forged]), REQUEST, TARGETS)).toBeNull()
  })

  it('rejects a report that answers only some of the asked targets, or none at all', () => {
    expect(readCodeReport(report([SUPPORTED, CONTRADICTED]), REQUEST, TARGETS)).toBeNull()
    expect(readCodeReport(report([]), REQUEST, [])).toBeNull()
  })

  it('rejects a target answered twice and findings for targets nobody asked', () => {
    expect(readCodeReport(report([SUPPORTED, SUPPORTED, CONTRADICTED, INCONCLUSIVE]), REQUEST, TARGETS)).toBeNull()
    const stranger = { target: 'src/stranger.ts', status: 'inconclusive', reason: 'Not asked.' }
    expect(readCodeReport(report([SUPPORTED, CONTRADICTED, INCONCLUSIVE, stranger]), REQUEST, TARGETS)).toBeNull()
  })

  it('rejects evidence paths that leave the repository', () => {
    const unsafe = [
      '/etc/passwd',
      'C:/repo/retry.ts',
      'https://cdn.example/retry.ts',
      'file:///etc/passwd',
      '../secrets.env',
      'docs/../secrets.env',
      'docs/./secrets.env',
      'src\\billing\\retry.ts',
      'src/billing/\u0000retry.ts',
      '',
    ]
    for (const file of unsafe) {
      expect(readCodeReport(report([{ ...SUPPORTED, file }]), REQUEST, TARGETS)).toBeNull()
    }
  })

  it('rejects a line that is not a safe positive whole number', () => {
    for (const line of [0, -1, 1.5, '42', null, Number.MAX_SAFE_INTEGER + 1]) {
      expect(readCodeReport(report([{ ...SUPPORTED, line }]), REQUEST, TARGETS)).toBeNull()
    }
  })

  it('rejects blank or oversized reasons, unknown keys and missing fields on a finding', () => {
    expect(readCodeReport(report([{ ...INCONCLUSIVE, reason: '   ' }]), REQUEST, TARGETS)).toBeNull()
    expect(readCodeReport(report([{ ...INCONCLUSIVE, reason: 'r'.repeat(601) }]), REQUEST, TARGETS)).toBeNull()
    expect(readCodeReport(report([{ ...INCONCLUSIVE, note: 'extra' }]), REQUEST, TARGETS)).toBeNull()
    expect(readCodeReport(report([{ target: TARGETS[2], status: 'inconclusive' }]), REQUEST, TARGETS)).toBeNull()
  })
})
