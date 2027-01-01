import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { parse } from '../model/diagramReader.ts'
import { sharedModel } from '../model/sharedModel.ts'
import { DEFAULT_VIEWPORT, loadSaved, saveSaved } from '../io/storage.ts'
import type { StorageLike } from '../io/storage.ts'
import { createDiagramsState, useDiagrams, useDiagramStorage } from '../state/diagrams.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { edge, model, node, savedWith, stored, systemRecord } from '../testing/fixtures.ts'

// The panel is drawn once, the way a server draws a page, so each store is read as it is now and not as it was made (testing/drawnOnce.ts).
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))
vi.mock('@xyflow/react', async (original) => ({ ...(await original<typeof import('@xyflow/react')>()), useReactFlow: () => ({}) }))

import type { Props } from '../model/types.ts'
import type { PackManifest } from '../packs/types.ts'
import { core } from '../packs/core/manifest.ts'
import { coreFindings } from '../testing/fixtures.ts'
import type { StorageLike as TestStorage } from '../io/storage.ts'

function fakeStorage(): TestStorage {
  const entries = new Map<string, string>()
  return {
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => void entries.set(key, value),
    removeItem: (key) => void entries.delete(key),
  }
}

let storage: TestStorage
import { Inspector } from './Inspector.tsx'
import { structuralSnapshot } from '../io/reviewDelta.ts'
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

  it('gives the name of the diagram the width of the panel', () => {
    const [sheet] = Object.values(import.meta.glob<string>('./inspector.css', { eager: true, query: '?raw', import: 'default' }))

    expect(renderToStaticMarkup(<Inspector />)).toMatch(/<div class="empty-state"><p[^>]*>[^<]*<\/p><div class="field">/)
    expect(sheet).toMatch(/\.empty-state > \.field,\s*\.empty-state > \.form-section \{\s*width: 100%;/)
  })

  it('includes a close control in the panel header for full-screen phone sheets, including Changes view', () => {
    const html = renderToStaticMarkup(<Inspector />)
    expect(html).toContain('aria-label="Close review panel"')
    expect(html).toContain('class="icon-button inspector__close"')

    useUi.setState({ tab: 'changes' })
    const changesHtml = renderToStaticMarkup(<Inspector />)
    expect(changesHtml).toContain('aria-label="Close review panel"')
    expect(changesHtml).toContain('inspector__head--close-only')

    const [sheet] = Object.values(import.meta.glob<string>('./inspector.css', { eager: true, query: '?raw', import: 'default' }))
    expect(sheet).toMatch(/\.inspector__close\s*\{[^}]*display:\s*none/)
    const phone = sheet?.slice(sheet.lastIndexOf('@media (width < 600px)')) ?? ''
    expect(phone).toMatch(/\.inspector__close\s*\{[^}]*min-width:\s*var\(--space-44\)/)
    expect(phone).toMatch(/\.inspector__head \.tab\s*\{[^}]*white-space:\s*nowrap/)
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
    expect(said).toContain('About')
    expect(said.indexOf('About')).toBeLessThan(said.indexOf('On the provider’s documentation'))
    expect(said.indexOf('About')).toBeLessThan(said.indexOf('Shape of this block'))
    expect(said).toContain('https://docs.aws.amazon.com/lambda/')
  })

  it('is shown for nothing when the block names no page', async () => {
    useDiagram.setState(createInitialState(), true)
    await useDiagram.getState().open(model([node('svc1', 'service')], []))
    useUi.setState({ panelOpen: true, tab: 'properties', selected: { nodes: ['svc1'], edges: [] }, toasts: [] })

    expect(renderToStaticMarkup(<Inspector />)).not.toContain('On the provider’s documentation')
  })
})

