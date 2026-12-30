import type { Model } from '../model/types.ts'
import type { OutlineInteractions } from '../model/fromOutline.ts'
import { loadDeployedReader } from '../io/deployed/loadReader.ts'
import { tidyDiagram } from '../model/tidy.ts'
import { ordersBundle } from '../io/example.ts'
import type { ExampleBundleEntry } from '../io/example.ts'
import { titleOf, drawingText } from '../io/drawings.ts'
import type { ExampleLink } from '../io/exampleLink.ts'
import { importDiagram } from '../io/importExport.ts'
import { isUntouchedSystem } from '../io/untouchedSystem.ts'
import { examplesOf } from '../packs/resolve.ts'
import { packRegistry } from '../packs/appRegistry.ts'
import { core } from '../packs/core/manifest.ts'
import type { Offered } from '../packs/resolve.ts'
import type { Example, PackManifest } from '../packs/types.ts'
import { hasDiagramLink } from './diagramLink.ts'
import { keptSave, localIdOf, useDiagrams } from './diagrams.ts'
import { useDiagram } from './store.ts'
import { useUi } from './ui.ts'
import { useWalkthrough } from './walkthrough.ts'
import { tellNotOpened, withInputWatched } from './watchForInput.ts'

/*
 * The example diagrams: a way in for someone new, and something to show. They are listed wherever
 * a diagram is started from. One opens in place of a blank, unnamed system, or as a new system
 * beside the rest.
 */

/** An example with the name of the pack it comes from. */
export type Sample = Offered<Example & { packName: string; others?: readonly ExampleBundleEntry[] }>

const namedBy = (packs: readonly PackManifest[]) => (packId: string) => packs.find((pack) => pack.id === packId)?.name ?? packId

/** The example that is always there: a two-level order-processing system, drawn with the packs that are on. */
function ordersExample(packs: readonly PackManifest[]): Sample {
  const bundle = ordersBundle(packs)
  return {
    id: bundle.id,
    packId: core.id,
    packName: core.name,
    name: bundle.name,
    description: 'A small order-processing system: a few questions worth answering, and some places where the design already has an answer.',
    model: bundle.model,
    others: bundle.others,
  }
}

/** The examples for a set of packs: the core one, then the sample of each pack that has one. */
export function examplesFor(packs: readonly PackManifest[]): Sample[] {
  const nameOf = namedBy(packs)
  return [ordersExample([core]), ...examplesOf(packs).map(({ packId, ...example }) => ({ ...example, packId, packName: nameOf(packId) }))]
}

let asked: Promise<Sample[]> | undefined

/**
 * The sample diagrams the bundled packs offer, said before any pack is loaded. The row of buttons on
 * an empty canvas is drawn from these, so it is there from the first paint and nothing on the canvas
 * moves when the packs arrive; the drawing itself is fetched when a button is pressed, as the packs
 * are. A test holds this list beside the packs as they really are.
 */
export const BUNDLED_SAMPLES: readonly { packId: string; id: string; name: string; description: string }[] = [
  {
    packId: 'aws',
    id: 'aws-orders',
    name: 'Orders on AWS',
    description: 'Elastic Load Balancing in front of Fargate, DynamoDB behind it, ElastiCache beside it, and an SQS queue to one side.',
  },
  {
    packId: 'azure',
    id: 'azure-orders',
    name: 'Orders on Azure',
    description: 'Azure Load Balancer in front of Container Apps, Cosmos DB behind it, Azure Cache for Redis beside it, and a Service Bus queue to one side.',
  },
  {
    packId: 'component-design',
    id: 'component-booking',
    name: 'Booking service, inside',
    description: 'The inside of one service in four layers, with a circle of dependencies and a layer reaching below it, each asked about.',
  },
  {
    packId: 'gcp-data-lake',
    id: 'gcp-data-lake',
    name: 'GCP data lake',
    description: 'Sources on the left, three zones in the middle, serving on the right, and governance across the top.',
  },
]

