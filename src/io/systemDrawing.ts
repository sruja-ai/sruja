import systems from '../../site/examples/systems.json'

/** Each row of the web map is a named group in the editor, with coordinates relative to its frame. */
export function systemDrawing(id: string): string | null {
  const changed = id.endsWith('-changed')
  const key = id.replace(/-changed$/, '')
  const system = systems.find(item => key.startsWith(`system-${item.slug}-`))
  if (!system) return null
  const { nodes, edges, flows, groups, experiment } = structuredClone(system)
  const first = flows.find(flow => key === `system-${system.slug}-${flow.id}`)
  if (!first) return null
  if (changed) {
    const target = [...nodes, ...edges].find(item => item.id === experiment.target)
    if (!target) throw new Error('Unknown experiment target')
    Object.assign(target.props, { [experiment.property]: experiment.after })
    const ending = flows.find(flow => flow.id === experiment.story)?.steps.at(-1)
    if (!ending) throw new Error('Missing experiment outcome')
    ending.caption = experiment.alternative
  }

  const layout: Record<string, { x: number; y: number; w: number; h: number }> = {}
  const frames = groups.map((name, index) => {
    const frame = `lane-${index}`
    layout[frame] = { x: 40, y: 40 + index * 264, w: 1370, h: 190 }
    return { id: frame, type: 'group', name, props: { kind: 'zone' } }
  })
  const blocks = nodes.map((node, index) => {
    layout[node.id] = { x: 45 + (index % 4) * 350, y: 60, w: 230, h: 84 }
    return { ...node, parent: frames[Math.floor(index / 4)]!.id }
  })
  return JSON.stringify({
    version: 1, nodes: [...frames, ...blocks], edges, layout, dismissed: [],
    packs: [{ id: 'core', version: '1.0.0' }],
    flows: [first, ...flows.filter(flow => flow !== first)],
  })
}
