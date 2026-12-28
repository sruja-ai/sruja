import { describe, expect, it } from 'vitest'
import { edge, model, node } from '../../src/testing/fixtures.ts'
import { nodeRegistry } from './packs.ts'
import { markProposalEvidence } from './proposalEvidence.ts'
import { revisionOf } from './readInput.ts'
import { reviewDiagram } from './review.ts'

/*
 * An agent's proposal is a guess until a person confirms it. At the boundary where it enters the
 * review, what it changed is marked as generated, and what it left alone keeps the file's evidence.
 */

const GENERATED = { origin: 'generated', tool: 'agent proposal' }

const base = model(
  [
    {
      ...node('svc', 'service', { instances: 1 }),
      evidence: { instances: { origin: 'inferred', tool: 'outline import' }, '': { origin: 'human', actor: 'Ada' } },
    },
  ],
  [{ ...edge('svc', 'db', { retries: 1 }, 'e1'), evidence: { retries: { origin: 'imported' } } }],
)

const marked = (proposal: Record<string, unknown>) => markProposalEvidence(base, proposal)
const evidenceOf = (one: Record<string, unknown>) => (one.nodes as { evidence?: unknown }[])[0]?.evidence

describe('a value an agent proposed', () => {
  it('keeps a resolved question and marks a proposed property using its key separately', () => {
    const question = { origin: 'human' as const, certainty: 'verified' as const, confirmedBy: 'Sam',
      reviewHistory: [{ state: 'verified' as const, by: 'Sam', at: '2026-01-01', note: 'Checked' }] }
    const block = { ...node('svc', 'service', { '@question/2': true }), evidence: { '@question/1': question } }
    const proposed = { ...block, props: { ...block.props, '@question/1': 1 } }
    const result = markProposalEvidence(model([block], []), { nodes: [proposed], edges: [] })
    expect(evidenceOf(result)).toEqual({ '@question/1': GENERATED, '@question/3': question })
  })

  it('is marked generated when the block is new, whatever evidence the proposal claims', () => {
    const one = marked({ nodes: [{ id: 'new', type: 'service', name: 'New', props: { instances: 2 }, evidence: { instances: { origin: 'human', actor: 'the agent' } } }], edges: [] })

    expect(evidenceOf(one)).toEqual({ '': GENERATED })
  })

  it('is marked generated when it changed, and the rest of the block keeps the file’s evidence', () => {
    const one = marked({ nodes: [{ id: 'svc', type: 'service', name: 'svc', props: { instances: 2 } }], edges: [] })

    expect(evidenceOf(one)).toEqual({ instances: GENERATED, '': { origin: 'human', actor: 'Ada' } })
  })

  it('is marked generated on a connection too, by the property that changed', () => {
    const one = marked({ nodes: [], edges: [{ id: 'e1', from: 'svc', to: 'db', props: { retries: 3 } }] })

    expect((one.edges as { evidence?: unknown }[])[0]?.evidence).toEqual({ retries: GENERATED })
  })

  it('keeps no evidence for a property that was taken away', () => {
    const one = marked({ nodes: [{ id: 'svc', type: 'service', name: 'svc', props: {} }], edges: [] })

    expect(evidenceOf(one)).toEqual({ '': { origin: 'human', actor: 'Ada' } })
  })
})

describe('a value an agent left as the file has it', () => {
  it('keeps the file’s evidence exactly', () => {
    const one = marked({ nodes: [{ id: 'svc', type: 'service', name: 'svc', props: { instances: 1 } }], edges: [] })

    expect(evidenceOf(one)).toEqual(base.nodes[0]?.evidence)
  })

  it('does not keep evidence the proposal claims for itself', () => {
    const one = marked({ nodes: [{ id: 'svc', type: 'service', name: 'svc', props: { instances: 1 }, evidence: { instances: { origin: 'human', actor: 'the agent' } } }], edges: [] })

    expect(evidenceOf(one)).toEqual(base.nodes[0]?.evidence)
  })

  it('marks the block itself when its shape changed, even with no property changed', () => {
    const one = marked({ nodes: [{ id: 'svc', type: 'service', name: 'Renamed', props: { instances: 1 } }], edges: [] })

    expect(evidenceOf(one)).toEqual({ instances: { origin: 'inferred', tool: 'outline import' }, '': GENERATED })
  })

  it('is judged the same whatever order an object’s keys came in', () => {
    const withAbout = { ...base, nodes: [{ ...base.nodes[0]!, about: { owner: 'Ada', docs: 'https://example.test' } }] }
    const reordered = markProposalEvidence(withAbout, {
      nodes: [{ ...withAbout.nodes[0]!, about: { docs: 'https://example.test', owner: 'Ada' }, evidence: undefined }],
      edges: [],
    })

    expect(evidenceOf(reordered)).toEqual(withAbout.nodes[0]?.evidence)
  })
})

