import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_VIEWPORT, saveSaved } from '../io/storage.ts'
import type { StorageLike } from '../io/storage.ts'
import { createDiagramsState, useDiagrams, useDiagramStorage } from '../state/diagrams.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { edge, model, node } from '../testing/fixtures.ts'

// The panel is drawn once, the way a server draws a page, so each store is read as it is now and not as it was made (testing/drawnOnce.ts).
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))
vi.mock('@xyflow/react', async (original) => ({ ...(await original<typeof import('@xyflow/react')>()), useReactFlow: () => ({}) }))

import type { PackManifest } from '../packs/types.ts'
import { core } from '../packs/core/manifest.ts'
import { Inspector } from './Inspector.tsx'
import type { Finding } from '../rules/types.ts'

/**
 * With nothing selected, the inspector is where the level the diagram is drawn at is set (spec 12):
 * one of the C4 levels, or none of them.
 */

const drawing = () => model([node('svc1', 'service'), node('db1', 'database')], [edge('svc1', 'db1')])

describe('the level of the diagram, set with nothing selected', () => {
  beforeEach(() => {
    useDiagram.setState(createInitialState(), true)
    useDiagram.setState({ model: drawing() })
    useUi.setState({ panelOpen: true, tab: 'properties', selected: { nodes: [], edges: [] }, toasts: [] })
  })

  it('is offered with nothing selected, among the three levels and none of them', () => {
    const said = renderToStaticMarkup(<Inspector />)

    expect(said).toContain('Level of the diagram')
    expect(said).toContain('System context')
    expect(said).toContain('Containers')
    expect(said).toContain('Components')
    expect(said).toContain('None of them')
  })

  it('shows the level the diagram is drawn at', () => {
    useDiagram.setState({ model: { ...drawing(), level: 'containers' } })

    const said = renderToStaticMarkup(<Inspector />)

    // The level is the option chosen, and none of them is not.
    expect(said).toContain('<option value="containers" selected')
    expect(said).not.toContain('<option value="" selected')
  })

  it('says nothing of a level while a block is selected', () => {
    useUi.setState({ selected: { nodes: ['svc1'], edges: [] } })

    expect(renderToStaticMarkup(<Inspector />)).not.toContain('Level of the diagram')
  })
})

describe('the address of a block on the documentation of its provider', () => {
  it('is shown under the block as a way to check what it says', async () => {
    const documented: PackManifest = {
      id: 'cloud',
      name: 'Cloud',
      version: '1.0.0',
      description: 'A pack with one documented block.',
      palette: [{ type: 'runner', label: 'Runner', colour: '#4F6BED', category: 'Compute', extends: 'service', docs: 'https://docs.aws.amazon.com/lambda/' }],
      rules: [],
    }
    useDiagram.setState(createInitialState(), true)
    await useDiagram.getState().open(model([node('r1', 'runner')], []))
    useDiagram.setState({ packs: [core, documented] })
    useUi.setState({ panelOpen: true, tab: 'properties', selected: { nodes: ['r1'], edges: [] }, toasts: [] })

    const said = renderToStaticMarkup(<Inspector />)

    expect(said).toContain('On the provider’s documentation')
    expect(said).toContain('https://docs.aws.amazon.com/lambda/')
  })

  it('is shown for nothing when the block names no page', async () => {
    useDiagram.setState(createInitialState(), true)
    await useDiagram.getState().open(model([node('svc1', 'service')], []))
    useUi.setState({ panelOpen: true, tab: 'properties', selected: { nodes: ['svc1'], edges: [] }, toasts: [] })

    expect(renderToStaticMarkup(<Inspector />)).not.toContain('On the provider’s documentation')
  })
})

