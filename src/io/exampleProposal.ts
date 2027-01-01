import type { Layout, Model } from '../model/types.ts'
import { sameDiagram } from '../state/history.ts'
import type { AgentSuggestion } from './agentSuggestion.ts'
import { drawingText } from './drawings.ts'
import { importDiagram } from './importExport.ts'
import { draftRevision } from './proposedChange.ts'

/*
 * The one proposal that needs no revision: the reroute of the shipped "Reporting reroute" example,
 * offered only while the open drawing is that example exactly as it shipped. It lets the whole
 * flow, from the conflict marker to Accept, run with no agent and the network off.
 */

/** The name of the example's file under `docs/examples/`, which is what a link names it by. */
export const REPORTING_REROUTE_EXAMPLE = 'reporting-reroute'

/** The reroute of the example as an agent would hand it over, without the revision of the drawing it was written against. */
export const reportingRerouteProposal: Omit<AgentSuggestion, 'baseRevision'> = {
  reason: 'Reports can lag. Reporting must tolerate duplicate events. The event payload still needs a data review.',
  source: { file: 'docs/examples/reporting-reroute.json' },
  patch: {
    patchVersion: 1,
    operations: [
      { target: 'connection', op: 'remove', id: 'e-reporting-reads' },
      { target: 'block', op: 'add', value: { id: 'q-payments', type: 'queue', name: 'Payment events' } },
      { target: 'connection', op: 'add', value: { id: 'e-publish', from: 'svc-payments', to: 'q-payments', props: { interaction: 'sends', retries: 2 } } },
      { target: 'connection', op: 'add', value: { id: 'e-consume', from: 'q-payments', to: 'svc-reporting', props: { interaction: 'takes' } } },
    ],
  },
}

/** The shipped example as the app reads it from its file. Throws with the first problem when it does not read. */
export async function loadReportingReroute(): Promise<Model> {
  const read = await importDiagram((await drawingText(REPORTING_REROUTE_EXAMPLE)) ?? '')
  if (!read.ok) throw new Error(read.errors[0])
  return read.model
}

/** A drawing as the example is compared: every block's place and nothing of its size. Not a `Model`, since `Layout` requires a size. */
type Placed = Omit<Model, 'layout'> & { layout: Record<string, Pick<Layout, 'x' | 'y'>> }

/**
 * The drawing without the sizes the browser measures into `layout` as it draws: `useHeightFollow` settles a block at
 * the height its words need, and a resize writes both sizes, where the file ships its own. A block's place is kept,
 * since moving one is an edit. Everything else is left as it is.
 */
function withoutMeasuredSizes(model: Model): Placed {
  return { ...model, layout: Object.fromEntries(Object.entries(model.layout).map(([id, { x, y }]) => [id, { x, y }])) }
}

/** Whether `model` is the shipped example whole, with nothing of it edited, moved or added since it loaded. Sizes the browser measured into the layout do not count. */
export async function isReportingRerouteExample(model: Model): Promise<boolean> {
  return sameDiagram(withoutMeasuredSizes(model), withoutMeasuredSizes(await loadReportingReroute()))
}

/** The example proposal bound to the revision of `live`, when `live` is the untouched shipped example; otherwise null. */
export async function exampleProposalFor(live: Model): Promise<AgentSuggestion | null> {
  if (!(await isReportingRerouteExample(live))) return null
  return { ...reportingRerouteProposal, baseRevision: await draftRevision(live) }
}
