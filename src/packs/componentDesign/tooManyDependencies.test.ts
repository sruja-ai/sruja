import { describe, expect, it } from 'vitest'
import type { ModelNode, Props } from '../../model/types.ts'
import { runRules } from '../../rules/engine.ts'
import { edge, model, node } from '../../testing/fixtures.ts'
import { core } from '../core/manifest.ts'
import { manifest } from './manifest.ts'

const packs = [core, manifest]
const rule = 'cd-too-many-dependencies'
const findings = (m: ReturnType<typeof model>) => runRules(m, packs).filter((f) => f.ruleId === rule)
const things = (count: number) => Array.from({ length: count }, (_, at) => node(`thing ${at + 1}`, 'component'))
/** `count` things, each joined from the component by a line that says `word`. */
const depending = (count: number, word = 'depends') => {
  const targets = things(count)
  return model([node('loop', 'component'), ...targets], targets.map((target, at) => edge('loop', target.id, { interaction: word }, `line ${at}`)))
}
/** The same things, each joined from the component by a line with the properties given for its number. */
const joined = (count: number, words: readonly (string | Props)[]) => {
  const targets = things(count)
  return model(
    [node('loop', 'component'), ...targets],
    targets.map((target, at) => edge('loop', target.id, typeof words[at] === 'string' ? { interaction: words[at] as string } : (words[at] as Props), `line ${at}`)),
  )
}
const WHY = 'Each is one it has to know about: a change in any of them can reach it, and it cannot be understood or tested without them all.'

describe(rule, () => {
  it('asks of a component that depends on eight things what takes some of them off it, and lists what it depends on', () => {
    expect(findings(depending(8))).toEqual([
      {
        ruleId: rule,
        packId: manifest.id,
        severity: 'warn',
        targetId: 'loop',
        question: 'What takes some of these off this component?',
        why: `loop depends on 8 things: thing 1, thing 2, thing 3, thing 4, thing 5, thing 6, thing 7 and thing 8. ${WHY}`,
        suggestion: 'Move what a few of these are for into a part of its own, and let this one depend on that part, so that it depends on seven things at most.',
      },
    ])
  })

  it('is quiet at seven, which is the most one component may depend on', () => {
    expect(findings(depending(7))).toEqual([])
    expect(findings(model([node('loop', 'component')], []))).toEqual([])
  })

  it('counts each thing once, however many lines go to it', () => {
    // Nine lines to seven things.
    const twice = [edge('loop', 'thing 1', { interaction: 'call' }, 'again'), edge('loop', 'thing 2', { interaction: 'reads' }, 'and again')]
    expect(findings({ ...depending(7), edges: [...depending(7).edges, ...twice] })).toEqual([])

    // Ten lines to eight things.
    expect(findings({ ...depending(8), edges: [...depending(8).edges, ...twice] })).toHaveLength(1)
  })

  it("counts a component's own lines, and not the lines that come to it", () => {
    const targets = things(9)

    expect(findings(model([node('loop', 'component'), ...targets], targets.map((target, at) => edge(target.id, 'loop', { interaction: 'depends' }, `line ${at}`))))).toEqual([])
  })

  it('counts a line of any word that is a dependency, and not one that sends or streams', () => {
    const words = ['depends', 'call', 'implements', 'reads', 'writes', 'read-write']
    // Six things by six kinds of line, and two more that are only sent or streamed to: six things.
    expect(findings(joined(8, [...words, 'sends', 'stream']))).toEqual([])

    // The same eight, the last two now lines that write and depend: eight things.
    expect(findings(joined(8, [...words, 'writes', 'depends']))).toHaveLength(1)
  })

  it('counts a thing outside the program, and not a line the component has to itself', () => {
    const targets: ModelNode[] = [...things(6), node('db', 'database'), node('other', 'externalSystem')]
    const lines = targets.map((target, at) => edge('loop', target.id, at < 6 ? { interaction: 'depends' } : {}, `line ${at}`))

    expect(findings(model([node('loop', 'component'), ...targets], lines)).map((f) => f.why)).toEqual([`loop depends on 8 things: thing 1, thing 2, thing 3, thing 4, thing 5, thing 6, db and other. ${WHY}`])

    // Seven things, and a line from the component to itself: still seven.
    expect(findings({ ...depending(7), edges: [...depending(7).edges, edge('loop', 'loop', { interaction: 'depends' }, 'self')] })).toEqual([])
  })

  it('is asked of a component, and not of the other blocks of the program', () => {
    const targets = things(9)
    const lines = targets.map((target, at) => edge('gateway', target.id, { interaction: 'depends' }, `line ${at}`))

    for (const type of ['interface', 'adapter', 'domainModel', 'inMemoryState']) expect(findings(model([node('gateway', type), ...targets], lines)), type).toEqual([])
  })

  it('asks nothing of the core pack about the same lines, which are inside one process', () => {
    expect(runRules(depending(8), packs).filter((f) => f.packId === core.id)).toEqual([])
  })
})
