import { previewDrawing } from './previewDrawing.ts'
import { ReactFlowProvider } from '@xyflow/react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { loadReportingReroute, reportingRerouteProposal } from '../io/exampleProposal.ts'
import { applyPatch } from '../io/proposal.ts'
import { placeAdditions } from '../io/proposalPlacement.ts'
import type { Model } from '../model/types.ts'
import { core } from '../packs/core/manifest.ts'
import type { PackManifest } from '../packs/types.ts'
import { useProposalPreview } from '../state/proposalPreview.ts'
import { previewDelta } from './previewDelta.ts'
import type { PreviewDelta } from './previewDelta.ts'
import { routesOf } from './routing.ts'
import { toFlowEdges, toFlowNodes } from './toFlow.ts'
import { usePreviewedFlow } from './usePreviewedFlow.ts'

// The hook is read once, the way a server draws a page, so each store is read as it is now (testing/drawnOnce.ts).
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))

const NONE: ReadonlySet<string> = new Set()
const packs: readonly PackManifest[] = [core]
let base: Model
let delta: PreviewDelta
let checked: Model

beforeAll(async () => {
  base = await loadReportingReroute()
  checked = placeAdditions(base, applyPatch(base, reportingRerouteProposal.patch))
  delta = previewDelta(base, checked)
})

beforeEach(() => useProposalPreview.getState().clear())

/** The diagram as the canvas draws it, with nothing picked out and no words gathered yet. */
const drawn = () => ({ nodes: toFlowNodes(base, NONE, [], {}, packs), edges: toFlowEdges(base, NONE, {}, routesOf(base, NONE, packs)), words: [] })

/** What the hook returns on one render. Nothing is drawn; the probe only calls it. */
function capture() {
  let result: ReturnType<typeof usePreviewedFlow> | undefined
  function Probe() {
    result = usePreviewedFlow(drawn(), base, packs)
    return null
  }
  renderToStaticMarkup(<ReactFlowProvider><Probe /></ReactFlowProvider>)
  return result!
}

describe('usePreviewedFlow', () => {
  it('returns the drawing as it is while nothing is previewed', () => {
    expect(capture()).toEqual(drawn())
  })

  it('lays a checked proposal over the drawing and gathers the words from the connections shown', () => {
    useProposalPreview.getState().show(previewDrawing(delta, checked))
    const flow = capture()
    expect(flow.nodes.length).toBeGreaterThan(drawn().nodes.length)
    expect(flow.edges.length).toBeGreaterThan(drawn().edges.length)
    expect(flow.words).toEqual(flow.edges.flatMap((edge) => edge.data?.route?.label ?? []))
  })

  it('returns to the drawing when a warning replaces a preview', () => {
    useProposalPreview.getState().show(previewDrawing(delta, checked))
    useProposalPreview.getState().warn('Cannot preview')
    expect(capture()).toEqual(drawn())
  })
})
