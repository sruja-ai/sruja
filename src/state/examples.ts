import { EXAMPLE_NAME, exampleModel } from '../io/example.ts'
import { UNTITLED_DIAGRAM } from '../io/storage.ts'
import { examplesOf } from '../packs/resolve.ts'
import { packRegistry } from '../packs/registry.ts'
import { core } from '../packs/core/manifest.ts'
import type { Offered } from '../packs/resolve.ts'
import type { Example, PackManifest } from '../packs/types.ts'
import { useDiagrams } from './diagrams.ts'
import { useDiagram } from './store.ts'
import { useUi } from './ui.ts'

/*
 * The example diagrams: a way in for someone new, and something to show. They are listed wherever
 * a diagram is started from. One opens in place of an empty, unnamed diagram, or as a new diagram
 * beside the rest.
 */

/** An example with the name of the pack it comes from. */
export type Sample = Offered<Example & { packName: string }>

const namedBy = (packs: readonly PackManifest[]) => (packId: string) => packs.find((pack) => pack.id === packId)?.name ?? packId

/** The example that is always there: a small order-processing system, drawn with the packs that are on. */
function ordersExample(packs: readonly PackManifest[]): Sample {
  return {
    id: 'orders',
    packId: core.id,
    packName: 'Core building blocks',
    name: EXAMPLE_NAME,
    description: 'A small order-processing system: a few questions worth answering, and some places where the design already has an answer.',
    model: exampleModel(packs),
  }
}

/** The examples for a set of packs: the core one, then the sample of each pack that has one. */
export function examplesFor(packs: readonly PackManifest[]): Sample[] {
  const nameOf = namedBy(packs)
  return [ordersExample([core]), ...examplesOf(packs).map(({ packId, ...example }) => ({ ...example, packId, packName: nameOf(packId) }))]
}

let asked: Promise<Sample[]> | undefined

/**
 * Every example that can be opened here: the core one, then the sample of each bundled pack in
 * turn, whether or not that pack is switched on. The bundled packs are loaded the first time this
 * is asked for, and never as part of the first page load.
 */
export function bundledExamples(): Promise<Sample[]> {
  asked ??= (async () => {
    await packRegistry.whenLoaded()
    const packs = (await packRegistry.list()).flatMap((entry) => (entry.pack ? [entry.pack] : []))
    return examplesFor([core, ...packs.filter((pack) => pack.id !== core.id)])
  })()
  return asked
}

/**
 * Opens an example. An empty diagram that was never named has nothing in it to keep, so the
 * example takes its place and its name. Any other diagram is left as it is, and the example
 * opens as a new diagram beside it, with the packs it was drawn with switched on for it alone.
 * One from a challenge opens on its Challenge tab; any other opens on the review.
 */
export async function openExample(sample: Sample): Promise<'in place' | 'new'> {
  const diagram = useDiagram.getState()
  const diagrams = useDiagrams.getState()

  if (diagram.model.nodes.length === 0 && diagram.model.edges.length === 0 && diagrams.name === UNTITLED_DIAGRAM) {
    await diagram.replace(sample.model)
    // Another diagram's contents go on screen: what was said about the empty one goes with it, and so are the review lists.
    useUi.getState().clearToasts()
    useUi.getState().setReviewOpen([])
    useUi.getState().select({})
    useUi.getState().setTab(sample.model.challenge ? 'challenge' : 'review')
    diagrams.rename(sample.name)
    return 'in place'
  }

  await diagrams.importModel(sample.model, sample.name)
  useUi.getState().setTab(sample.model.challenge ? 'challenge' : 'review')
  useUi.getState().toast('success', `Opened "${sample.name}" as a new diagram.`)
  return 'new'
}
