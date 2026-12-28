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
  const edges: { id: string; from: string; to: string; label: string; props: Record<string, string> }[] = []
  const steps = lesson.steps.map(({ from, to, label, caption, kind }, index) => {
    const id = `step${index + 1}`
    // A reply travels back along the request. A retry or replay uses the same connection again.
    if (kind === 'response' || kind === 'repeat') {
      const [start, end] = kind === 'response' ? [to, from] : [from, to]
      const original = edges.findLast(edge => edge.from === start && edge.to === end)
      if (!original) throw new Error(`Missing connection for ${slug} ${id}`)
      return { id, type: kind === 'response' ? 'response' : 'message', edge: original.id, caption }
    }
    const sends = types.get(to) === 'queue' || kind === 'async'
    const takes = types.get(from) === 'queue'
    const props: Record<string, string> = sends || takes
      ? { call: 'async', interaction: sends ? 'sends' : 'takes' }
      : { call: 'sync' }
    const edge = `e${index + 1}`
    edges.push({ id: edge, from, to, label, props })
    return { id, type: 'message', edge, caption }
  })
  return JSON.stringify({
    version: 1, nodes, edges, layout, dismissed: [], packs: [{ id: 'core', version: '1.0.0' }],
    flows: [{ id: slug, name: lesson.title, steps }],
  })
}