/**
 * Every example that can be opened here: the core one, then the sample of each bundled pack in
 * turn, whether or not that pack is switched on. The bundled packs are loaded the first time this
 * is asked for, and never as part of the first page load.
 */
let read: Sample[] | undefined

export function bundledExamples(): Promise<Sample[]> {
  asked ??= (async () => {
    await packRegistry.whenLoaded()
    const packs = (await packRegistry.list()).flatMap((entry) => (entry.pack ? [entry.pack] : []))
    read = examplesFor([core, ...packs.filter((pack) => pack.id !== core.id)])
    return read
  })()
  return asked
}

/** The examples when they have been read already, without waiting: nothing until then. */
export function bundledExamplesIfReady(): Sample[] | undefined {
  return read
}

/**
 * Whether a drawing opened now would take the place of the system on screen: a blank one that was never named, drawn
 * in, linked to a file or shared, so nothing in it is lost and no link with it. Read before anything is chosen as
 * well, to say where what is brought in will go.
 */
export function openInPlaceOfBlank(): boolean {
  const diagram = useDiagram.getState()
  const diagrams = useDiagrams.getState()
  return diagrams.file === null && !hasDiagramLink(diagrams.id) && isUntouchedSystem({ id: diagrams.id, name: diagrams.name, model: diagram.model }, keptSave())
}

/** Whether a diagram opened as a sample, for the walkthrough's offer: told by the diagram's id, never by reading its names. */
function noteOpenedSample(opened: 'in place' | 'new' | 'refused'): void {
  if (opened !== 'refused') useWalkthrough.getState().noteSample(useDiagrams.getState().id)
}

/**
 * Opens an example. A blank system that was never named has nothing in it to keep, so the
 * example takes its place and names it. Any other diagram is left as it is, and the example
 * opens as a new diagram beside it, with the packs it was drawn with switched on for it alone.
 * One from a challenge opens on its Challenge tab; other examples respect the review switch.
 * Once `isHeard` returns true it is refused, since text still in a field would be lost, and a toast says so.
 */
export async function openExample(sample: Pick<Sample, 'name' | 'model'> & { id?: string; others?: readonly ExampleBundleEntry[] }, isHeard: () => boolean = () => false): Promise<'in place' | 'new' | 'refused'> {
  const opened = await openOpened(sample, isHeard)
  noteOpenedSample(opened)
  return opened
}

/** Opens a drawing the way an example opens; a system described or deployed in words goes through here, so it is no sample. */
async function openOpened(sample: Pick<Sample, 'name' | 'model'> & { id?: string; others?: readonly ExampleBundleEntry[] }, isHeard: () => boolean = () => false): Promise<'in place' | 'new' | 'refused'> {
  const diagrams = useDiagrams.getState()
  const inPlace = openInPlaceOfBlank()

  const refuse = () => {
    if (isHeard()) tellNotOpened(`"${sample.name}"`)
    return 'refused' as const
  }
  if (inPlace || (sample.others && sample.others.length > 0)) {
    const ok = await diagrams.openBundle(
      [{ id: sample.id ?? 'main', name: sample.name, model: sample.model }, ...(sample.others ?? [])],
      { ...(inPlace ? { replaceId: diagrams.id } : {}), stale: isHeard },
    )
    if (!ok) return refuse()
    useUi.getState().setDefaultTab(Boolean(sample.model.challenge))
    if (!inPlace) useUi.getState().toast('success', `Opened "${sample.name}" as a new diagram.`, { dismissOnInspect: true })
    return inPlace ? 'in place' : 'new'
  }

  if (!(await diagrams.importModel(sample.model, sample.name, isHeard))) return refuse()
  useUi.getState().setDefaultTab(Boolean(sample.model.challenge))
  useUi.getState().toast('success', `Opened "${sample.name}" as a new diagram.`, { dismissOnInspect: true })
  return 'new'
}

