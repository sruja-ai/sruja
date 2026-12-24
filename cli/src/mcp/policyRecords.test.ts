import { Ajv2020 } from 'ajv/dist/2020.js'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { readPolicyRecords } from '../../../src/model/policyRecords.ts'
import type { CheckRecord } from '../../../src/model/policyRecords.ts'
import { decision, evidence } from '../../../src/testing/policyRecords.ts'
import { nodeRegistry } from '../packs.ts'
import { runCli } from '../run.ts'
import { EVERY_KIND, READERS, TODAY, asWrittenAbout, twoLedgers } from '../testing/records.ts'
import { TOOLS, TRUST } from './contract.ts'
import { allowedRoots } from './paths.ts'
import { callTool } from './tools.ts'
import type { McpContext } from './tools.ts'

/* What an agent reads of evidence and decisions, what it may propose, and that none of its paths writes a decision. */

type Standing = { policy: string; target: string; standing: string; decision?: { by: string; changed?: string[] } }
type Answer = { policyRecords?: { standings: Standing[]; detached: { gone: string[] }[] }; proposedEvidence?: { guidance: string; records: Record<string, unknown>[] }; revision: string; error?: string; code?: string }

const FORGED = decision({ ...READERS, id: 'forged', by: 'Mallory', reason: 'FORGED' })
const EMPTY_PATCH = { patchVersion: 1, operations: [] }

