import { describe, expect, it } from 'vitest'
import { runRules } from '../../rules/engine.ts'
import { edge, model, node } from '../../testing/fixtures.ts'
import type { ModelNode } from '../../model/types.ts'
import { core } from '../core/manifest.ts'
import { manifest } from './manifest.ts'

const packs = [core, manifest]
const rule = 'cd-stand-in-unjoined'
const findings = (m: ReturnType<typeof model>) => runRules(m, packs).filter((f) => f.ruleId === rule)
/** What stands at the edge for a block drawn in full in another diagram. */
const atTheEdge = (id: string, type = 'externalSystem') => ({ ...node(id, type), standIn: true, opens: 'parent' })
const loop = () => node('loop', 'component')
const WHY = 'stands for something drawn in full in another diagram, and nothing in here is joined to it, so whatever reaches it or waits on it has no part of the program behind it.'

describe(rule, () => {
  it('asks, as something to know, of a stand-in at the edge that nothing in the diagram is joined to', () => {
    expect(findings(model([loop(), atTheEdge('requests')], []))).toEqual([
      {
        ruleId: rule,
        packId: manifest.id,
        severity: 'info',
        targetId: 'requests',
        question: 'What in here takes this?',
        why: `requests ${WHY}`,
        suggestion: 'Join it to the part of the program that takes what it brings or asks for, or take it away if nothing here does.',
      },
    ])
  })

  it('is quiet where something in here is joined to the stand-in, whichever way the line runs and whatever that something is', () => {
    // A line out of the edge, into the program.
    expect(findings(model([loop(), atTheEdge('requests')], [edge('requests', 'loop')]))).toEqual([])
    // A line the program sends out to it.
    expect(findings(model([loop(), atTheEdge('ledger')], [edge('loop', 'ledger', { interaction: 'sends' })]))).toEqual([])
    // Joined to a queue that is in this diagram and stands for itself.
    expect(findings(model([loop(), atTheEdge('requests'), node('bus', 'queue')], [edge('requests', 'bus')]))).toEqual([])
    // A line that depends on it is a join too.
    expect(findings(model([loop(), atTheEdge('gate'), node('flow', 'component')], [edge('gate', 'flow', { interaction: 'depends' })]))).toEqual([])
  })

  it('is not asked until the diagram has a component, so a diagram just begun is not asked', () => {
    expect(findings(model([atTheEdge('requests'), atTheEdge('ledger')], []))).toEqual([])
    expect(findings(model([atTheEdge('requests'), node('git', 'adapter'), node('world', 'domainModel')], [edge('git', 'world')]))).toEqual([])
    // The same with a component among them: asked.
    expect(findings(model([atTheEdge('requests'), loop(), node('git', 'adapter'), node('world', 'domainModel')], [edge('git', 'world')]))).toHaveLength(1)
  })

  it('is asked of a stand-in, and not of a block that stands for itself', () => {
    const outside = model([loop(), node('api', 'externalSystem')], [])

    expect(findings(outside)).toEqual([])
    expect(findings(model([loop(), { ...node('api', 'externalSystem'), standIn: true }], []))).toHaveLength(1)
  })

  it('asks of each stand-in that nothing is joined to, and not of one joined only to another', () => {
    const nodes: ModelNode[] = [loop(), atTheEdge('requests'), atTheEdge('ledger'), atTheEdge('model')]
    const found = findings(model(nodes, [edge('model', 'requests'), edge('requests', 'model')]))

    expect(found.map((f) => [f.targetId, f.why.split(' ')[0]])).toEqual([
      ['requests', 'requests'],
      ['ledger', 'ledger'],
      ['model', 'model'],
    ])
  })

  it('is asked by this rule and not by the core pack, which leaves a stand-in alone', () => {
    // A single-replica database would be asked what happens if it is lost; as a stand-in it is asked nothing there.
    const drawn = model([loop(), atTheEdge('db', 'database'), node('files', 'database')], [edge('loop', 'files')])

    expect(findings(drawn).map((f) => f.targetId)).toEqual(['db'])
    expect(runRules(drawn, packs).filter((f) => f.packId === core.id).map((f) => f.targetId)).not.toContain('db')
  })
})