describe('the inside of a block, in the properties', () => {
  it('names the diagram inside the block as what it opens, and offers what stands alone to move under it', async () => {
    const entries = new Map<string, string>()
    const kept: StorageLike = {
      getItem: (key) => entries.get(key) ?? null,
      setItem: (key, value) => void entries.set(key, value),
      removeItem: (key) => void entries.delete(key),
    }
    useDiagramStorage(kept)
    useDiagrams.setState(createDiagramsState(), true)
    const sys = systemRecord('s1', 'Orders system', 'top')
    const top = stored('top', 'Orders system', [node('svc1', 'service')], { systemId: 's1' })
    const inside = stored('inside', 'The one, inside', [node('x', 'service')], { systemId: 's1', parent: { diagramId: 'top', blockId: 'svc1' } })
    const lone = stored('lone', 'Lone drawing', [node('y', 'service')])
    saveSaved(savedWith([top, inside, lone], { systems: { s1: sys }, open: 'top' }), kept)
    useDiagram.setState(createInitialState(), true)
    useDiagrams.setState({ id: 'top', name: 'Orders system', viewport: null, listing: [{ id: 'top', name: 'Orders system', savedAt: 1 }, { id: 'inside', name: 'The one, inside', savedAt: 2 }, { id: 'lone', name: 'Lone drawing', savedAt: 3 }] })
    await useDiagram.getState().open(top.model)
    useUi.setState({ tab: 'properties', selected: { nodes: ['svc1'], edges: [] } })

    const html = renderToStaticMarkup(<Inspector />)

    // The inside is the section's link; a diagram that stands alone is not offered here any more —
    // a child comes only from Zoom in (the change, creating and linking).
    expect(html).toContain('The one, inside')
    expect(html).not.toContain('Lone drawing')
    expect(html).not.toContain('Not in this browser')
  })
})

describe('the way back to the review from the properties a finding opened', () => {
  // The ownership fields stand in a section that is shut while it is empty, which is when a question asks about them.
  it('opens the section of the ownership field a question asked about', async () => {
    expect(await properties('owner')).toMatch(/data-review-field="true"[^>]*>.*?Owner/)
    expect(await properties('instances')).not.toContain('Payments team')
  })

  async function properties(reviewField: string | undefined) {
    useDiagram.setState(createInitialState(), true)
    await useDiagram.getState().open(model([node('svc1', 'service')], []))
    useUi.setState({ panelOpen: true, tab: 'properties', selected: { nodes: ['svc1'], edges: [] }, reviewField, toasts: [] })
    return renderToStaticMarkup(<Inspector />)
  }

  it('stands in a bar at the top of the properties, before the field it opened, and once more for the keyboard right after it', async () => {
    const html = await properties('instances')

    const bar = html.indexOf('class="review-return"')
    const field = html.indexOf('data-review-field=')
    expect(bar).toBeGreaterThan(-1)
    expect(html).toContain('>Back to review<')
    // The bar comes before the field, so the field’s own label is left its room.
    expect(field).toBeGreaterThan(bar)
    // The keyboard’s way back is in the field’s own flow, after it, out of sight until it holds the focus, and named apart
    // from the bar’s button, which says the same words.
    const skip = html.indexOf('review-return-skip')
    expect(skip).toBeGreaterThan(field)
    expect(html).toContain('aria-label="Back to review from this field"')
    expect(html.match(/>Back to review</g)).toHaveLength(1)
    expect(html.match(/>Back to review from this field</g)).toHaveLength(1)
  })

  it('is not there when the properties were opened from the drawing', async () => {
    const html = await properties(undefined)
    expect(html).not.toContain('Back to review')
    expect(html).not.toContain('review-return')
  })
})

