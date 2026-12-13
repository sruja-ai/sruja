import { describe, expect, it } from 'vitest'
import type { Layer, ModelEdge, ModelNode } from '../../model/types.ts'
import { runRules } from '../../rules/engine.ts'
import { edge, model, node } from '../../testing/fixtures.ts'
import { core } from '../core/manifest.ts'
import { layers } from './starters.ts'
import { manifest } from './manifest.ts'

const packs = [core, manifest]
const rule = 'cd-layer-reaching-below'
/** A component in one of the diagram's layers, by the layer's id. */
const inLayer = (id: string, layer: string) => ({ ...node(id, 'component'), layer })
const line = (from: string, to: string, interaction = 'depends') => edge(from, to, { interaction })
/** A diagram with the pack on and layers of its own, by default the pack's four. */
const drawn = (nodes: ModelNode[], edges: ModelEdge[], own: readonly Layer[] = layers) => ({ ...model(nodes, edges), layers: [...own], packs: packs.map((pack) => ({ id: pack.id, version: pack.version })) })
const findings = (m: ReturnType<typeof drawn>) => runRules(m, packs).filter((f) => f.ruleId === rule)

describe(rule, () => {
  it('asks of a line from a layer to one that comes after it what the layer needs from the one below', () => {
    expect(findings(drawn([inLayer('ui', 'presentation'), inLayer('git', 'infrastructure')], [line('ui', 'git')]))).toEqual([
      {
        ruleId: rule,
        packId: manifest.id,
        severity: 'warn',
        targetId: 'ui->git',
        question: 'What does this layer need from the one below it?',
        why: 'The Presentation layer depends on the Infrastructure layer, which comes after it. What a layer needs from below is best said as an interface it offers, and carried out in the layer below: then that layer depends on this one, and not this one on it.',
        suggestion: 'Let the upper layer say what it needs as an interface, and put the adapter that carries it out in the lower layer, so that the line runs that way.',
      },
    ])
  })

  it('names the two layers of each line, so each pair of layers is asked once', () => {
    const found = findings(
      drawn(
        [inLayer('ui', 'presentation'), inLayer('flow', 'application'), inLayer('git', 'infrastructure'), inLayer('files', 'infrastructure')],
        [line('ui', 'git'), line('ui', 'files', 'call'), line('flow', 'git')],
      ),
    )

    expect(found.map((f) => f.targetId)).toEqual(['ui->git', 'ui->files', 'flow->git'])
    expect(found.map((f) => f.why.split('.')[0])).toEqual(['The Presentation layer depends on the Infrastructure layer, which comes after it', 'The Presentation layer depends on the Infrastructure layer, which comes after it', 'The Application layer depends on the Infrastructure layer, which comes after it'])
    // The same words for the same pair of layers, so the review shows them as one question about two lines.
    expect(found[0]!.why).toBe(found[1]!.why)
    expect(found[0]!.why).not.toBe(found[2]!.why)
  })

  it('is quiet where the line runs the other way or stays in one layer, and where a block is in no layer', () => {
    expect(findings(drawn([inLayer('git', 'infrastructure'), inLayer('flow', 'application')], [line('git', 'flow', 'implements')]))).toEqual([])
    expect(findings(drawn([inLayer('a', 'domain'), inLayer('b', 'domain')], [line('a', 'b')]))).toEqual([])
    // The line is a call, which is a dependency, and still no layer is reached from or to.
    expect(findings(drawn([inLayer('git', 'infrastructure'), node('nowhere', 'component')], [edge('nowhere', 'git')]))).toEqual([])
    expect(findings(drawn([inLayer('git', 'infrastructure'), node('nowhere', 'component')], [edge('git', 'nowhere')]))).toEqual([])
  })

  it('does not count a line that sends or streams', () => {
    expect(findings(drawn([inLayer('ui', 'presentation'), inLayer('git', 'infrastructure')], [line('ui', 'git', 'sends'), edge('ui', 'git', { interaction: 'stream' }, 'piped')]))).toEqual([])
  })

  it("goes by the diagram's own order of its layers, and not by where they come in the list", () => {
    const own: Layer[] = [
      { id: 'last', name: 'Last', order: 2, orientation: 'row' },
      { id: 'first', name: 'First', order: 0, orientation: 'row' },
    ]
    const first = inLayer('a', 'first')
    const last = inLayer('b', 'last')

    // Only the line from the first layer to the last is one reaching below it.
    const found = findings(drawn([first, last], [line('a', 'b'), line('b', 'a', 'call')], own))
    expect(found.map((f) => f.targetId)).toEqual(['a->b'])
    expect(found[0]!.why.startsWith('The First layer depends on the Last layer, which comes after it.')).toBe(true)
  })

  it('asks nothing of a diagram with no layers, or of one whose block names a layer it does not have', () => {
    expect(findings(drawn([inLayer('ui', 'presentation'), inLayer('git', 'infrastructure')], [line('ui', 'git')], []))).toEqual([])
  })

  it('asks nothing of the core pack about the same lines, which are inside one process', () => {
    const diagram = drawn([inLayer('ui', 'presentation'), inLayer('git', 'infrastructure')], [line('ui', 'git')])

    expect(runRules(diagram, packs).filter((f) => f.packId === core.id)).toEqual([])
  })
})