describe('the form of what is selected', () => {
  beforeEach(() => {
    useDiagram.setState(createInitialState(), true)
    useDiagram.setState({ model: drawing() })
    useUi.setState({ panelOpen: true, tab: 'properties', selected: { nodes: [], edges: [] }, toasts: [] })
  })

  // Core stands behind two sections of a sized block's form — its own and the numbers — so a key of the pack alone
  // names two sections alike, and React says so every time the panel is drawn in a browser. A page drawn once hears
  // no such word, and a key is not in the markup at all; so the naming of the sections is read from the source, as
  // the canvas's other chrome is.
  it('names each section of the form by the pack and the heading together', () => {
    const [panel] = Object.values(import.meta.glob<string>('./Inspector.tsx', { eager: true, query: '?raw', import: 'default' }))

    expect(panel).not.toContain('key={section.packId}')
    expect(panel).toContain('key={sectionKeyOf(section)}')
  })

  it('asks about the comments of a connection once, whatever the packs put on its form', () => {
    useUi.setState({ selected: { nodes: [], edges: ['svc1->db1'] } })

    const said = renderToStaticMarkup(<Inspector />)

    expect(said.match(/>Comments<\/button>/g) ?? []).toHaveLength(1)
  })

  it('shows Appears in with live unsaved stand-in edits before autosave', async () => {
    const entries = new Map<string, string>()
    const storage: StorageLike = {
      getItem: (key) => entries.get(key) ?? null,
      setItem: (key, value) => void entries.set(key, value),
      removeItem: (key) => void entries.delete(key),
    }
    useDiagramStorage(storage)
    useDiagrams.setState(createDiagramsState(), true)
    const topModel = model([{ ...node('api', 'service'), name: 'Orders API', opens: 'leaf' }])
    const savedChild = model([])
    saveSaved(
      {
        version: 2,
        open: 'leaf',
        prefs: {},
        diagrams: [
          { id: 'top', name: 'Orders platform', model: topModel, viewport: DEFAULT_VIEWPORT, savedAt: 1 },
          { id: 'leaf', name: 'Orders API, inside', model: savedChild, viewport: DEFAULT_VIEWPORT, savedAt: 2 },
        ],
      },
      storage,
    )
    useDiagrams.setState({
      id: 'leaf',
      name: 'Orders API, inside',
      viewport: DEFAULT_VIEWPORT,
      listing: [
        { id: 'top', name: 'Orders platform', savedAt: 1 },
        { id: 'leaf', name: 'Orders API, inside', savedAt: 2 },
      ],
    })
    // Live edit adds a stand-in in the child diagram without saving to storage yet.
    await useDiagram.getState().open(
      model([{ id: 's1', type: 'service', name: 'Orders API', props: {}, standIn: { diagram: 'top', block: 'api' }, opens: 'top' }]),
    )
    useUi.setState({ panelOpen: true, tab: 'properties', selected: { nodes: ['s1'], edges: [] }, toasts: [] })

    const html = renderToStaticMarkup(<Inspector />)

    expect(html).toContain('Appears in')
    expect(html).toContain('Orders platform')
    expect(html).toContain('Orders API, inside · stand-in')
  })

  it('shows About fields (owner, repository, docs, API, dashboard, runbook) in the block inspector', () => {
    useDiagram.setState(createInitialState(), true)
    useDiagram.setState({
      model: model([{ ...node('svc1', 'service'), about: { owner: 'Payments team', runbook: 'https://wiki.example.com/runbook' } }]),
    })
    useUi.setState({ panelOpen: true, tab: 'properties', selected: { nodes: ['svc1'], edges: [] }, toasts: [] })

    const html = renderToStaticMarkup(<Inspector />)
    expect(html).toContain('About')
    expect(html).toContain('Payments team')
    expect(html).toContain('Open Runbook in a new tab')
    expect(html).toContain('https://wiki.example.com/runbook')
  })

  it('shows the diagram checked line and Mark as checked button when nothing is selected', () => {
    useDiagram.setState(createInitialState(), true)
    useDiagram.setState({ model: { ...drawing(), checked: { by: 'Asha', at: '2026-12-03' } } })
    useUi.setState({ panelOpen: true, tab: 'properties', selected: { nodes: [], edges: [] }, toasts: [] })

    const html = renderToStaticMarkup(<Inspector />)
    expect(html).toContain('Checked by Asha, 3 Dec')
    expect(html).toContain('Mark as checked')
  })
})

/** One question as the rules ask it, of the block given. */
const asked = (targetId: string, over: Partial<Finding> = {}): Finding => ({
  ruleId: 'single-instance',
  packId: 'core',
  severity: 'high',
  targetId,
  question: 'What happens when this instance dies?',
  why: 'With one instance, a deploy takes the service out entirely.',
  suggestion: 'Run at least two instances.',
  ...over,
})

