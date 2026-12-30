import { expect, it } from 'vitest'
import systems from '../../site/examples/systems.json'
import { overlapsOf } from '../model/overlaps.ts'
import { askedBy } from '../testing/fixtures.ts'
import { drawingText } from './drawings.ts'
import { importDiagram } from './importExport.ts'

async function open(key: string) {
  const result = await importDiagram((await drawingText(key)) ?? '')
  if (!result.ok) throw new Error(result.errors.join(', '))
  expect(result.warnings).toEqual([])
  return result.model
}

for (const system of systems) {
  const { slug, flows, experiment } = system
  it.each(flows)(`opens ${slug} at $name with the website's steps and groups`, async flow => {
    const drawing = await open(`system-${slug}-${flow.id}`)
    expect(overlapsOf(drawing)).toEqual([])
    expect(drawing.flows?.[0]).toMatchObject(flow)
    expect(drawing.flows).toHaveLength(flows.length)
    expect(drawing.nodes.filter(node => node.parent)).toHaveLength(16)
    expect(askedBy('core-call-loop', drawing)).toEqual([])
    expect(drawing.edges.map(e => e.id)).toEqual(system.edges.map(e => e.id))
  })

  it(`changes the ${slug} design setting and outcome and settles its review question`, async () => {
    const key = `system-${slug}-${flows[0]!.id}`
    const after = await open(key + '-changed')
    const before = await open(key)
    const { rule, target, property, question } = experiment
    expect(askedBy(rule, before)).toEqual(expect.arrayContaining([expect.objectContaining({ targetId: target, question })]))
    expect(askedBy(rule, after).map(item => item.targetId)).not.toContain(target)
    const subject = [...before.nodes, ...before.edges].find(item => item.id === target)!
    expect(subject.props[property]).toBe(experiment.before)
    subject.props[property] = experiment.after
    const ending = before.flows!.find(flow => flow.id === experiment.story)!.steps.at(-1)!
    expect(ending.caption).not.toBe(experiment.alternative)
    ending.caption = experiment.alternative
    expect(after).toEqual(before)
  })
}
