import { it, expect } from 'vitest'
import type { Decision, Model, ModelNode } from '../model/types.ts'
import { architectureBrief } from './architectureBrief.ts'
import { assistantContext } from './assistantContext.ts'

const block = (id: string, extra: Partial<ModelNode> = {}): ModelNode => ({
  id, name: 'Orders', type: 'service', props: {}, ...extra,
})
const decision = (target: string, statement: string): Decision => ({
  id: 'private-decision', target, statement, status: 'accepted', context: 'private background',
  link: 'https://internal.example.org/adr', tradeoffs: 'private constraints',
})
const drawing = (id: string, nodes: ModelNode[], decisions: Decision[] = []) => {
  const model: Model = { version: 1, nodes, decisions, edges: [], layout: {}, packs: [], dismissed: [] }
  return { id, model }
}
const current = {
  ...drawing('private-main', [
    block('hidden', { opens: 'private-detail' }),
    block('service', { opens: 'private-detail', notes: 'secret' }),
    block('reference', { standIn: { diagram: 'private-detail', block: 'worker' } }),
  ], [
    decision('diagram', 'Keep the ledger immutable.'),
    decision('service', 'Use an outbox.'),
    decision('hidden', 'Internal rollout.'),
    decision('edge', 'Connection decision.'),
    { ...decision('service', 'Old approach.'), status: 'superseded' },
  ]),
  scope: 'selection' as const, selected: ['service', 'reference'],
}
const related = drawing('private-detail', [
  block('worker', { opens: 'private-main' }),
  block('mirror', { standIn: { diagram: 'private-main', block: 'service' } }),
  block('other', { standIn: { diagram: 'private-main', block: 'hidden' } }),
], [decision('diagram', 'Keep retries bounded.'), decision('worker', 'Record delivery failures.')])

const relations = [
  'Current block 1 opens the related diagram.',
  'Current block 2 stands in for related block 1.',
  'Related block 1 opens the current diagram.',
  'Related block 2 stands in for current block 1.',
].join('\n')

it('uses explicit links in both directions, with only visible endpoints and preview numbers', () => {
  expect(architectureBrief(current, related, false)).toEqual({ text: relations, partial: false })
  expect(architectureBrief(current, related, true)).toEqual({
    text: relations + '\n' + [
      'Current block 1 accepted decision: "Use an outbox."',
      'Related diagram accepted decision: "Keep retries bounded."',
      'Related block 1 accepted decision: "Record delivery failures."',
    ].join('\n'),
    partial: false,
  })
})

it('can share accepted decisions on a single diagram without disclosing their metadata', () => {
  expect(architectureBrief(current, null, false).text).toBe('')
  expect(architectureBrief(current, null, true).text).toBe('Current block 1 accepted decision: "Use an outbox."')
  expect(architectureBrief({ ...current, scope: 'diagram' }, null, true).text).toBe([
    'Current diagram accepted decision: "Keep the ledger immutable."',
    'Current block 2 accepted decision: "Use an outbox."',
    'Current block 1 accepted decision: "Internal rollout."',
  ].join('\n'))
})

it('omits the current diagram in none or empty selection scope and never follows an unapproved link', () => {
  for (const input of [{ ...current, scope: 'none' as const }, { ...current, selected: [] }]) {
    expect(architectureBrief(input, related, false).text).toBe('')
    expect(architectureBrief(input, related, true).text).toBe([
      'Related diagram accepted decision: "Keep retries bounded."',
      'Related block 1 accepted decision: "Record delivery failures."',
    ].join('\n'))
  }
  expect(architectureBrief(current, current, false).text).toBe('')
  expect(architectureBrief(current, drawing('other', [block('worker')]), false).text).toBe('')
})

it('does not infer a stand-in from matching labels, stale references or legacy flags', () => {
  const input = { ...current, scope: 'diagram' as const, ...drawing('main', [
    block('same', { standIn: true }),
    block('missing', { standIn: { diagram: 'detail', block: 'gone' } }),
    block('unrelated', { standIn: { diagram: 'elsewhere', block: 'same' } }),
  ]) }
  expect(architectureBrief(input, drawing('detail', [block('same')]), true).text).toBe('')
})

it('omits groups, notes, unsafe labels and their decisions, preserving visible numbering', () => {
  const input = { ...current, scope: 'diagram' as const, ...drawing('private-main', [
    block('group', { type: 'group' }), block('note', { type: 'note' }),
    block('service', { name: 'A '.repeat(70) + '#key' }), block('other', { type: 'https://internal.example.org' }),
    block('visible', { opens: related.id }),
  ], ['group', 'note', 'service', 'other'].map(id => decision(id, 'Do not disclose.'))) }
  expect(architectureBrief(input, related, false)).toEqual({
    text: 'Current block 1 opens the related diagram.\nRelated block 1 opens the current diagram.', partial: true,
  })
  expect(architectureBrief(input, null, true)).toEqual({ text: '', partial: true })
})

it('uses the same cutoff as the preview even when escaped names fill the budget early', () => {
  for (const name of ['Worker', '\u0001'.repeat(120)]) {
    const nodes = Array.from({ length: 32 }, (_, i) => block('item' + i, { name }))
    const input = { ...current, scope: 'diagram' as const, ...drawing('main', nodes) }
    const count = assistantContext(input.model, [], 'diagram', false).text.split('\n').length
    expect(count).toBeLessThanOrEqual(30)
    input.model.decisions = [decision('item' + (count - 1), 'Included.'), decision('item' + count, 'Excluded.')]
    expect(architectureBrief(input, null, true)).toEqual({
      text: 'Current block ' + count + ' accepted decision: "Included."', partial: true,
    })
  }
})

it('bounds the brief without splitting a decision, exposing pasted links, or allowing a new heading', () => {
  const input = { ...current, ...drawing('main', [block('service')], [
    decision('service', 'Read https://example.org/private'), decision('service', 'x'.repeat(43)),
    decision('service', 'long '.repeat(100)), decision('service', 'First\nSecond'),
    ...Array.from({ length: 20 }, () => decision('service', 'Keep data. '.repeat(30))),
  ]) }
  const result = architectureBrief(input, null, true)
  expect(result.partial).toBe(true)
  expect(result.text.length).toBeLessThanOrEqual(3000)
  expect(result.text.split('\n')[0]).toBe('Current block 1 accepted decision: "First\\nSecond"')
  expect(result.text.endsWith('Keep data."')).toBe(true)
  expect(result.text).not.toMatch(/example|long |xxx/)
})
