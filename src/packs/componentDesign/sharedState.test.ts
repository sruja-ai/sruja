import { describe, expect, it } from 'vitest'
import { runRules } from '../../rules/engine.ts'
import { edge, model, node } from '../../testing/fixtures.ts'
import { core } from '../core/manifest.ts'
import { manifest } from './manifest.ts'

const packs = [core, manifest]
const rule = 'cd-shared-state'
const findings = (m: ReturnType<typeof model>) => runRules(m, packs).filter((f) => f.ruleId === rule)
const component = (id: string) => node(id, 'component')
const state = () => node('draft', 'inMemoryState')
const toState = (from: string, interaction: string, id = `${from}->draft`) => edge(from, 'draft', { interaction }, id)
const WHY = 'Each writes what the program holds in memory, so one can write over what the other has just written, and each may see it half changed by the other.'

describe(rule, () => {
  it('asks of in-memory state that two components write what happens when both write it at once', () => {
    expect(findings(model([component('editor'), component('sync'), state()], [toState('editor', 'read-write'), toState('sync', 'writes')]))).toEqual([
      {
        ruleId: rule,
        packId: manifest.id,
        severity: 'warn',
        targetId: 'draft',
        question: 'What happens when both write this state at once?',
        why: `draft is written by editor and sync. ${WHY}`,
        suggestion: 'Let one component be the only one that writes it, and the others ask that one, or keep it in a store outside the program.',
      },
    ])
  })

  it('is quiet with one writer, whatever way it writes, and with readers only', () => {
    expect(findings(model([component('editor'), state()], [toState('editor', 'writes')]))).toEqual([])
    expect(findings(model([component('editor'), state()], [toState('editor', 'read-write')]))).toEqual([])
    expect(findings(model([component('a'), component('b'), state()], [toState('a', 'read-write'), toState('b', 'reads')]))).toEqual([])
    // Three readers: nobody writes.
    expect(findings(model([component('a'), component('b'), component('c'), state()], [toState('a', 'reads'), toState('b', 'reads'), toState('c', 'depends')]))).toEqual([])
  })

  it('counts each component once, however many lines it has to the state, and lists those that write', () => {
    const three = [toState('editor', 'read-write'), toState('sync', 'writes'), toState('sync', 'writes', 'again'), toState('history', 'read-write'), toState('viewer', 'reads')]

    expect(findings(model([component('editor'), component('sync'), component('history'), component('viewer'), state()], three)).map((f) => f.why)).toEqual([`draft is written by editor, sync and history. ${WHY}`])
  })

  it('is asked of in-memory state, and of no other block of the program', () => {
    for (const type of ['interface', 'domainModel']) {
      const other = node('world', type)
      const lines = [edge('a', 'world', { interaction: 'writes' }), edge('b', 'world', { interaction: 'writes' })]
      expect(findings(model([component('a'), component('b'), other], lines)), type).toEqual([])
    }
  })

  it('counts components, and not an adapter that writes the state', () => {
    expect(findings(model([component('loop'), node('git', 'adapter'), state()], [toState('loop', 'writes'), toState('git', 'writes')]))).toEqual([])
  })

  it('asks nothing of the core pack about the same lines, which are inside one process', () => {
    expect(runRules(model([component('editor'), component('sync'), state()], [toState('editor', 'read-write'), toState('sync', 'writes')]), packs).filter((f) => f.packId === core.id)).toEqual([])
  })
})