/**
 * Draws the system described in words (story 1): an outline in, a tidied drawing out, opened the way
 * an example is — in place of an empty diagram that was never named, and beside the rest otherwise.
 * The kinds the person confirmed in the sheet are drawn as they said, where they said; the rest are
 * guessed. The drawing is called what the person named it, or "Described system" when nothing was
 * given: the first line of the outline is one thing of the system, not the system itself.
 */
export function openDescribed(outline: string, overrides: readonly string[] = [], name?: string, interactions?: OutlineInteractions): Promise<'in place' | 'new' | 'refused'> {
  return withInputWatched(async (isHeard) => {
    const { systemFromOutline } = await import('../model/fromOutline.ts')
    const built = systemFromOutline(outline, [core], overrides, interactions)
    if (!built.ok) throw new Error(built.trouble)
    const tidied = await tidyDiagram(built.model)
    return openOpened({ name: name?.trim() || 'Described system', model: tidied }, isHeard)
  })
}

/**
 * Draws the system a flowchart pasted in Mermaid's words says (story of 15 December): its boxes as
 * blocks of the kinds the words name, its arrows as connections, opened as a described system is.
 * What was confirmed in the sheet is drawn as it was said, where it was said.
 */
export function openDescribedMermaid(text: string, overrides: readonly string[] = [], name?: string): Promise<'in place' | 'new' | 'refused'> {
  return withInputWatched(async (isHeard) => {
    const { systemFromMermaid } = await import('../model/fromMermaid.ts')
    const built = systemFromMermaid(text, [core], overrides)
    if (!built.ok) throw new Error(built.trouble)
    const tidied = await tidyDiagram(built.model)
    return openOpened({ name: name?.trim() || 'Described system', model: tidied }, isHeard)
  })
}

/**
 * Draws a diagram from a deployed infrastructure file (`docker-compose.yml`, Kubernetes YAML/JSON,
 * or `terraform show -json`), laid out tidily and opened in place of an empty diagram or as a new one.
 */
export function openDescribedDeployed(text: string, filename = '', name?: string): Promise<'in place' | 'new' | 'refused'> {
  return withInputWatched(async (isHeard) => {
    const readDeployedFile = await loadDeployedReader()
    await packRegistry.whenLoaded()
    const packs = (await packRegistry.list()).flatMap((entry) => (entry.pack ? [entry.pack] : []))
    const read = readDeployedFile(text, filename, [core, ...packs.filter((p) => p.id !== core.id)])
    if (!read.ok) throw new Error(read.error)
    const tidied = await tidyDiagram(read.model)
    const stem = filename.replace(/\.[^.]+$/, '').trim()
    const opened = await openOpened({ name: name?.trim() || stem || 'Deployed system', model: tidied }, isHeard)
    if (opened === 'refused') return 'refused'
    // What the reader left out is said once the drawing is on screen: said earlier, the messages of the diagram gone before would take them.
    for (const warning of [...read.warnings, connectionsToCheck(read.model)]) useUi.getState().toast('info', warning)
    return opened
  })
}

/** Says that a deployed file may leave connections out, and that some of those drawn still need their meaning. */
function connectionsToCheck(model: Model): string {
  const unspecified = model.edges.some((edge) => edge.props.interaction === 'unspecified')
  return `This file may not list every connection. Add any that are missing${unspecified ? ', and say what the unspecified ones do' : ''}.`
}

/** What came of a link to an example. */
export type LinkOpened = 'in place' | 'new' | 'not known' | 'kept' | 'refused'

/**
 * Opens the example a link names: one of the app's examples by its id, or a drawing shipped in `examples/` by the name of
 * its file. It opens as any example does, beside the diagrams kept here or in place of an empty one that was never named,
 * so nothing of the person's own is written over.
 *
 * Where this browser keeps nothing, the diagram on screen lives in memory alone, and another takes its place for good.
 * Then the person is asked first, by a message that stays, with the way to open the example all the same.
 */
