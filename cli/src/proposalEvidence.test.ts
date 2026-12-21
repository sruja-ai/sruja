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
})
