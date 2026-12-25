import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { decision, evidence, restrictedEvidence } from '../../src/testing/policyRecords.ts'
import { runCli } from './run.ts'
import { EVERY_KIND, READERS, RESTORE, TODAY, asWrittenAbout, twoLedgers } from './testing/records.ts'

/* What `sruja questions` says of evidence and decisions: how each check stands for each target, and why. */

type Output = { policyRecords?: { guidance: string; today: string; standings: Record<string, unknown>[]; detached: Record<string, unknown>[]; warnings: string[] } }

describe('sruja questions on a diagram with policy records', () => {
  let dir: string
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'sruja-records-output-'))
  })
  afterAll(() => rm(dir, { recursive: true, force: true }))

  async function said(diagram: Record<string, unknown>, ...flags: string[]) {
    const path = join(dir, 'diagram.json')
    await writeFile(path, JSON.stringify(diagram))
    const lines: string[] = []
    const code = await runCli(['questions', ...flags, path], { out: (line) => lines.push(line), err: (line) => lines.push(line) }, () => TODAY)
    return { code, text: lines.join('\n') }
  }
  const records = async (diagram: Record<string, unknown>) => (JSON.parse((await said(diagram, '--json')).text) as Output[])[0]!.policyRecords

  it('says under each question how its check stands for each target, with who said what and why it is open again', async () => {
    const diagram = twoLedgers()
    const { code, text } = await said({ ...diagram, policyRecords: await asWrittenAbout(diagram, EVERY_KIND) })
    expect(code).toBe(0)
    expect(text.slice(text.indexOf('  HIGH'))).toBe(`  HIGH  policy/recovery-readiness/recovery-readiness/ledger-restore · Orders ledger, Archive ledger · advisory
    What is restored from, and when was that last tried?
    Why: A backup nobody has restored from is a hope.
    From: Recovery readiness 2.1.0
    Orders ledger: exception expired. Its evidence: proposed only.
      Decision by Ravi on 2026-12-01T09:00:00Z: exception until 2026-12-01. The restore is tried in January.
        Its date has gone by.
      Proposed by the agent review-agent on 2026-12-01T09:00:00Z, which read sha256:0a1b: contradicts. No restore is written down.
    Archive ledger: no evidence.
  WARN  policy/access-review/access-review/ledger-readers · Orders ledger, Archive ledger · advisory
    Who can read this ledger?
    Why: Access that nobody named is access nobody checks.
    From: Access review 1.0.0
    Orders ledger: decided. Its evidence: evidence given.
      Decision by Asha on 2026-12-01T09:00:00Z: accepted. Two people can read it.
      Evidence by Asha on 2026-12-01T09:00:00Z: supports. The access list of November.
        Link: https://wiki.example.com/access
        Good until 2027-03-31.
    Archive ledger: restricted.
      Restricted evidence. Ask: Security team, room 4
  records whose policy, check or target is gone:
    access-review/ledger-readers · gone · gone: target
      Decision by Asha on 2026-12-01T09:00:00Z: accepted. The old ledger had one reader.
  Evidence and decisions are design review guidance, not certification. They do not change what the review asks.`)
  })

  it('gives the same as data', async () => {
    const diagram = twoLedgers()
    const data = await records({ ...diagram, policyRecords: await asWrittenAbout(diagram, EVERY_KIND) })
    const at = '2026-12-01T09:00:00Z'
    expect(data).toEqual({
      guidance: 'Evidence and decisions are design review guidance, not certification. They do not change what the review asks.',
      today: TODAY,
      standings: [
        {
          ...RESTORE, asked: true, standing: 'exception expired', evidenceStanding: 'proposed only',
          decision: { id: 'd2', decision: 'exception', by: 'Ravi', at, reason: 'The restore is tried in January.', until: '2026-12-01', expired: '2026-12-01' },
          evidence: [{ id: 'r2', proposed: true, by: { agent: 'review-agent', revision: 'sha256:0a1b' }, at, says: 'contradicts', words: 'No restore is written down.' }],
        },
        { ...RESTORE, target: 'archive', asked: true, standing: 'no evidence', evidenceStanding: 'no evidence', evidence: [] },
        {
          ...READERS, asked: true, standing: 'decided', evidenceStanding: 'evidence given',
          decision: { id: 'd1', decision: 'accepted', by: 'Asha', at, reason: 'Two people can read it.' },
          evidence: [{ id: 'r1', by: 'Asha', at, says: 'supports', words: 'The access list of November.', link: 'https://wiki.example.com/access', goodUntil: '2027-03-31' }],
        },
        { ...READERS, target: 'archive', asked: true, standing: 'restricted', evidenceStanding: 'restricted', evidence: [{ id: 'r3', restricted: true, ask: 'Security team, room 4' }] },
      ],
      detached: [{ ...READERS, target: 'gone', gone: ['target'], decision: { id: 'd3', decision: 'accepted', by: 'Asha', at, reason: 'The old ledger had one reader.' } }],
      warnings: [],
    })
  })

  it('names what changed when a decision is open again, and goes by the date it is given', async () => {
    const diagram = twoLedgers()
    const policyRecords = await asWrittenAbout(diagram, [decision({ ...READERS, decision: 'exception', until: TODAY })])
    expect((await records({ ...diagram, policyRecords }))!.standings).toContainEqual(expect.objectContaining({ ...READERS, standing: 'exception' }))

    const nodes = diagram.nodes.map((node) => (node.id === 'ledger' ? { ...node, props: { replicas: 3, backups: true } } : node))
    expect((await records({ ...diagram, nodes, policyRecords }))!.standings).toContainEqual(expect.objectContaining({ standing: 'reopened', decision: expect.objectContaining({ changed: ['properties'] }) }))
    expect((await said({ ...diagram, nodes, policyRecords })).text).toContain('    Orders ledger: reopened. Its evidence: no evidence.\n      Decision by Asha on 2026-12-01T09:00:00Z: exception until 2026-12-24. Two people can read it.\n        Changed since: properties.')
    // The other policy asks about both ledgers, and neither has a record there.
    expect((await said({ ...diagram, policyRecords })).text).toContain('    From: Recovery readiness 2.1.0\n    Orders ledger, Archive ledger: no evidence.\n  WARN')
  })

  it('lists apart the checks that have records and ask nothing now', async () => {
    const diagram = { ...twoLedgers(), dismissed: ['access-review/ledger-readers:ledger', 'access-review/ledger-readers:archive'] }
    const policyRecords = await asWrittenAbout(diagram, [decision(READERS)])
    expect((await records({ ...diagram, policyRecords }))!.standings).toContainEqual(expect.objectContaining({ ...READERS, asked: false, standing: 'decided' }))
    expect((await said({ ...diagram, policyRecords })).text).toContain('  records of checks that ask nothing now:\n    access-review/ledger-readers\n    Orders ledger: decided. Its evidence: no evidence.\n      Decision by Asha')
  })

  it('gives one warning for each record that does not read, never its content, and still exits 0', async () => {
    const policyRecords = [decision({ ...READERS, by: { agent: 'SECRET agent', revision: 'x' }, reason: 'SECRET' }), restrictedEvidence({ ...READERS, words: 'SECRET' })]
    const { code, text } = await said({ ...twoLedgers(), policyRecords })
    expect(code).toBe(0)
    expect(text).toContain('  warning: policyRecords[0].by: a decision names the person who made it, so it is kept in the file and not used\n  warning: policyRecords[1]: is restricted')
    const data = await records({ ...twoLedgers(), policyRecords })
    expect(data!.warnings).toHaveLength(2)
    expect(JSON.stringify(data) + text).not.toContain('SECRET')
  })

  it('says which target a record that does not read is about, and that a decision before it may not stand', async () => {
    const diagram = twoLedgers()
    const [accepted] = await asWrittenAbout(diagram, [decision(READERS)])
    const policyRecords = [accepted, { ...accepted, id: 'd9', at: '2026-12-20', decision: 'withdrawn' }, evidence({ ...READERS, id: 'r9', target: 'archive', says: 'perhaps' as 'supports' })]
    const { text } = await said({ ...diagram, policyRecords })
    expect(text).toContain(`    Orders ledger: decision unclear. Its evidence: no evidence.
      A later decision may be in a record that could not be read, or the latest is dated after tomorrow.
      Records about it that could not be read: 1.
    Archive ledger: no evidence.
      Records about it that could not be read: 1.`)
    expect(text).not.toContain('Decision by Asha')
  })

  it('keeps text of the file on its own line', async () => {
    const forged = 'Seen.\n    Orders ledger: decided.\u202e'
    const { text } = await said({ ...twoLedgers(), policyRecords: [evidence({ ...READERS, words: forged, by: forged }), restrictedEvidence({ ...READERS, id: 'r2', ask: forged }), decision({ ...READERS, target: forged, reason: forged })] })
    expect(text.split('\n').filter((line) => line.startsWith('    Orders ledger: decided'))).toEqual([])
    expect(text).toContain('Seen.\\u000a    Orders ledger: decided.\\u202e')
    expect(text).not.toContain('\u202e')
  })

  it('says a restricted proposal is a proposal, and nothing else of it than where to ask', async () => {
    const policyRecords = [restrictedEvidence({ ...READERS, by: { agent: 'review-agent', revision: 'r' }, goodUntil: '2026-01-01' })]
    const evidenceSaid = (await records({ ...twoLedgers(), policyRecords }))!.standings.flatMap((one) => one.evidence)
    expect(evidenceSaid).toEqual([{ id: 'r1', restricted: true, proposed: true, ask: 'Security team, room 4' }])
  })

  it.each([[undefined], [[]]])('says nothing more of a diagram without records: %j', async (policyRecords) => {
    const plain = twoLedgers()
    const strip = (text: string) => text.replace(/sha256:[0-9a-f]+/g, '')
    for (const flags of [[], ['--json']]) expect(strip((await said({ ...plain, policyRecords }, ...flags)).text)).toBe(strip((await said(plain, ...flags)).text))
    expect(await records({ ...plain, policyRecords })).toBeUndefined()
  })
})