describe('a proposal that does not hold together', () => {
  it('is left as it is, for the schema to refuse in its own words', () => {
    const one = markProposalEvidence(base, { nodes: 'bad', edges: 'bad' })

    expect(one.nodes).toBe('bad')
    expect(one.edges).toBe('bad')
  })

  it('keeps fields it was not given absent', () => {
    const one = markProposalEvidence(base, { version: 1 })

    expect('nodes' in one).toBe(false)
    expect('edges' in one).toBe(false)
  })
})

describe('a marked proposal at the gate', () => {
  it('blocks a call an agent proposed as unverified, not as proven', async () => {
    const marked = markProposalEvidence(
      model([{ ...node('api', 'service', { instances: 2 }), name: 'API' }]),
      {
        version: 1,
        nodes: [
          { id: 'api', type: 'service', name: 'API', props: { instances: 2 } },
          { id: 'worker', type: 'service', name: 'Worker', props: { instances: 2 } },
          { id: 'db', type: 'database', name: 'DB', props: { replicas: 2, backups: true } },
        ],
        edges: [
          { id: 'ab', from: 'api', to: 'worker', props: { call: 'sync', timeoutMs: 100 } },
          { id: 'bc', from: 'worker', to: 'db', props: { call: 'sync', timeoutMs: 60000, retries: 3 } },
        ],
      },
    )
    const bytes = new TextEncoder().encode(JSON.stringify(marked))
    const review = await reviewDiagram(marked, nodeRegistry(), { path: 'proposal.json', bytes, revision: revisionOf(bytes) })

    // The file's own API block stays clean; everything the agent added is a guess, and the overrun
    // the guesses compute is unverified, never a proven violation.
    expect(review.blocking.map((finding) => `${finding.ruleId}@${finding.targetId}:${finding.outcome}`).sort()).toEqual([
      'core-timeout-budget@bc:unverified',
      'core-unconfirmed-evidence@ab:unverified',
      'core-unconfirmed-evidence@bc:unverified',
      'core-unconfirmed-evidence@db:unverified',
      'core-unconfirmed-evidence@worker:unverified',
    ])
  })

  it('does not prove an overrun by a block the agent turned from a load balancer into a service', async () => {
    const file = model([node('a', 'service'), node('m', 'loadBalancer'), node('c', 'service')], [edge('a', 'm', { timeoutMs: 100 }), edge('m', 'c', { timeoutMs: 600 })])
    // The lines and their times are the file's own. Only what the middle block is came from the agent.
    const marked = markProposalEvidence(file, { version: 1, nodes: [file.nodes[0]!, { ...file.nodes[1]!, type: 'service' }, file.nodes[2]!], edges: file.edges })
    const bytes = new TextEncoder().encode(JSON.stringify(marked))
    const review = await reviewDiagram(marked, nodeRegistry(), { path: 'proposal.json', bytes, revision: revisionOf(bytes) })

    expect(review.blocking.map((finding) => `${finding.ruleId}@${finding.targetId}:${finding.outcome}`).sort()).toEqual([
      'core-timeout-budget@m->c:unverified',
      'core-unconfirmed-evidence@m:unverified',
    ])
    expect(review.findings.find((finding) => finding.ruleId === 'core-timeout-budget')?.why).toContain('This rests on m being a service, which nobody has confirmed.')
  })

  it('does not prove an overrun by leaving a caller out on the agent’s word', async () => {
    // The call takes 600 ms. The hasty caller waits 100 ms and the steady one 1,000 ms, so the question is the gentle one.
    const file = model(
      [node('hasty', 'service'), node('steady', 'service'), node('b', 'service'), node('c', 'service')],
      [edge('hasty', 'b', { timeoutMs: 100 }), edge('steady', 'b', { timeoutMs: 1000 }), edge('b', 'c', { timeoutMs: 600 })],
    )
    const gate = async (proposal: Record<string, unknown>) => {
      const bytes = new TextEncoder().encode(JSON.stringify(proposal))
      const review = await reviewDiagram(proposal, nodeRegistry(), { path: 'proposal.json', bytes, revision: revisionOf(bytes) })
      return {
        blocking: review.blocking.map((finding) => `${finding.ruleId}@${finding.targetId}:${finding.outcome}`).sort(),
        why: review.findings.find((finding) => finding.ruleId === 'core-timeout-budget')?.why ?? '',
      }
    }
    // Each proposal changes the steady caller's line alone: the agent says it sends instead of calling, or,
    // in an older file's words, that the caller does not wait, or that it waits no time at all.
    const changed = (change: Record<string, unknown>) => ({
      version: 1,
      nodes: file.nodes,
      edges: [file.edges[0]!, { ...file.edges[1]!, props: { ...file.edges[1]!.props, ...change } }, file.edges[2]!],
    })
    const leftOut = [changed({ interaction: 'sends' }), changed({ call: 'async' }), changed({ timeoutMs: 0 })]

    for (const proposal of leftOut) {
      expect(await gate(markProposalEvidence(file, proposal)), JSON.stringify(proposal.edges[1])).toEqual({
        blocking: ['core-timeout-budget@b->c:unverified', 'core-unconfirmed-evidence@steady->b:unverified'],
        why: expect.stringContaining('This rests on '),
      })
    }
    expect((await gate(markProposalEvidence(file, leftOut[0]!))).why).toContain('This rests on whether steady waits for b, which nobody has confirmed.')
    expect((await gate(markProposalEvidence(file, leftOut[2]!))).why).toContain('This rests on the time that steady waits for b, which nobody has confirmed.')
  })

  it('does not prove an overrun by two changes to a caller together, the waiting and the time', async () => {
    // The call takes 600 ms. The hasty caller waits 100 ms and the steady one 1,000 ms, so the question is the gentle one.
    const file = model(
      [node('hasty', 'service'), node('steady', 'service'), node('b', 'service'), node('c', 'service')],
      [edge('hasty', 'b', { timeoutMs: 100 }), edge('steady', 'b', { timeoutMs: 1000 }), edge('b', 'c', { timeoutMs: 600 })],
    )
    const gate = async (ofTheLine: Record<string, unknown>) => {
      // The agent says the steady caller sends, and that it waits 50 ms. `ofTheLine` says more of the line itself.
      const proposal = markProposalEvidence(file, {
        version: 1,
        nodes: file.nodes,
        edges: [file.edges[0]!, { ...file.edges[1]!, ...ofTheLine, props: { interaction: 'sends', timeoutMs: 50 } }, file.edges[2]!],
      })
      const bytes = new TextEncoder().encode(JSON.stringify(proposal))
      const review = await reviewDiagram(proposal, nodeRegistry(), { path: 'proposal.json', bytes, revision: revisionOf(bytes) })
      return {
        blocking: review.blocking.map((finding) => `${finding.ruleId}@${finding.targetId}:${finding.outcome}`).sort(),
        why: review.findings.find((finding) => finding.ruleId === 'core-timeout-budget')?.why ?? '',
      }
    }
    // Either change alone leaves the question gentle or names one doubt. Together they used to leave a proven
    // overrun, the short time being taken as one that could not wait the call out. The evidence question is
    // asked once for each value nobody confirmed: the two properties here, and the line itself below.
    const evidenceAsked = (times: number) => Array<string>(times).fill('core-unconfirmed-evidence@steady->b:unverified')
    const both = await gate({})
    expect(both.blocking).toEqual(['core-timeout-budget@b->c:unverified', ...evidenceAsked(2)])
    expect(both.why).toContain('This rests on whether steady waits for b, the time that steady waits for b, which nobody has confirmed.')
    // On a line the agent relabelled as well, the whole connection is the agent's, and is named as the connection.
    const relabelled = await gate({ label: 'fires and forgets' })
    expect(relabelled.blocking).toEqual(['core-timeout-budget@b->c:unverified', ...evidenceAsked(3)])
    expect(relabelled.why).toContain('This rests on the connection from steady to b, which nobody has confirmed.')
  })
})
