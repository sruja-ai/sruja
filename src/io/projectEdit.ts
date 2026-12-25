import { projectIdentifier, type ProjectDocument, type ProjectLink } from './projectLinks.ts'

export function plannedLink(source: ProjectDocument, diagram: string, block: string, target: ProjectDocument, diagramId: string): ProjectLink {
  if (!projectIdentifier(block)) throw new Error('Invalid project block ID. Remove blank or control characters.')
  const node = source.diagrams.get(diagram)?.model.nodes.find(item => item.id === block)
  if (!node || node.opens !== undefined) throw new Error('Select a block without a local link.')
  if (target.path === source.path) throw new Error('Choose another file.')
  const old = source.links.find(link => link.diagram === diagram && link.block === block)
  if (old && old.documentId !== target.documentId) throw new Error('Expected documentId ' + old.documentId + '. Choose the moved file.')
  if (!target.diagrams.has(diagramId) || (old && old.diagramId !== diagramId)) throw new Error('Choose the original diagram ID.')
  const from = source.path.split('/').slice(0, -1)
  const to = target.path.split('/')
  let common = 0
  while (common < from.length && common < to.length - 1 && from[common] === to[common]) common++
  const document = (common === from.length ? './' : '../'.repeat(from.length - common)) + to.slice(common).join('/')
  return { diagram, block, document, documentId: target.documentId, diagramId }
}

/** Only scan already validated JSON. Preserve unknown fields, precision and formatting outside the edit. */
export function reviseText(text: string, source: ProjectDocument, link: ProjectLink): string {
  const index = source.links.findIndex(old => old.diagram === link.diagram && old.block === link.block)
  let depth = 0
  let inLinks = false
  let seenLinks = false
  let item = 0
  let start = -1
  let end = -1
  let replacement = ''
  for (const token of text.matchAll(/"(?:[^"\\]|\\.)*"|[{}[\],]/g)) {
    const value = token[0]
    const pos = token.index
    if (value.startsWith('"')) {
      if (depth !== 1 && !(inLinks && depth === 3 && index === item)) continue
      const after = pos + value.length
      const colon = /\s*:\s*/y
      colon.lastIndex = after
      if (!colon.test(text)) continue
      const key = JSON.parse(value)
      if (depth === 1 && key === 'projectLinks') {
        if (seenLinks) throw new Error('Duplicate projectLinks fields. Repair the JSON first.')
        seenLinks = inLinks = true
      } else if (depth === 3 && key === 'document') {
        if (start >= 0) throw new Error('Duplicate document fields. Repair the JSON first.')
        start = colon.lastIndex
        const literal = /"(?:[^"\\]|\\.)*"/y
        literal.lastIndex = start
        if (!literal.test(text)) throw new Error('Invalid document path.')
        end = literal.lastIndex
        replacement = JSON.stringify(link.document)
      }
    } else if (value === '{' || value === '[') depth++
    else if (value === ',') {
      if (inLinks && depth === 2) item++
    } else {
      depth--
      if (inLinks && depth === 1) {
        inLinks = false
        if (index < 0) {
          start = end = pos
          replacement = (source.links.length ? ',' : '') + JSON.stringify(link)
        }
      } else if (!depth && !seenLinks && index < 0) {
        start = end = pos
        replacement = ',"projectLinks":[' + JSON.stringify(link) + ']'
      }
    }
  }
  if (start < 0) throw new Error('Could not locate the link. Choose the folder again.')
  return text.slice(0, start) + replacement + text.slice(end)
}
