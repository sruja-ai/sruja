import { describe, expect, it } from 'vitest'
import type { ModelNode } from '../../model/types.ts'
import { runRules } from '../../rules/engine.ts'
import { edge, model, node } from '../../testing/fixtures.ts'
import { core } from '../core/manifest.ts'
import { manifest } from './manifest.ts'

const packs = [core, manifest]
const rule = 'cd-going-out'
const findings = (m: ReturnType<typeof model>) => runRules(m, packs).filter((f) => f.ruleId === rule)
const component = (id: string) => node(id, 'component')
const WHY = 'What a program needs on the way out, such as a time to wait, a retry and what to do when no answer comes, is kept in one place by an adapter. A part that goes out by itself has to keep it too, and some of it is left out.'

describe(rule, () => {
  it('asks, as something to know, of a component that has a line of its own to something outside the program', () => {
    expect(findings(model([component('ui'), node('files', 'fileStore')], [edge('ui', 'files')]))).toEqual([
      {
        ruleId: rule,
        packId: manifest.id,
        severity: 'info',
        targetId: 'ui',
        question: 'What does going out from here leave out?',
        why: `ui goes out to files itself. ${WHY}`,
        suggestion: 'Reach it through an adapter, so that what going out needs is decided in one place.',
      },
    ])
  })

  it('is quiet where the line to the outside starts from an adapter, and where a component reaches only the program', () => {
    const through = model([component('loop'), node('files', 'adapter'), node('tree', 'fileStore')], [edge('loop', 'files', { interaction: 'depends' }), edge('files', 'tree')])
    expect(findings(through)).toEqual([])
    const inside = model([component('loop'), node('gate', 'interface'), node('world', 'domainModel'), node('cache', 'inMemoryState')], [edge('loop', 'gate', { interaction: 'implements' }), edge('loop', 'world', { interaction: 'depends' }), edge('loop', 'cache', { interaction: 'read-write' })])
    expect(findings(inside)).toEqual([])
  })

  it('counts any line of the component to the outside, one that sends or streams too', () => {
    expect(findings(model([component('ui'), node('bus', 'queue')], [edge('ui', 'bus', { interaction: 'sends' })]))).toHaveLength(1)
    expect(findings(model([component('ui'), node('user', 'user')], [edge('user', 'ui', { interaction: 'stream' })]))).toEqual([])
  })

  it('does not count a job or a stand-in as outside, since a job can be work inside the same program', () => {
    const work = model([component('loop'), node('nightly', 'job')], [edge('loop', 'nightly', { interaction: 'sends' })])
    expect(findings(work)).toEqual([])
    const atTheEdge = model([component('ui'), { ...node('model', 'externalSystem'), standIn: true }], [edge('ui', 'model')])
    expect(findings(atTheEdge)).toEqual([])
    // The same two without the mark of a stand-in: outside.
    expect(findings(model([component('ui'), node('model', 'externalSystem')], [edge('ui', 'model')]))).toHaveLength(1)
  })

  it('asks each component that goes out once, and the reason lists where it goes', () => {
    const outside: ModelNode[] = [node('db', 'database'), node('bus', 'queue'), node('api', 'externalSystem')]
    const lines = [edge('ui', 'db'), edge('ui', 'bus', { interaction: 'sends' }), edge('ui', 'bus', { interaction: 'sends' }, 'again'), edge('tools', 'api')]
    const found = findings(model([component('ui'), component('tools'), ...outside], lines))

    expect(found.map((f) => [f.targetId, f.why])).toEqual([
      ['ui', `ui goes out to db and bus itself. ${WHY}`],
      ['tools', `tools goes out to api itself. ${WHY}`],
    ])
  })

  it('is asked of a component, and not of the other blocks of the program', () => {
    for (const type of ['interface', 'adapter', 'domainModel', 'inMemoryState']) {
      expect(findings(model([node('part', type), node('db', 'database')], [edge('part', 'db')])), type).toEqual([])
    }
  })

  it('leaves the store outside to the core pack, and the core pack asks nothing of the component', () => {
    const asked = runRules(model([component('ui'), node('db', 'database')], [edge('ui', 'db')]), packs)

    expect(asked.filter((f) => f.packId === core.id && f.targetId === 'ui')).toEqual([])
    expect(asked.filter((f) => f.ruleId === rule).map((f) => f.targetId)).toEqual(['ui'])
  })
})
