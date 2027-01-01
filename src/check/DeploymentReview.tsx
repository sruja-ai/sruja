import { useReactFlow } from '@xyflow/react'
import { showOnCanvas } from '../panels/findingActions.ts'
import { useDiagram } from '../state/store.ts'
import type { Analysis } from './analyze.ts'
import type { finding } from './finding.ts'

type Target = Analysis['targets'][number]
export type DeploymentResult = {
  target: Pick<Target, 'id' | 'name'>
  steps: Target['paths'][number]['steps']
  labels: string[]
  result?: ReturnType<typeof finding>
}

/** Keep the selected file result separate from rules that rerun as the drawing changes. */
export function DeploymentReview({ target, steps, labels, result }: DeploymentResult) {
  const flow = useReactFlow()
  const model = useDiagram(state => state.model)
  const edge = steps.at(-2)?.edgeId
  const current = model.nodes.some(n => n.id === target.id && n.name === target.name) &&
    steps.slice(0, -1).every((step, i) =>
      model.nodes.some(n => n.id === step.blockId && n.name === step.name) &&
      model.edges.some(e => e.id === step.edgeId && e.from === step.blockId && e.to === steps[i + 1]?.blockId && e.label === labels[i]))
  if (!current || (!edge && model.edges.some(e => e.to === target.id))) {
    // The finding was made from a file. Once the drawing no longer shows the path it was found on, it is not the
    // file's finding any more: it goes, and says so, rather than vanishing without a word.
    return <p className="panel-hint" role="status">The Architecture Check finding no longer matches this drawing: it changed since the file was read.</p>
  }

  return <section className="deployment-review" aria-label="Architecture Check">
    <small>Architecture Check · File evidence at import</small>
    <h2>{result ? result.title : 'No dependent found in this file'}</h2>
    {result ? <>
      <strong>{steps.map(step => step.name).join(' → ')} · <code>{labels.at(-1)}</code></strong>
      <p>{result.why}</p>
      <p><strong>Next check</strong> {result.next}</p>
    </> : <p>Check other deployments for clients of {target.name} before making a change.</p>}
    <button className="button" type="button" onClick={event => showOnCanvas(edge ?? target.id, event.detail > 0, flow, model)}>Show on diagram</button>
  </section>
}
