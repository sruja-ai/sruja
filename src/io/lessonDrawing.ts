import lessons from '../../site/examples/lessons.json'

/** Build a normal diagram from the same ordered messages the visitor stepped through on the web. */
export function lessonDrawing(slug: string): string | null {
  const lesson = lessons.find(item => item.slug === slug)
  if (!lesson) return null
  const types = new Map(lesson.nodes.map(node => [node.id, node.type]))
  const nodes = lesson.nodes.map(({ id, name, type, note }) => ({ id, name, type, notes: note, props: {} }))
  const layout = Object.fromEntries(lesson.nodes.map(({ id, row, col }) => [
    id, { x: 40 + col * 344, y: 40 + row * 232, w: 208, h: 88 },
  ]))
  const edges = lesson.steps.map(({ from, to, label }, index) => {
    const sends = types.get(to) === 'queue'
    const takes = types.get(from) === 'queue'
    const props = sends || takes
      ? { call: 'async', interaction: sends ? 'sends' : 'takes' }
      : { call: 'sync' }
    return { id: `e${index + 1}`, from, to, label, props }
  })
  const steps = lesson.steps.map(({ caption }, index) => ({
    id: `step${index + 1}`, type: 'message', edge: edges[index]!.id, caption,
  }))
  return JSON.stringify({
    version: 1, nodes, edges, layout, dismissed: [], packs: [{ id: 'core', version: '1.0.0' }],
    flows: [{ id: slug, name: lesson.title, steps }],
  })
}