describe('the questions a selected thing is asked', () => {
  beforeEach(() => {
    useDiagram.setState(createInitialState(), true)
    useDiagram.setState({ model: drawing() })
    useUi.setState({ panelOpen: true, tab: 'properties', selected: { nodes: ['svc1'], edges: [] }, toasts: [] })
  })

  it('opens a block\u2019s properties with its open questions, before the settings', () => {
    useDiagram.setState({ findings: [asked('svc1'), asked('db1', { ruleId: 'no-replica', question: 'What happens if the primary goes down?' })] })

    const said = renderToStaticMarkup(<Inspector />)

    expect(said).toContain('Open questions')
    expect(said).toContain('What happens when this instance dies?')
    expect(said).toContain('Run at least two instances.')
    // Only the questions of the block on screen: the database's are the review's to hold.
    expect(said).not.toContain('What happens if the primary goes down?')
    // The questions stand between the name and the rest.
    expect(said.indexOf('questions__item')).toBeLessThan(said.indexOf('Notes'))
  })

  it('says each question with its weight, and puts it aside from the x with a way back', () => {
    useDiagram.setState({ findings: [asked('svc1')] })

    const said = renderToStaticMarkup(<Inspector />)

    expect(said).toContain('High')
    expect(said).toMatch(/aria-label="Put this question aside"/)
    // The press dismisses through the one store action, with the undo beside it — done in a page, which
    // a server that draws one once has none of, so the wiring is read from the source.
    const [questions] = Object.values(import.meta.glob<string>('./OpenQuestions.tsx', { eager: true, query: '?raw', import: 'default' }))
    expect(questions).toMatch(/setDismissed\(\[findingKey\(finding\)\], true\)/)
    expect(questions).toMatch(/action: \{ label: 'Undo', run:/)
  })

  it('says nothing of questions where the review asks none of the block', () => {
    useDiagram.setState({ findings: [asked('db1')] })

    expect(renderToStaticMarkup(<Inspector />)).not.toContain('Open questions')
  })

  it('asks a connection its questions in the same place', () => {
    useUi.setState({ selected: { nodes: [], edges: ['svc1->db1'] } })
    useDiagram.setState({ findings: [asked('svc1->db1', { question: 'What happens when the downstream hangs?' })] })

    const said = renderToStaticMarkup(<Inspector />)

    expect(said).toContain('Open questions')
    expect(said).toContain('What happens when the downstream hangs?')
  })

  it('points to the review for the answer, with the questions named', () => {
    useDiagram.setState({ findings: [asked('svc1')] })

    const said = renderToStaticMarkup(<Inspector />)

    expect(said).toContain('questions__more')
    expect(said).toMatch(/Answer them in the review/)
  })
})

describe('the sections of a block\u2019s properties that fold', () => {
  beforeEach(() => {
    useDiagram.setState(createInitialState(), true)
    useDiagram.setState({ model: drawing() })
    useUi.setState({ panelOpen: true, tab: 'properties', selected: { nodes: ['svc1'], edges: [] }, toasts: [] })
  })

  it('fold About, Another diagram and Comments, and stand open where they hold something', () => {
    const withAbout = drawing()
    withAbout.nodes[0]!.about = { owner: 'Payments team' }
    withAbout.nodes[0]!.opens = 'd9'
    useDiagram.setState({ model: withAbout })

    const said = renderToStaticMarkup(<Inspector />)

    // A section that holds something stands open: its header says so, and its fields are there.
    expect(said).toMatch(/aria-expanded="true"[\s\S]{0,600}>About</)
    expect(said).toMatch(/aria-expanded="true"[\s\S]{0,600}>Another diagram</)
    // An empty one starts put away.
    expect(said).toMatch(/aria-expanded="false"[\s\S]{0,600}>Comments</)
  })

  it('says on the Comments header how many there are, and opens when there are any', () => {
    useDiagram.getState().addComment('svc1', 'Asha', 'Do we need a read replica before launch?')
    useDiagram.getState().addComment('svc1', 'Dev', 'The vendor guarantees failover, so no.')

    const said = renderToStaticMarkup(<Inspector />)

    expect(said).toMatch(/aria-expanded="true"[\s\S]{0,600}>Comments</)
    expect(said).toMatch(/questions__count[^>]*>2</)
  })
})