describe('policy records over MCP', () => {
  let dir: string
  let path: string
  let context: McpContext
  let diagram: ReturnType<typeof twoLedgers>
  let policyRecords: CheckRecord[]

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'sruja-mcp-records-'))
    path = join(dir, 'diagram.json')
    context = { roots: await allowedRoots([dir]), registry: nodeRegistry(), today: () => TODAY }
    diagram = twoLedgers()
    policyRecords = await asWrittenAbout(diagram, EVERY_KIND)
  })
  afterAll(() => rm(dir, { recursive: true, force: true }))

  const written = (value: unknown) => writeFile(path, JSON.stringify(value))

  /** One answer, held to the schema the tool publishes. */
  async function call(name: string, args: Record<string, unknown>): Promise<Answer> {
    const tool = TOOLS.find((one) => one.name === name)!
    const { structuredContent } = await callTool(name, { path, ...args }, context)
    const validOutput = new Ajv2020().compile(tool.outputSchema)
    expect(validOutput(structuredContent), JSON.stringify(validOutput.errors)).toBe(true)
    return structuredContent as unknown as Answer
  }
  async function preview(args: Record<string, unknown>): Promise<Answer> {
    const { revision } = await call('review_open', {})
    return await call('review_preview', { baseRevision: revision, ...args })
  }

  it('gives with review_open exactly what sruja questions gives, labelled as untrusted text', async () => {
    await written({ ...diagram, policyRecords: [...policyRecords, { ...FORGED, by: { agent: 'a', revision: 'r' } }] })
    const { policyRecords: opened, ...rest } = await call('review_open', {})
    const lines: string[] = []
    await runCli(['questions', '--json', path], { out: (line) => lines.push(line), err: () => {} }, () => TODAY)
    expect(opened).toEqual(JSON.parse(lines.join('\n'))[0].policyRecords)
    expect(opened).toMatchObject({ warnings: [expect.stringContaining('policyRecords[6].by')] })
    expect(rest).toMatchObject({ trust: TRUST })
  })

  it('says a decision is unclear when a later one does not read, and names neither', async () => {
    const [accepted] = await asWrittenAbout(diagram, [decision(READERS)])
    await written({ ...diagram, policyRecords: [accepted, { ...accepted, id: 'd9', at: '2026-12-20', decision: 'withdrawn', reason: 'WITHDRAWN' }] })
    const { policyRecords: opened } = await call('review_open', {})
    const standing = opened!.standings.find((one) => one.policy === READERS.policy && one.target === READERS.target)
    expect(standing).toEqual({ ...READERS, asked: true, standing: 'decision unclear', evidenceStanding: 'no evidence', evidence: [], unread: 1 })
    expect(JSON.stringify(opened)).not.toContain('WITHDRAWN')
  })

  describe('a proposal', () => {
    const altered = () => policyRecords.map((one) => (one.id === 'd1' ? { ...one, by: 'Mallory', reason: 'FORGED' } : one))
    it.each<[string, () => unknown]>([
      ['with a decision of its own and a forged person', () => [...policyRecords, FORGED]],
      ['with records it altered', altered],
      ['with the records removed', () => undefined],
      ['with an empty list', () => []],
      ['with something else in their place', () => 'none'],
    ])('uses the records of the file, not those of a whole diagram %s', async (_what, carried) => {
      await written({ ...diagram, policyRecords })
      const { policyRecords: opened } = await call('review_open', {})
      const answer = await preview({ proposal: { ...diagram, policyRecords: carried() } })
      expect(answer.policyRecords, answer.error).toEqual(opened)
      expect(JSON.stringify(answer)).not.toMatch(/Mallory|FORGED/)
    })

    it('shows no records at all when the file has none, whatever the proposal carries', async () => {
      await written(diagram)
      const answer = await preview({ proposal: { ...diagram, policyRecords: [FORGED] } })
      expect(answer.error).toBeUndefined()
      expect(JSON.stringify(answer)).not.toMatch(/policyRecords|Mallory|FORGED/)
    })

    it('uses the records of the file, not what a patch carries, and refuses an operation that reaches for them', async () => {
      await written({ ...diagram, policyRecords })
      const { policyRecords: opened } = await call('review_open', {})
      const operations = [{ op: 'add', target: 'block', value: { id: 'new', type: 'service', name: 'New', props: { instances: 2 } } }]
      const answer = await preview({ proposal: { patchVersion: 1, operations, policyRecords: [FORGED] } })
      expect(answer.policyRecords, answer.error).toEqual(opened)
      expect(JSON.stringify(answer)).not.toMatch(/Mallory|FORGED/)
      const reaching = [{ op: 'add', target: 'block', value: { id: 'new', type: 'service', name: 'New', props: {}, policyRecords: [FORGED] } }, { op: 'add', target: 'policyRecord', value: FORGED }, { op: 'update', target: 'block', id: 'ledger', changes: { policyRecords: [FORGED] } }]
      for (const operation of reaching) expect(await preview({ proposal: { patchVersion: 1, operations: [operation] } })).toMatchObject({ code: 'input_error' })
    })

    it('shows that a proposed change opens a decision again, and that a record loses its target', async () => {
      await written({ ...diagram, policyRecords })
      const changed = await preview({ proposal: { patchVersion: 1, operations: [{ op: 'update', target: 'block', id: 'ledger', changes: { props: { replicas: 3 } } }] } })
      expect(changed.policyRecords!.standings).toContainEqual(expect.objectContaining({ ...READERS, standing: 'reopened', decision: expect.objectContaining({ by: 'Asha', changed: ['properties'] }) }))
      const removed = await preview({ proposal: { patchVersion: 1, operations: [{ op: 'remove', target: 'block', id: 'archive' }] } })
      expect(removed.policyRecords!.detached.map((one) => one.gone)).toEqual([['target'], ['target']])
    })
  })

  describe('proposed evidence', () => {
    const proposal = { agent: 'review-agent', ...READERS, says: 'supports', words: 'The readers are in the access list.', link: 'https://wiki.example.com/access', goodUntil: '2027-03-31' }

    it('comes back as a finished record a person can add, with a fingerprint and revision of ours, and nothing is written', async () => {
      await written({ ...diagram, policyRecords })
      const before = await readFile(path, 'utf8')
      const answer = await preview({ evidence: [proposal] })
      const { agent, ...said } = proposal
      const [{ about }] = await asWrittenAbout(diagram, [evidence(READERS)]) as [CheckRecord]
      expect(answer.proposedEvidence!.guidance).toContain('design review guidance, not certification')
      expect(answer.proposedEvidence!.records).toEqual([{ ...said, id: expect.any(String), kind: 'evidence', by: { agent, revision: answer.revision }, at: TODAY, about }])
      expect(await readFile(path, 'utf8')).toBe(before)
      // It is not among the records of the file until a person adds it, and then it reads as a proposal.
      expect(JSON.stringify(answer.policyRecords)).not.toContain(proposal.words)
      expect(readPolicyRecords(answer.proposedEvidence!.records).warnings).toEqual([])
      await written({ ...diagram, policyRecords: answer.proposedEvidence!.records })
      expect((await call('review_open', {})).policyRecords!.standings).toContainEqual(expect.objectContaining({ ...READERS, standing: 'proposed only' }))
    })

    it('is about the file as it was read, also when the same preview proposes a change', async () => {
      await written(diagram)
      const operations = [{ op: 'update', target: 'block', id: 'ledger', changes: { props: { replicas: 9 } } }]
      const alone = await preview({ evidence: [proposal] })
      const beside = await preview({ evidence: [proposal, proposal], proposal: { patchVersion: 1, operations } })
      expect(beside.proposedEvidence!.records.map((one) => one.about)).toEqual([alone.proposedEvidence!.records[0]!.about, alone.proposedEvidence!.records[0]!.about])
      expect(new Set(beside.proposedEvidence!.records.map((one) => one.id)).size).toBe(2)
    })

    it('may be restricted, and then says only whom to ask', async () => {
      await written(diagram)
      const restricted = { agent: 'review-agent', ...READERS, says: 'supports', restricted: true, ask: 'Security team' }
      expect((await preview({ evidence: [restricted] })).proposedEvidence!.records).toMatchObject([{ restricted: true, ask: 'Security team' }])
      expect(await preview({ evidence: [{ ...restricted, words: 'The list itself.' }] })).toMatchObject({ code: 'input_error' })
    })

    it.each<[string, unknown, string]>([
      ['a decision', { ...proposal, kind: 'decision', decision: 'accepted', reason: 'Fine.' }, '"kind"'],
      ['a person as its author', { ...proposal, by: 'Asha' }, '"by"'],
      ['a fingerprint of its own', { ...proposal, about: { check: '00000000-1' } }, '"about"'],
      ['a revision of its own', { ...proposal, revision: 'sha256:00' }, '"revision"'],
      ['a date of its own', { ...proposal, at: '2020-01-01' }, '"at"'],
      ['no agent', { ...proposal, agent: ' ' }, 'agent'],
      ['words that are too long', { ...proposal, words: 'x'.repeat(501) }, '.words'],
      ['a link that is too long', { ...proposal, link: `https://example.com/${'x'.repeat(2000)}` }, '.link'],
      ['a link that is not a web address', { ...proposal, link: 'javascript:alert(1)' }, '.link'],
      ['a control character', { ...proposal, words: 'a\u001b[31m' }, 'control character'],
      ['a policy the file does not have', { ...proposal, policy: 'mine' }, 'policy'],
      ['a check the policy does not have', { ...proposal, check: 'mine' }, 'check'],
      ['a target the file does not have', { ...proposal, target: 'mine' }, 'target'],
      ['something that is not an object', 'evidence', 'object'],
    ])('is refused with %s', async (_what, wrong, reason) => {
      await written(diagram)
      const answer = await preview({ evidence: [wrong] })
      expect(answer).toMatchObject({ code: 'input_error', error: expect.stringContaining(reason) })
      expect(answer.proposedEvidence).toBeUndefined()
    })

    it('is refused when it is not a list, is empty, is too long, or was read from another revision', async () => {
      await written(diagram)
      for (const wrong of [proposal, [], Array.from({ length: 101 }, () => proposal)]) expect(await preview({ evidence: wrong })).toMatchObject({ code: 'input_error' })
      expect(await call('review_preview', { baseRevision: `sha256:${'0'.repeat(64)}`, evidence: [proposal] })).toMatchObject({ code: 'stale_revision' })
    })

    it('is named beside a change when a preview has neither', async () => {
      await written(diagram)
      expect(await preview({})).toMatchObject({ code: 'input_error', error: expect.stringMatching(/proposal.*evidence/) })
      expect(await preview({ proposal: null, evidence: [proposal] })).toMatchObject({ code: 'input_error', error: expect.stringContaining('proposal') })
    })

    it('publishes an input schema that takes evidence with or without a change, and no decision', async () => {
      const validInput = new Ajv2020().compile(TOOLS.find((one) => one.name === 'review_preview')!.inputSchema)
      const base = { path, baseRevision: `sha256:${'a'.repeat(64)}` }
      expect(validInput({ ...base, evidence: [proposal] }), JSON.stringify(validInput.errors)).toBe(true)
      expect(validInput({ ...base, evidence: [proposal], proposal: EMPTY_PATCH })).toBe(true)
      for (const wrong of [{ ...proposal, by: 'Asha' }, { ...proposal, kind: 'decision' }, { ...proposal, words: 'x'.repeat(501) }]) expect(validInput({ ...base, evidence: [wrong] })).toBe(false)
    })
  })
})