export async function openExampleLink(link: ExampleLink, { asked = false, confirmed }: { asked?: boolean; confirmed?: () => void } = {}): Promise<LinkOpened> {
  const sample = (await bundledExamples()).find((candidate) => candidate.id === link.id)
  let found: (Pick<Sample, 'name' | 'model'> & { id?: string; others?: readonly ExampleBundleEntry[] }) | undefined
  if (sample) found = sample
  else {
    const text = await drawingText(link.id)
    if (text === null) {
      useUi.getState().toast('info', `There is no example called "${link.id}".`)
      return 'not known'
    }
    // Read as a file is, so a drawing that does not hold together opens no half of itself.
    const result = await importDiagram(text)
    if (!result.ok) {
      useUi.getState().toast('error', `The example "${titleOf(link.id)}" could not be opened. Nothing was changed.`, { detail: result.errors[0] })
      return 'not known'
    }
    // A file that holds several diagrams opens all of them, so the blocks whose markers open
    // another level find that level here (spec 19: the payments platform the testers walk). The
    // root's own id in the file travels too: the overview's chosen journeys name the diagrams
    // that record them by that id, and lose their choice if it is discarded here.
    found = { id: result.id, name: titleOf(link.id), model: result.model, others: result.others }
  }

  // The asking is honest because of how the example is added: the diagram on screen was made this visit, and while the browser
  // keeps nothing, its save does not hold — so it reaches no list of kept diagrams, and the example, added beside the kept
  // ones, really does take its place for good. Should the open diagram ever reach the kept list before the example is added,
  // this must ask less.
  const { model } = useDiagram.getState()
  if (!asked && useUi.getState().saved === 'unsaved' && (model.nodes.length > 0 || model.edges.length > 0)) {
    useUi.getState().toast('info', 'This diagram is not kept in this browser, so opening the example takes its place for good.', {
      action: { label: `Open "${found.name}" all the same`, run: () => void openExampleLink(link, { asked: true, confirmed }) },
      stays: true,
    })
    return 'kept'
  }
  const where = await openExample(found)
  if (where === 'refused') return 'refused'
  const showReview = Boolean(link.review || link.id === 'checkout-incident') && !found.model.challenge
  // The link may name one diagram of the example and one block on it (`&d=`, `&b=`): land there, or at the top with a
  // short message when they are not in the file (spec 19, N.2b).
  let selectedBlock: string | undefined
  if (link.diagram !== undefined && (where === 'in place' || where === 'new')) {
    // `d` is the diagram's id in the file; opening gives it a new one. Never match by name: the
    // person's own diagram may share it.
    const id = localIdOf(link.diagram)
    const wanted = useDiagrams.getState().listing.find((one) => one.id === id)
    if (wanted) {
      if (id !== useDiagrams.getState().id) await useDiagrams.getState().open(id)
      if (link.block) {
        const model = useDiagram.getState().model
        if (model.nodes.some((node) => node.id === link.block)) selectedBlock = link.block
        else useUi.getState().toast('info', 'That block is not in the diagram the link named.')
      }
    } else {
      useUi.getState().toast('info', 'That diagram is not in the example the link opened.')
    }
  }
  // Apply Review after resolving any child diagram so opening the target diagram cannot clear it,
  // and keep the marks scoped to this landing without overwriting the user's saved preference.
  if (showReview && (where === 'in place' || where === 'new')) {
    useUi.setState({ tab: 'review', reviewMarks: true, reviewMarksFromLink: true, reviewField: undefined })
  }
  // Select the connection only after opening succeeds (including any unsaved-work confirmation).
  if (link.id === 'shared-document' && link.review && !link.present && !link.diagram) {
    useUi.getState().select({ edges: ['save-edit'] }, { keepTab: true, fromReview: true })
    useWalkthrough.setState({ quickReviewId: useDiagrams.getState().id, at: null, sampleId: null, sampleRefused: false })
  }
  if (selectedBlock) {
    useUi.getState().select({ nodes: [selectedBlock] }, showReview ? { keepTab: true } : undefined)
  }
  // Opened by way of the person's confirmation: what the link asked to happen then — its talk, and its coming out of the
  // address — is due now. Where no confirmation was needed, the caller does both itself, on the path it was still on.
  if (asked) confirmed?.()
  return where
}