describe('the form of what is selected', () => {
  beforeEach(() => {
    useDiagram.setState(createInitialState(), true)
    useDiagram.setState({ model: drawing() })
    useUi.setState({ panelOpen: true, tab: 'properties', selected: { nodes: [], edges: [] }, toasts: [] })
  })

  it('keeps free-form questions separate from retry evidence on both blocks and connections', async () => {
    const current = () => useDiagram.getState().model
    const { recordQuestion } = useDiagram.getState()
    for (const kind of ['nodes', 'edges'] as const) {
      const target = () => current()[kind][0]!
      const id = target().id
      const key = '@question/1'
      const event = { by: 'Sam', at: '2026-01-01T00:00:00Z' }
      recordQuestion(target(), null, { ...event, state: 'unknown', note: 'Is this safe to repeat?' })
      recordQuestion(target(), key, { ...event, state: 'assumed', note: 'Only once', source: 'Private test' })
      expect(coreFindings(current())).toContainEqual(expect.objectContaining({ targetId: id, propertyKey: key, outcome: 'unverified' }))
      expect(target().props).not.toHaveProperty(key)
      expect(JSON.stringify(sharedModel(current(), false))).not.toContain('Private test')
      recordQuestion(target(), key, { ...event, state: 'verified', note: 'No duplicate writes observed' })
      expect(coreFindings(current())).not.toContainEqual(expect.objectContaining({ targetId: id, propertyKey: key }))
      recordQuestion(target(), key, { ...event, state: 'unknown' })
      expect(target().evidence?.[key]?.reviewHistory).toHaveLength(4)
      const parsed = await parse(JSON.parse(JSON.stringify(current())), [core])
      expect(parsed.ok && parsed.model[kind][0]!.evidence).toEqual(target().evidence)
    }
  })

  it('keeps the retry question, assumption and verification through undo, save and JSON import', async () => {
    const id = 'svc1->db1'
    useUi.setState({ selected: { nodes: [], edges: [id] } })
    const { recordRetries, updateConnection, undo } = useDiagram.getState()
    const current = () => useDiagram.getState().model
    const evidence = () => current().edges[0]!.evidence?.retries
    const at = '2026-01-01T00:00:00Z'
    const by = 'Sam'
    recordRetries(id, { state: 'unknown', note: 'Does the provider retry?', at, by })
    expect(current().edges[0]!.props.retries).toBeUndefined()
    updateConnection(id, { retries: 3 })
    recordRetries(id, { state: 'assumed', count: 3, note: 'Check the contract', at, by })
    expect(coreFindings(current())).toContainEqual(expect.objectContaining({ targetId: id, outcome: 'unverified', propertyKey: 'retries' }))
    const redacted = sharedModel(current(), false)
    expect(JSON.stringify(redacted)).not.toContain('Check the contract')
    expect(redacted.edges[0]!.evidence?.retries).toEqual({ origin: 'human', certainty: 'assumed' })
    updateConnection(id, { retries: 0 })
    recordRetries(id, { state: 'verified', count: 0, source: 'Contract section 2', at, by })
    expect(evidence()?.confirmedBy).toBe(by)
    expect(coreFindings(current())).not.toContainEqual(expect.objectContaining({ targetId: id, propertyKey: 'retries' }))
    const kept = fakeStorage()
    expect(saveSaved(savedWith([stored('d', 'Order', current().nodes, { model: current() })]), kept)).toBe(true)
    const reopened = loadSaved(kept).saved!.diagrams[0]!.model
    const parsed = await parse(JSON.parse(JSON.stringify(reopened)), [core])
    expect(parsed.ok && parsed.model.edges[0]!.evidence?.retries).toEqual(evidence())
    expect(renderToStaticMarkup(<Inspector />)).toContain('Contract section 2')
    useDiagram.getState().updateEdge(id, { from: 'db1', to: 'svc1' })
    expect(evidence()?.certainty).toBe('assumed')
    undo()
    updateConnection(id, { retries: 1 })
    expect(evidence()?.confirmedBy).toBeUndefined()
    expect(evidence()?.certainty).toBe('assumed')
    undo()
    expect(evidence()?.certainty).toBe('verified')
    recordRetries(id, { state: 'assumed', count: 0, note: 'Recheck', at, by })
    expect(evidence()?.confirmedBy).toBeUndefined()
    updateConnection(id, {}, ['retries'])
    expect(evidence()?.certainty).toBe('unknown')
    expect(evidence()?.reviewHistory?.map(row => row.count)).toEqual([undefined, 3, 0, 0])
    reopened.edges[0]!.props.retries = 2
    const changed = await parse(reopened, [core])
    expect(changed.ok && changed.model.edges[0]!.evidence?.retries?.certainty).toBe('assumed')
  })

  it('asks for a retargeted connection to be confirmed again, through save and undo', () => {
    const id = 'svc1->db1'
    const at = '2026-01-01T00:00:00Z'
    const confirmed = { ...edge('svc1', 'db1'), evidence: { '': { origin: 'inferred' as const, tool: 'sample importer', confirmedBy: 'Sam', confirmedAt: at } } }
    useDiagram.setState({ model: model([node('svc1', 'service'), node('db1', 'database'), node('db2', 'database')], [confirmed]) })
    useUi.setState({ selected: { nodes: [], edges: [id] } })
    const current = () => useDiagram.getState().model
    const before = current()
    const inspector = () => renderToStaticMarkup(<Inspector />)
    expect(inspector()).toContain('Confirmed by Sam')

    useDiagram.getState().updateEdge(id, { to: 'db2' })

    expect(inspector()).not.toContain('Confirmed by Sam')
    expect(inspector()).toContain('aria-label="Confirm the connection itself"')
    const kept = fakeStorage()
    expect(saveSaved(savedWith([stored('d', 'Order', current().nodes, { model: current() })]), kept)).toBe(true)
    const reopened = loadSaved(kept).saved!.diagrams[0]!.model
    expect(reopened.edges[0]!.evidence).toEqual({ '': { origin: 'inferred', tool: 'sample importer' } })
    expect(coreFindings(reopened)).toContainEqual(expect.objectContaining({ ruleId: 'core-unconfirmed-evidence', targetId: id, propertyKey: '' }))

    useDiagram.getState().undo()
    expect(current()).toEqual(before)
    expect(inspector()).toContain('Confirmed by Sam')
  })

  it('distinguishes an unknown retry policy from zero and lets the author clear either count', () => {
    const id = 'svc1->db1'
    useUi.setState({ selected: { nodes: [], edges: [id] } })
    const inspector = () => renderToStaticMarkup(<Inspector />)
    for (const retries of [3, 0]) {
      useDiagram.getState().updateConnection(id, { retries })
      expect(inspector()).toContain('aria-label="Clear Retries"')
      useDiagram.getState().updateConnection(id, {}, ['retries'])
      expect(inspector()).not.toContain('aria-label="Clear Retries"')
      expect(inspector()).toContain('Leave blank if unknown')
      expect(useDiagram.getState().model.edges[0]!.props).not.toHaveProperty('retries')
      useDiagram.getState().undo()
      expect(useDiagram.getState().model.edges[0]!.props.retries).toBe(retries)
    }
  })

  it('offers clear for mixed retry counts and removes the property from every selected connection', () => {
    const nodes = [node('a', 'service'), node('b', 'service'), node('c', 'service')]
    const edges = [edge('a', 'b', { retries: 0 }), edge('b', 'c', { retries: 3 })]
    const ids = edges.map((item) => item.id)
    useDiagram.setState({ model: model(nodes, edges) })
    useUi.setState({ selected: { nodes: [], edges: ids } })
    expect(renderToStaticMarkup(<Inspector />)).toContain('aria-label="Clear Retries"')
    useDiagram.getState().setProperties([], ids, {}, ['retries'])
    expect(renderToStaticMarkup(<Inspector />)).not.toContain('aria-label="Clear Retries"')
    for (const item of useDiagram.getState().model.edges) expect(item.props).not.toHaveProperty('retries')
    useDiagram.getState().undo()
    expect(useDiagram.getState().model.edges.map((item) => item.props.retries)).toEqual([0, 3])
  })

  it('asks about the comments of a connection once, whatever the packs put on its form', () => {
    useUi.setState({ selected: { nodes: [], edges: ['svc1->db1'] } })

    const said = renderToStaticMarkup(<Inspector />)

    expect(said.match(/>Comments<\/button>/g) ?? []).toHaveLength(1)
  })

  it('asks for the label of a connection once, before the settings of the packs', () => {
    useUi.setState({ selected: { nodes: [], edges: ['svc1->db1'] } })
    const said = renderToStaticMarkup(<Inspector />)
    const labels = [...said.matchAll(/>Label</g)]

    expect(labels).toHaveLength(1)
    expect(labels[0]!.index).toBeGreaterThan(said.indexOf('>Joins<'))
    expect(labels[0]!.index).toBeLessThan(said.indexOf('>What the connection does<'))
  })

  // The settings of the block's kind are what a question points at: following a single-instance
  // warning reaches Instances without passing the links and the ownership fields (P1.3).
  it('shows the way inside by the name and keeps settings before ownership', () => {
    useUi.setState({ selected: { nodes: ['svc1'], edges: [] } })

    const said = renderToStaticMarkup(<Inspector />)

    const settings = said.indexOf('>Instances<')
    const inside = said.indexOf('>Inside this block<')
    const about = said.indexOf('>About<')
    expect(settings).toBeGreaterThan(-1)
    expect(inside).toBeGreaterThan(-1)
    expect(about).toBeGreaterThan(-1)
    expect(inside).toBeLessThan(settings)
    expect(settings).toBeLessThan(about)
    // The rename stands at the top of the form, where it stood.
    expect(said.indexOf('>Name<')).toBeLessThan(settings)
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
        version: 3,
        systems: {},
        open: 'leaf',
        prefs: {},
        diagrams: [
          { id: 'top', name: 'Orders platform', model: topModel, viewport: DEFAULT_VIEWPORT, savedAt: 1, systemId: '', parent: null },
          { id: 'leaf', name: 'Orders API, inside', model: savedChild, viewport: DEFAULT_VIEWPORT, savedAt: 2, systemId: '', parent: null },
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

  it('expands a warning that blocks CI on a connection', () => {
    useUi.setState({ selected: { nodes: [], edges: ['svc1->db1'] } })
    useDiagram.setState({ findings: [asked('svc1->db1', { severity: 'warn', kind: 'invariant' })] })
    expect(renderToStaticMarkup(<Inspector />)).toContain('<details class="questions" open="">')
  })

  it('expands high severity questions and keeps other questions available by count', () => {
    useDiagram.setState({ findings: [asked('svc1', { severity: 'info' })] })
    expect(renderToStaticMarkup(<Inspector />)).toContain('<details class="questions"><summary class="questions__title">Open questions (1)')
    useDiagram.setState({ findings: [asked('svc1')] })
    expect(renderToStaticMarkup(<Inspector />)).toContain('<details class="questions" open="">')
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

  it('fold About and Comments, and stand open where they hold something', () => {
    const withAbout = drawing()
    withAbout.nodes[0]!.about = { owner: 'Payments team' }
    useDiagram.setState({ model: withAbout })

    const said = renderToStaticMarkup(<Inspector />)

    // A section that holds something stands open: its header says so, and its fields are there.
    expect(said).toMatch(/aria-expanded="true"[\s\S]{0,600}>About</)
    // An empty one starts put away. The block's inside has its own section now, which does not fold
    // away: its word of nothing is the way in, so it is always on the page.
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

// The Inside this block section: the one way a block's inside is shown, made and taken away.
describe('Inside this block', () => {
  const root = () => model([node('svc1', 'service'), node('db1', 'database')], [edge('svc1', 'db1')])
  /** The root open with svc1 chosen; `withChild` says whether the block's inside is kept. */
  const world = (withChild: boolean) => {
    useDiagram.setState(createInitialState(), true)
    useDiagram.setState({ model: root() })
    const system = systemRecord('s1', 'Payments', 'top')
    const diagrams = [stored('top', 'Payments overview', root().nodes, { systemId: 's1' })]
    // A database, so the rules have a question to ask of the inside (a lone service has none to count).
    if (withChild) diagrams.push(stored('child', 'Payment API, inside', [node('db1', 'database')], { systemId: 's1', parent: { diagramId: 'top', blockId: 'svc1' } }))
    saveSaved(savedWith(diagrams, { systems: { s1: system }, open: 'top' }), storage)
    useDiagrams.setState(createDiagramsState(), true)
    useDiagrams.getState().adopt({ id: 'top', name: 'Payments overview', viewport: null, listing: diagrams.map((diagram) => ({ id: diagram.id, name: diagram.name, savedAt: 1 })) })
    useUi.setState({ panelOpen: true, tab: 'properties', selected: { nodes: ['svc1'], edges: [] }, toasts: [] })
  }

  beforeEach(() => {
    storage = fakeStorage()
    useDiagramStorage(storage)
  })

  it('says what is not there yet, and offers the way in', () => {
    world(false)
    const said = renderToStaticMarkup(<Inspector />)

    expect(said).toContain('Inside this block')
    expect(said).toContain('Zoom in to design inside')
    // The dropdown of every diagram in the browser is gone.
    expect(said).not.toContain('Another diagram')
    expect(said).not.toContain('id="block-opens"')
  })

  it('names the inside as a way in, with its open questions and a way to take it away', () => {
    world(true)
    const said = renderToStaticMarkup(<Inspector />)

    expect(said).toContain('Payment API, inside')
    expect(said).toContain('aria-label="Open Payment API, inside"')
    // The count is the rules' own answer for the child, live.
    const n = coreFindings(savedWith([stored('child', 'x', [node('db1', 'database')])]).diagrams[0]!.model).length
    expect(n).toBeGreaterThan(0)
    expect(said).toContain(`${n} open question${n === 1 ? '' : 's'}`)
    expect(said).not.toContain('Zoom in to design inside')
    expect(said).not.toContain('Another diagram')
  })

  it('offers Remove inside diagram in its overflow, asked for before anything goes', () => {
    world(true)
    const said = renderToStaticMarkup(<Inspector />)
    // The overflow button is on the page; its menu opens for a press.
    expect(said).toContain('aria-label="Actions for the inside diagram"')
    expect(said).not.toContain('Remove inside diagram')
    // Drawn with the menu open, the one item is there.
    const open = renderToStaticMarkup(<Inspector insideMenuShown />)
    expect(open).toContain('Remove inside diagram')
  })

  it('a stand-in keeps its notice, with no way in and no count of its own', () => {
    world(true)
    useDiagram.setState({
      model: model([{ ...node('svc1', 'service'), opens: 'top', standIn: { diagram: 'top', block: 'svc1' } }]),
    })
    const said = renderToStaticMarkup(<Inspector />)

    expect(said).toContain('drawn in full in')
    expect(said).not.toContain('Nothing inside yet')
    expect(said).not.toContain('Remove inside diagram')
  })
})

// Inherited About values (roadmap #166): a block that names nothing shows what it inherits,
// and from where, while storing nothing; its own answer is the override.
describe('inherited About values in the inspector', () => {
  const inheriting = () => ({
    ...model([
      { ...node('zone1', 'group'), name: 'Raw zone', props: { kind: 'zone' }, about: { owner: 'Data team' } },
      { ...node('svc1', 'service'), parent: 'zone1' },
    ]),
    about: { runbook: 'https://wiki.example.com/system' },
  })

  beforeEach(() => {
    useDiagram.setState(createInitialState(), true)
    useDiagram.setState({ model: inheriting() })
    useUi.setState({ panelOpen: true, tab: 'properties', selected: { nodes: ['svc1'], edges: [] }, toasts: [] })
  })

  it('shows an inherited value and where it comes from, while the block stores nothing', () => {
    const said = renderToStaticMarkup(<Inspector />)

    expect(said).toContain('Inherited from “Raw zone”: Data team')
    expect(said).toContain('Inherited from the diagram: https://wiki.example.com/system')
    // Showing it writes nothing: the block still carries no about of its own.
    expect(useDiagram.getState().model.nodes[1]?.about).toBeUndefined()
  })

  it('an override is what the field holds, and says no more of inheritance for that field', () => {
    const overridden = inheriting()
    overridden.nodes[1]!.about = { owner: 'Checkout team' }
    useDiagram.setState({ model: overridden })

    const said = renderToStaticMarkup(<Inspector />)

    expect(said).toContain('Checkout team')
    expect(said).not.toContain('Inherited from “Raw zone”')
    // The other field still inherits.
    expect(said).toContain('Inherited from the diagram: https://wiki.example.com/system')
  })
})

// What depends on a block (roadmap #170): with a block selected, its impact is one press away.
describe('the way in to a block\u2019s impact', () => {
  beforeEach(() => {
    useDiagram.setState(createInitialState(), true)
    useDiagram.setState({ model: drawing() })
    useUi.setState({ panelOpen: true, tab: 'properties', selected: { nodes: ['svc1'], edges: [] }, toasts: [], impact: null })
  })

  it('is offered beside the selected block\u2019s properties, and asks about that block', () => {
    const said = renderToStaticMarkup(<Inspector />)

    expect(said).toContain('See what depends on this')
  })

  it('is not offered with nothing selected', () => {
    useUi.setState({ selected: { nodes: [], edges: [] } })

    expect(renderToStaticMarkup(<Inspector />)).not.toContain('See what depends on this')
  })
})

// The diagram's own About defaults, edited with nothing selected (roadmap #166).
describe('About defaults for the whole diagram', () => {
  beforeEach(() => {
    useDiagram.setState(createInitialState(), true)
    useDiagram.setState({ model: drawing() })
    useUi.setState({ panelOpen: true, tab: 'properties', selected: { nodes: [], edges: [] }, toasts: [] })
  })

  it('is offered with nothing selected, and shows the defaults the diagram carries', () => {
    useDiagram.setState({ model: { ...drawing(), about: { owner: 'Payments team' } } })

    const said = renderToStaticMarkup(<Inspector />)

    expect(said).toContain('About defaults')
    expect(said).toContain('Payments team')
    expect(said).toContain('inherit')
  })

  it('says nothing of it while a block is selected', () => {
    useUi.setState({ selected: { nodes: ['svc1'], edges: [] } })

    expect(renderToStaticMarkup(<Inspector />)).not.toContain('About defaults')
  })
})

// Decisions kept beside what they were about (roadmap #172).
describe('the decisions of a block', () => {
  beforeEach(() => {
    useDiagram.setState(createInitialState(), true)
    useUi.setState({ panelOpen: true, tab: 'properties', selected: { nodes: ['svc1'], edges: [] }, toasts: [] })
  })

  it('are listed where the block is, with their words and a way to record one', () => {
    useDiagram.setState({
      model: {
        ...drawing(),
        decisions: [{ id: 'd1', target: 'svc1', statement: 'Queue the fulfilment, do not call it.', context: 'The queue smooths the lunchtime peak.', status: 'accepted' }],
      },
    })

    const said = renderToStaticMarkup(<Inspector />)

    expect(said).toContain('Queue the fulfilment, do not call it.')
    expect(said).toContain('The queue smooths the lunchtime peak.')
    expect(said).toContain('Record a decision')
  })

  it('mark a superseded one as such, and keep its words', () => {
    useDiagram.setState({
      model: {
        ...drawing(),
        decisions: [
          { id: 'd1', target: 'svc1', statement: 'Call fulfilment directly.', status: 'superseded' },
          { id: 'd2', target: 'svc1', statement: 'Queue the fulfilment instead.', status: 'accepted', supersedes: 'd1' },
        ],
      },
    })

    const said = renderToStaticMarkup(<Inspector />)

    expect(said).toContain('Call fulfilment directly.')
    expect(said).toContain('superseded')
  })

  it('a link that would not open is not offered', () => {
    useDiagram.setState({
      model: {
        ...drawing(),
        decisions: [{ id: 'd1', target: 'svc1', statement: 'Keep the store in the zone.', link: 'javascript:alert(1)', status: 'accepted' }],
      },
    })

    const said = renderToStaticMarkup(<Inspector />)

    expect(said).toContain('Keep the store in the zone.')
    expect(said).not.toContain('javascript:')
  })
})

// The same record for the drawing itself, with nothing selected (roadmap #172).
describe('the decisions of the diagram', () => {
  beforeEach(() => {
    useDiagram.setState(createInitialState(), true)
    useDiagram.setState({ model: { ...drawing(), decisions: [{ id: 'd1', target: 'diagram', statement: 'One region for now; the second waits for the pilot.', status: 'accepted' }] } })
    useUi.setState({ panelOpen: true, tab: 'properties', selected: { nodes: [], edges: [] }, toasts: [] })
  })

  it('are listed on the diagram page, beside its own words', () => {
    const said = renderToStaticMarkup(<Inspector />)

    expect(said).toContain('One region for now; the second waits for the pilot.')
    expect(said).toContain('Record a decision')
  })
})

// What changed since the last human review (roadmap #173), said where the review is marked.
describe('changes since the last review', () => {
  const reviewedModel = () => {
    const m = drawing()
    return { ...m, checked: { by: 'Asha', at: '2026-12-03' }, reviewBaseline: { at: '2026-12-03', by: 'Asha', snapshot: structuralSnapshot(m) } }
  }

  beforeEach(() => {
    useDiagram.setState(createInitialState(), true)
    useUi.setState({ panelOpen: true, tab: 'properties', selected: { nodes: [], edges: [] }, toasts: [] })
  })

  it('says the review stands while the drawing matches its baseline', () => {
    useDiagram.setState({ model: reviewedModel() })

    const said = renderToStaticMarkup(<Inspector />)

    expect(said).toContain('Unchanged since Asha')
  })

  it('says what changed, and names the new questions first', () => {
    useDiagram.setState({
      model: {
        ...reviewedModel(),
        nodes: [{ ...node('q1', 'database'), name: 'Orders DB' }],
        edges: [],
      },
    })

    const said = renderToStaticMarkup(<Inspector />)

    expect(said).toMatch(/Changed since Asha/)
    // The groups are a press away, not shown all at once.
    expect(said).toContain('Show changes')
  })

  it('says the comparison is unavailable for an old checked date with no baseline, and keeps the date', () => {
    useDiagram.setState({ model: { ...drawing(), checked: { by: 'Asha', at: '2026-01-01' } } })

    const said = renderToStaticMarkup(<Inspector />)

    expect(said).toContain('Comparison unavailable')
    expect(said).toContain('2026-01-01')
  })

  it('says nothing of changes while the drawing was never checked', () => {
    expect(renderToStaticMarkup(<Inspector />)).not.toContain('changed since')
    expect(renderToStaticMarkup(<Inspector />)).not.toContain('Comparison unavailable')
  })
})

// The summary a pull request carries (roadmap #175), offered where the changes are.
describe('the change summary for a pull request', () => {
  it('is offered beside the changes, built from the same comparison, and nothing posts by itself', () => {
    const [source] = Object.values(import.meta.glob<string>('./ReviewChanges.tsx', { eager: true, query: '?raw', import: 'default' }))

    expect(source).toContain('Copy PR summary')
    expect(source).toContain('changeSummaryOf')
    expect(source).toContain('clipboard')
    // A download is offered too; no post, no publish, no send.
    expect(source).toContain('Download Markdown')
    expect(source).not.toMatch(/fetch\(|XMLHttpRequest|sendBeacon/)
  })
})

// The connection's decisions have a home too (whole-PR review note).
describe('decisions on a connection', () => {
  it('are recorded where the connection is edited', () => {
    const [source] = Object.values(import.meta.glob<string>('./LinkForm.tsx', { eager: true, query: '?raw', import: 'default' }))
    expect(source).toContain('DecisionsSection')
  })
})

// Where a value came from (roadmap #195): shown beside the value, with the way to confirm a guess.
describe('evidence in the inspector', () => {
  const show = (m: ReturnType<typeof drawing>, selected: { nodes: string[]; edges: string[] }) => {
    useDiagram.setState(createInitialState(), true)
    useDiagram.setState({ model: m })
    useUi.setState({ panelOpen: true, tab: 'properties', selected, toasts: [] })
    return renderToStaticMarkup(<Inspector />)
  }

  it('shows who selected the type separately from the original block source', () => {
    const changed = model([{
      ...node('svc1', 'service'),
      evidence: { '': { origin: 'imported', tool: 'catalog' }, type: { origin: 'human' } },
    }], [])
    const html = show(changed, { nodes: ['svc1'], edges: [] })
    expect(html).toMatch(/Block type<[^]*?Entered by a person/)
    expect(html).toContain('by catalog')
  })

  it('shows the origin of a guessed block value, and offers to confirm it', () => {
    const guessed = model([{ ...node('svc1', 'service', { instances: 2 }), evidence: { instances: { origin: 'inferred', tool: 'outline import' } } }, node('db1', 'database')], [edge('svc1', 'db1')])

    const said = show(guessed, { nodes: ['svc1'], edges: [] })

    expect(said).toContain('Inferred')
    expect(said).toContain('outline import')
    expect(said).toContain('Confirm this value')
  })

  it('shows a confirmed service setting and disables its confirmation control', () => {
    const checked = model([{ ...node('svc1', 'service', { instances: 2 }), evidence: { instances: { origin: 'inferred', tool: 'outline import', confirmedBy: 'Ada', confirmedAt: '2026-12-18T00:00:00Z' } } }, node('db1', 'database')], [edge('svc1', 'db1')])

    const said = show(checked, { nodes: ['svc1'], edges: [] })

    expect(said).toContain('Confirmed by Ada')
    expect(said).toContain('aria-label="Confirm Instances" aria-disabled="true"')
  })

  it('offers to confirm an assumed timeout without using the retry controls', () => {
    const connection = { ...edge('svc1', 'db1', { timeoutMs: 2000 }), evidence: {
      timeoutMs: { origin: 'human' as const, certainty: 'assumed' as const },
    } }
    const drawing = model([node('svc1', 'service'), node('db1', 'database')], [connection])
    expect(show(drawing, { nodes: [], edges: [connection.id] })).toContain('aria-label="Confirm Timeout (ms)"')
    useDiagram.getState().confirmEvidence(connection.id, 'timeoutMs')
    expect(useDiagram.getState().model.edges[0]!.evidence?.timeoutMs?.certainty).toBe('verified')
  })

  it('does the same for a property of a connection', () => {
    const guessed = model([node('svc1', 'service'), node('db1', 'database')], [{ ...edge('svc1', 'db1', { timeoutMs: 2000 }), evidence: { timeoutMs: { origin: 'generated', actor: 'agent', confidence: 0.4 } } }])

    const said = show(guessed, { nodes: [], edges: ['svc1->db1'] })

    expect(said).toContain('Generated')
    expect(said).toContain('agent')
    expect(said).toContain('confidence 0.4')
    expect(said).toContain('Confirm this value')
    // With several values on one form, each button says which value it is for.
    expect(said).toContain('aria-label="Confirm Timeout (ms)"')
  })

  it('shows a guess about the block itself, saying what the button confirms', () => {
    const guessed = model([{ ...node('svc1', 'service'), evidence: { '': { origin: 'inferred', tool: 'outline import' } } }, node('db1', 'database')], [edge('svc1', 'db1')])

    const said = show(guessed, { nodes: ['svc1'], edges: [] })

    expect(said).toContain('Inferred')
    expect(said).toContain('aria-label="Confirm the block itself"')
  })

  it('offers to confirm a setting an imported file never gave, and says nothing of the kind once it is stored', () => {
    const imported = (props: Props) => model([{ ...node('db1', 'database'), props, evidence: { '': { origin: 'imported', tool: 'deployed file' } } }])

    const said = show(imported({ replicas: 1 }), { nodes: ['db1'], edges: [] })
    expect(said).toContain('Unknown. The control shows the suggested default.')
    expect(said).toContain('aria-label="Confirm Backups"')
    expect(said).not.toContain('aria-label="Confirm Replicas"')
  })
})
