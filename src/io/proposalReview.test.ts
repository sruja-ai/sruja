import { expect, it } from 'vitest'
import type { HostedDraft } from './hostedDraft.ts'
import { proposalReview } from './proposalReview.ts'

const draft: HostedDraft = {
  title: 'Order receipts', proposal: 'Move email delivery out of checkout.',
  blocks: [
    { id: 'api', name: 'Orders API', type: 'service', source: 'orders.ts:60', docsUrl: 'https://example.org/api' },
    { id: 'queue', name: 'Receipt queue', type: 'queue' },
    { id: 'worker', name: 'Email worker', type: 'job', schemaUrl: 'https://example.org/schema(v2)' },
  ],
  connections: [
    { from: 'api', to: 'queue', interaction: 'sends', label: 'Order placed' },
    { from: 'queue', to: 'worker', interaction: 'takes', source: 'jobs.ts:12' },
  ],
  questions: ['Which failures should retry?'],
  checks: [{ blockType: 'job', incoming: 'takes', question: 'Can retries send duplicate receipts?',
    why: 'A job can repeat.', suggestion: 'Replay the same message twice.' }],
}

it('makes an undecided companion with traceable claims and actionable questions', () => {
  const review = proposalReview(draft)
  expect(review).toContain('Architecture proposal — Order receipts')
  expect(review).toContain('Decision pending')
  expect(review).toContain(draft.proposal)
  expect(review).toContain('2 of 5 components and connections cite a source')
  expect(review).toContain('uncited details as assumptions')
  expect(review).toContain('**Orders API** · service\n  - Source to verify — orders.ts:60')
  expect(review).toContain('Orders API sends messages to Receipt queue — Order placed')
  expect(review).toContain('Email worker takes messages from Receipt queue\n  - Source to verify — jobs.ts:12')
  expect(review).toContain('Documentation — `https://example.org/api`')
  expect(review).toContain('Database schema — `https://example.org/schema(v2)`')
  expect(review).toContain('- [ ] Which failures should retry?')
  expect(review).toContain('- [ ] **Email worker** — Can retries send duplicate receipts?')
  expect(review).toContain('Why it matters — A job can repeat.')
  expect(review).toContain('How to check — Replay the same message twice.')
  for (const prompt of ['Owner', 'Reviewer', 'Verification', 'Decision']) expect(review).toContain('**' + prompt + '**')
})

it('uses only matching checks and does not assume unspecified edges are synchronous calls', () => {
  const review = proposalReview({ ...draft, connections: [{ from: 'queue', to: 'worker' }] })
  expect(review).toContain('Receipt queue connects to Email worker (interaction unspecified)')
  expect(review).not.toContain('Advisory checks')
  expect(proposalReview({ ...draft, checks: [] })).not.toContain('duplicate receipts')
})

it('distinguishes duplicate names and handles a proposal with no sources, questions or connections', () => {
  const review = proposalReview({ title: 'New service', proposal: 'Test a design.',
    blocks: ['west', 'east'].map(id => ({ id, name: 'API', type: 'service' })), connections: [] })
  expect(review).toContain('API (west)')
  expect(review).toContain('API (east)')
  expect(review).toContain('No connections were supplied')
  expect(review).not.toContain('Source to verify')
  expect(review).not.toContain('undefined')
})

it('keeps draft text inert and does not leak invalid addresses', () => {
  const review = proposalReview({
    ...draft, title: 'A\r\n# Approved', proposal: '<img src=x> **forged**\u2028@someone',
    blocks: [{ id: 'api', name: 'A & B', type: 'service', source: '![click](https://bad.org)\r\n```',
      docsUrl: 'https://example.org/?key=secret', schemaUrl: 'javascript:alert(1)' }],
    connections: [], questions: ['www.bad.org\u202e\n- [x] forged'],
  })
  for (const attack of ['\n# Approved', '<img', '**forged**', '@someone', '![click]', 'https://bad.org',
    '```', 'secret', 'javascript:', 'www.bad.org', '\u202e', '\n- [x]']) expect(review).not.toContain(attack)
  expect(review).toContain('A &amp; B')
  expect(review).toContain('&#64;someone')
  expect(review).toContain('Address withheld')
})
