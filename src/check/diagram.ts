import { blockSummary } from '../model/summary.ts'
import { core } from '../packs/core/manifest.ts'
import { sizeFor } from '../model/blockText.ts'
import { tidyDiagram } from '../model/tidy.ts'
import type { Model } from '../model/types.ts'
import { architectureIssues, finding } from './finding.ts'

export async function deploymentDiagram(model: Model, portrait: boolean) {
  const issues = architectureIssues(model)
  const nodes = model.nodes.map(node => {
    const notes = issues.filter(issue => issue.id === node.id).map(issue => issue.detail)
    for (const edge of model.edges.filter(edge => edge.from === node.id)) {
      const dependency = model.nodes.find(n => n.id === edge.to)!
      const check = finding([edge.label!], [node.name, dependency.name])
      notes.push(check.why + ' ' + check.next)
    }
    return notes.length ? { ...node, notes: notes.join('\n\n') } : node
  })
  // Give the layout engine the same summary the editor measures on first paint.
  const layout = Object.fromEntries(nodes.map(node => {
    const summary = blockSummary([core], node.type, node.props, node.evidence)
    return [node.id, { ...model.layout[node.id]!, ...sizeFor(node.name, summary) }]
  }))
  const diagram = { ...model, nodes, layout }
  try {
    const tidy = await tidyDiagram(diagram, portrait ? 'down' : 'right')
    // Leave room for the evidence labels between columns.
    if (!portrait) {
      for (const box of Object.values(tidy.layout)) box.x = Math.round(box.x * 1.35)
    }
    return tidy
  } catch {
    // The optional layout chunk can be unavailable offline. Keep the importer's grid.
    return diagram
  }
}
