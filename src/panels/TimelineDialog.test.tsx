import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { firebaseAuth } from '../io/firebaseAuth.ts'
import { importDiagram } from '../io/importExport.ts'
import { structuralSnapshot } from '../io/reviewDelta.ts'
import { fetchTeamVersion, fetchTeamVersions } from '../io/share.ts'
import { collectTimelineDecisions, diffTimelineRevisions } from '../io/timeline.ts'
import type { TimelineRevision } from '../io/timeline.ts'
import type { Model } from '../model/types.ts'
import { saveSaved } from '../io/storage.ts'
import type { StorageLike } from '../io/storage.ts'
import { adoptFileIds, createDiagramsState, useDiagrams, useDiagramStorage } from '../state/diagrams.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { edge, model, node } from '../testing/fixtures.ts'
import { openVersionAt } from './linkOpen.ts'
import { carryOut } from './more.ts'
import { loadTeamVersionList, loadTeamVersionSnapshots, openTeamRevision, returnFromTimeline, selectTimelineEndpoint } from './timelineActions.ts'

vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))
vi.mock('../io/firebaseAuth.ts', async (original) => ({ ...(await original<typeof import('../io/firebaseAuth.ts')>()), firebaseAuth: vi.fn() }))
vi.mock('../io/share.ts', async (original) => ({
  ...(await original<typeof import('../io/share.ts')>()),
  fetchTeamVersions: vi.fn(),
  fetchTeamVersion: vi.fn(),
}))
vi.mock('../io/importExport.ts', async (original) => ({
  ...(await original<typeof import('../io/importExport.ts')>()),
  importDiagram: vi.fn(),
}))
vi.mock('./linkOpen.ts', () => ({ openVersionAt: vi.fn() }))
vi.mock('./useLocalVersions.ts', () => ({ useLocalVersions: vi.fn(() => ({ rows: [], setRows: () => {}, error: '' })) }))

import { useLocalVersions } from './useLocalVersions.ts'

import { TimelineDialog } from './TimelineDialog.tsx'
import { TimelineDiffPanel } from './TimelineDiffPanel.tsx'

const words = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()

const TEST_USER = { uid: 'u1', email: 'asha@example.com', hd: null }

const stubAuth = (
  user: ReturnType<ReturnType<typeof firebaseAuth>['current']>,
  idToken: () => Promise<string | null>,
): ReturnType<typeof firebaseAuth> => ({
  available: true,
  current: () => user,
  idToken,
  signInWithGithub: async () => null,
  signInWithGoogle: async () => null,
  signOut: async () => {},
  whenChanged: () => () => {},
})

describe('TimelineDialog (#281)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(useLocalVersions).mockReturnValue({ rows: [], setRows: () => {}, error: '' })
    adoptFileIds({ version: 3, open: null, prefs: {}, diagrams: [], systems: {} })
    useDiagram.setState(createInitialState(), true)
    useDiagrams.setState(createDiagramsState(), true)
    useUi.setState({ timeline: false, timelineVisits: {}, morePage: null })
  })

  it('opens from the More menu and closes the More sheet', () => {
    useUi.setState({ timeline: false, morePage: 'main' })
    carryOut('timeline')

    expect(useUi.getState()).toMatchObject({ timeline: true, morePage: null })
  })

  it('renders nothing when closed', () => {
    expect(renderToStaticMarkup(<TimelineDialog />)).toBe('')
  })

  it('shows an honest empty state when no earlier revisions or team link exist', async () => {
    await useDiagram.getState().open(model([node('svc1', 'service')], []))
    useUi.setState({ timeline: true })

    const html = renderToStaticMarkup(<TimelineDialog />)
    const text = words(html)
    expect(text).toContain('Version history')
    expect(text).toContain('Current working copy')
    expect(text).toContain('Current copy')
    expect(text).toContain('This diagram')
    expect(text).toContain('This browser keeps named versions')
    expect(text).toContain('No earlier revisions are recorded yet.')
    expect(html).not.toContain('aria-label="Changes between revisions"')
  })

  it('offers one way back while the present is shown, and the return to it from an older revision', async () => {
    await useDiagram.getState().open(model([node('svc1', 'service')], []))
    useDiagrams.setState({ id: 'open-copy' })
    useUi.setState({ timeline: true })
    const present = renderToStaticMarkup(<TimelineDialog />)
    expect(present).not.toContain('Return to present')
    expect(present.match(/<button[^>]*data-first[^>]*>[^<]*/g)).toEqual([expect.stringContaining('Back to diagram')])
    expect(present).not.toContain('aria-label="Open Current working copy"')

    useUi.getState().setTimelineVisit('open-copy', {
      diagramId: 'present', trail: [], viewport: { x: 0, y: 0, zoom: 1 }, selected: { nodes: [], edges: [] }, tab: 'review', panelOpen: true,
    })
    const older = renderToStaticMarkup(<TimelineDialog />)
    expect(older.match(/data-first/g)).toHaveLength(1)
    expect(older).toMatch(/<button[^>]*data-first[^>]*>.*?Return to present/)
    expect(older).toContain('Back to diagram')
  })

  it('compares the review baseline against the current copy with text alternatives and linked decisions', async () => {
    const baselineModel = model([{ ...node('svc1', 'service'), name: 'Orders' }], [])
    const currentModel: Model = {
      ...model(
        [{ ...node('svc1', 'service'), name: 'Orders API' }, { ...node('db1', 'database'), name: 'Orders DB' }],
        [edge('svc1', 'db1')],
      ),
      checked: { by: 'Asha', at: '2026-12-10T09:00:00Z' },
      reviewBaseline: { at: '2026-12-10T09:00:00Z', by: 'Asha', snapshot: structuralSnapshot(baselineModel) },
      decisions: [
        {
          id: 'd1',
          target: 'db1',
          statement: 'Persist orders in Postgres.',
          status: 'accepted',
          date: '2026-12-20',
          link: 'https://example.com/adr/1',
        },
      ],
    }

    await useDiagram.getState().open(currentModel)
    useUi.setState({ timeline: true })

    const html = renderToStaticMarkup(<TimelineDialog />)
    const text = words(html)
    expect(text).toContain('Versions (2)')
    expect(text).toContain('Last reviewed baseline')
    expect(text).toContain('Review baseline')
    expect(text).toContain('by Asha')
    expect(text).toContain('2 added, 1 renamed')
    expect(text).toContain('Added Orders DB')
    expect(text).toContain('Renamed Orders → Orders API')
    expect(text).toContain('Orders DB: Persist orders in Postgres.')
    expect(html).toContain('href="https://example.com/adr/1"')
    expect(html).toContain('rel="noopener noreferrer"')
    expect(html).toContain('Select on canvas')
    expect(html).toContain('aria-label="Compare from Last reviewed baseline"')
    expect(html).toContain('aria-label="Compare to Current working copy"')
  })

  it('shows an honest notice when a recorded baseline snapshot is empty or unreadable', async () => {
    const broken: Model = {
      ...model([node('svc1', 'service')], []),
      checked: { by: 'Asha', at: '2026-12-10T09:00:00Z' },
      reviewBaseline: { at: '2026-12-10T09:00:00Z', by: 'Asha', snapshot: '' },
    }
    await useDiagram.getState().open(broken)
    useUi.setState({ timeline: true })

    const text = words(renderToStaticMarkup(<TimelineDialog />))
    expect(text).toContain('its snapshot is empty or unreadable and cannot be compared.')
    expect(text).not.toContain('No earlier revisions are recorded yet.')
  })

  it('keeps a removed block ADR from the baseline or before model without offering Select on canvas', async () => {
    const adr = {
      id: 'd-removed',
      target: 'old1',
      statement: 'Retire after moving reads to DB.',
      status: 'accepted' as const,
      link: 'https://example.com/adr/retire',
    }
    const beforeModel: Model = {
      ...model([{ ...node('old1', 'cache'), name: 'Old cache' }], []),
      decisions: [adr],
    }
    const afterModel: Model = model([{ ...node('svc1', 'service'), name: 'API' }], [])

    // Full revision snapshot path (team version): ADR exists only on beforeModel.decisions.
    const diffResult = diffTimelineRevisions(beforeModel, afterModel, afterModel, collectTimelineDecisions(beforeModel, afterModel, afterModel))
    const panelHtml = renderToStaticMarkup(
      <TimelineDiffPanel
        hasHistory
        confirmedEmpty={false}
        fromRevision={{ id: 'team:1', source: 'team-version', scope: 'team-link', label: 'Version 1', at: null, summaryLines: [], openable: true }}
        toRevision={{ id: 'team:2', source: 'team-version', scope: 'team-link', label: 'Version 2', at: null, summaryLines: [], openable: true }}
        sameRevision={false}
        scopeMismatch={false}
        loadError={null}
        comparison={diffResult}
        onSelectTarget={() => {}}
      />,
    )
    expect(words(panelHtml)).toContain('Removed Old cache')
    expect(words(panelHtml)).toContain('Old cache: Retire after moving reads to DB.')
    expect(panelHtml).toContain('href="https://example.com/adr/retire"')
    expect(panelHtml).not.toContain('Select on canvas')

    // Local review baseline path (structuralSnapshot strips decisions): ADR on currentModel still attaches.
    const currentWithAdr: Model = {
      ...afterModel,
      checked: { by: 'Asha', at: '2026-12-10T09:00:00Z' },
      reviewBaseline: { at: '2026-12-10T09:00:00Z', by: 'Asha', snapshot: structuralSnapshot(beforeModel) },
      decisions: [adr],
    }
    await useDiagram.getState().open(currentWithAdr)
    useUi.setState({ timeline: true })

    const html = renderToStaticMarkup(<TimelineDialog />)
    const text = words(html)
    expect(text).toContain('Removed Old cache')
    expect(text).toContain('Old cache: Retire after moving reads to DB.')
    expect(html).toContain('href="https://example.com/adr/retire"')
    expect(html).not.toContain('Select on canvas')
  })

  it('does not claim no earlier revisions exist when a legacy checked diagram lacks a snapshot', async () => {
    const legacy: Model = {
      ...model([node('svc1', 'service')], []),
      checked: { by: 'Asha', at: '2026-12-01' },
    }
    await useDiagram.getState().open(legacy)
    useUi.setState({ timeline: true })

    const text = words(renderToStaticMarkup(<TimelineDialog />))
    expect(text).toContain('without a saved structural snapshot')
    expect(text).not.toContain('No earlier revisions are recorded yet.')
  })

  it('displays supplemental endpoint and block-type changes from items', async () => {
    const baselineModel = model(
      [{ ...node('a', 'service'), name: 'A' }, { ...node('b', 'service'), name: 'B' }, { ...node('q', 'queue'), name: 'Events' }],
      [edge('a', 'b', {}, 'e1')],
    )
    const currentModel: Model = {
      ...model(
        [{ ...node('a', 'service'), name: 'A' }, { ...node('b', 'service'), name: 'B' }, { ...node('q', 'eventLog'), name: 'Events' }],
        [edge('b', 'a', {}, 'e1')],
      ),
      checked: { by: 'Asha', at: '2026-12-10T09:00:00Z' },
      reviewBaseline: { at: '2026-12-10T09:00:00Z', by: 'Asha', snapshot: structuralSnapshot(baselineModel) },
    }
    await useDiagram.getState().open(currentModel)
    useUi.setState({ timeline: true })

    const text = words(renderToStaticMarkup(<TimelineDialog />))
    expect(text).toContain('2 changed')
    expect(text).toContain('Changed Events')
    expect(text).toContain('Changed B → A')
  })

  it('resolves remapped local copies to their published source ID when loading team snapshots', async () => {
    const rootModel = model([{ ...node('root1', 'service'), name: 'Root' }], [])
    const childModel = model([{ ...node('child1', 'database'), name: 'Child DB' }], [])
    vi.mocked(firebaseAuth).mockReturnValue(stubAuth(TEST_USER, async () => 'tok'))
    vi.mocked(fetchTeamVersion).mockResolvedValue({ ok: true, value: { diagram: { stub: true } } } as Awaited<ReturnType<typeof fetchTeamVersion>>)
    vi.mocked(importDiagram).mockResolvedValue({
      ok: true,
      id: 'pub-root',
      name: 'Root',
      model: rootModel,
      others: [{ id: 'pub-child', name: 'Child', model: childModel }],
      leftOut: [],
      warnings: [],
    })

    adoptFileIds({ version: 3, open: 'local-child', prefs: { fileIds: { 'pub-child': 'local-child' } }, diagrams: [], systems: {} })
    const rev: TimelineRevision = {
      id: 'team:2',
      source: 'team-version',
      scope: 'team-link',
      label: 'Version 2',
      at: '2026-12-20T10:00:00Z',
      summaryLines: [],
      teamVersion: { n: 2, share: 'share-1' },
      openable: true,
    }

    const remapped = await loadTeamVersionSnapshots([rev], 'local-child')
    expect(remapped.error).toBeNull()
    expect(remapped.loaded['team:2']).toEqual({ model: childModel, matchedId: true })

    const original = await loadTeamVersionSnapshots([rev], 'pub-root')
    expect(original.error).toBeNull()
    expect(original.loaded['team:2']).toEqual({ model: rootModel, matchedId: true })

    const absent = await loadTeamVersionSnapshots([rev], 'unrelated-local-id')
    expect(absent.loaded['team:2']).toEqual({ model: rootModel, matchedId: false })
  })

  it('maps published diagram references in a team snapshot to this copy’s local IDs', async () => {
    const store = new Map<string, string>()
    const storage: StorageLike = {
      getItem: (key) => store.get(key) ?? null,
      setItem: (key, value) => { store.set(key, value) },
      removeItem: (key) => { store.delete(key) },
    }
    useDiagramStorage(storage)
    const rootModel: Model = {
      ...model([
        { ...node('svc1', 'service'), name: 'Root', opens: 'pub-child', views: [{ label: 'Detail', diagram: 'pub-child' }] },
        { ...node('ref1', 'service'), name: 'Stand-in', standIn: { diagram: 'pub-child', block: 'b1' } },
      ], []),
      flows: [{
        id: 'f1',
        name: 'Checkout',
        steps: [{
          id: 's1',
          type: 'process',
          diagram: 'pub-child',
          caption: 'Child step',
          parallel: [{ id: 's2', type: 'process', diagram: 'pub-root', caption: 'Root step' }],
        }],
      }],
      overview: {
        journeys: [{ diagram: 'pub-child', flow: 'f1' }],
      },
    }
    const childModel = model([{ ...node('b1', 'database'), name: 'Child DB' }], [])
    vi.mocked(firebaseAuth).mockReturnValue(stubAuth(TEST_USER, async () => 'tok'))
    vi.mocked(fetchTeamVersion).mockResolvedValue({ ok: true, value: { diagram: { stub: true } } } as Awaited<ReturnType<typeof fetchTeamVersion>>)
    vi.mocked(importDiagram).mockResolvedValue({
      ok: true,
      id: 'pub-root',
      name: 'Root',
      model: rootModel,
      others: [{ id: 'pub-child', name: 'Child', model: childModel }],
      leftOut: [],
      warnings: [],
    })

    const saved = {
      version: 3 as const,
      open: 'local-root-1',
      prefs: {
        // fileIds points at the newer second copy; restoring the first copy must keep the first copy's local IDs.
        fileIds: { 'pub-root': 'local-root-2', 'pub-child': 'local-child-2' },
        sourceIds: {
          'local-root-1': 'pub-root',
          'local-child-1': 'pub-child',
          'local-root-2': 'pub-root',
          'local-child-2': 'pub-child',
        },
      },
      diagrams: [
        { id: 'local-root-1', name: 'Root 1', model: model([node('svc1', 'service')]), viewport: { x: 0, y: 0, zoom: 1 }, savedAt: 1, systemId: 'sys-1', parent: null },
        { id: 'local-child-1', name: 'Child 1', model: childModel, viewport: { x: 0, y: 0, zoom: 1 }, savedAt: 1, systemId: 'sys-1', parent: { diagramId: 'local-root-1', blockId: 'svc1' } },
        { id: 'local-root-2', name: 'Root 2', model: model([node('svc1', 'service')]), viewport: { x: 0, y: 0, zoom: 1 }, savedAt: 2, systemId: 'sys-2', parent: null },
        { id: 'local-child-2', name: 'Child 2', model: childModel, viewport: { x: 0, y: 0, zoom: 1 }, savedAt: 2, systemId: 'sys-2', parent: { diagramId: 'local-root-2', blockId: 'svc1' } },
      ],
      systems: {
        'sys-1': { id: 'sys-1', name: 'System 1', rootDiagramId: 'local-root-1', createdAt: '', updatedAt: '' },
        'sys-2': { id: 'sys-2', name: 'System 2', rootDiagramId: 'local-root-2', createdAt: '', updatedAt: '' },
      },
    }
    saveSaved(saved, storage)
    adoptFileIds(saved)

    const rev: TimelineRevision = {
      id: 'team:2',
      source: 'team-version',
      scope: 'team-link',
      label: 'Version 2',
      at: '2026-12-20T10:00:00Z',
      summaryLines: [],
      teamVersion: { n: 2, share: 'share-1' },
      openable: true,
    }
    const result = await loadTeamVersionSnapshots([rev], 'local-root-1')
    const mapped = result.loaded['team:2']?.model
    expect(result.loaded['team:2']?.matchedId).toBe(true)
    expect(mapped?.nodes[0]?.opens).toBe('local-child-1')
    expect(mapped?.nodes[0]?.views).toEqual([{ label: 'Detail', diagram: 'local-child-1' }])
    expect(mapped?.nodes[1]?.standIn).toEqual({ diagram: 'local-child-1', block: 'b1' })
    expect(mapped?.flows?.[0]?.steps[0]?.diagram).toBe('local-child-1')
    expect(mapped?.flows?.[0]?.steps[0]?.parallel?.[0]?.diagram).toBe('local-root-1')
    expect(mapped?.overview?.journeys?.[0]?.diagram).toBe('local-child-1')
  })

  it('offers Choose individual changes for locked, parent and line edits omitted from timeline items', async () => {
    const base = model(
      [{ ...node('g1', 'group'), name: 'Zone' }, { ...node('a', 'service'), name: 'A' }, { ...node('b', 'service'), name: 'B' }],
      [{ ...edge('a', 'b', {}, 'e1'), line: 'smooth' }],
    )
    const variants: { label: string; next: Model }[] = [
      { label: 'locked', next: { ...base, nodes: base.nodes.map((one) => one.id === 'a' ? { ...one, locked: true } : one) } },
      { label: 'parent', next: { ...base, nodes: base.nodes.map((one) => one.id === 'a' ? { ...one, parent: 'g1' } : one) } },
      { label: 'line', next: { ...base, edges: base.edges.map((one) => one.id === 'e1' ? { ...one, line: 'straight' } : one) } },
    ]
    await useDiagram.getState().open(base)
    useDiagrams.setState({ id: 'open-copy' })
    useUi.setState({ timeline: true, viewOnly: false, presenting: null, staleTab: null })

    for (const { label, next } of variants) {
      vi.mocked(useLocalVersions).mockReturnValue({
        rows: [{
          id: `local:${label}`,
          source: 'local',
          scope: 'diagram',
          label: `Changed ${label}`,
          at: '2026-12-20T10:00:00Z',
          summaryLines: [],
          model: next,
          openable: false,
        }],
        setRows: () => {},
        error: '',
      })
      const text = words(renderToStaticMarkup(<TimelineDialog />))
      expect(text, label).toContain('No structural changes between these revisions.')
      expect(text, label).toContain('Choose individual changes')
    }
  })

  it('settles rejected token and team fetch requests to error instead of hanging', async () => {
    vi.mocked(firebaseAuth).mockReturnValue(stubAuth(TEST_USER, async () => { throw new Error('token rejected') }))

    await expect(loadTeamVersionList('share-1')).resolves.toMatchObject({ status: 'error' })

    const rev: TimelineRevision = {
      id: 'team:1',
      source: 'team-version',
      scope: 'team-link',
      label: 'Version 1',
      at: '2026-12-19T10:00:00Z',
      summaryLines: [],
      teamVersion: { n: 1, share: 'share-1' },
      openable: true,
    }
    await expect(loadTeamVersionSnapshots([rev], 'diag-1')).resolves.toMatchObject({
      loaded: {},
      error: expect.stringContaining('Could not load published version snapshots'),
    })

    vi.mocked(firebaseAuth).mockReturnValue(stubAuth(TEST_USER, async () => 'tok'))
    vi.mocked(fetchTeamVersions).mockRejectedValue(new Error('network down'))
    await expect(loadTeamVersionList('share-1')).resolves.toMatchObject({ status: 'error' })

    vi.mocked(fetchTeamVersions).mockResolvedValue({ ok: true, value: [] })
    await expect(loadTeamVersionList('share-1')).resolves.toEqual({ status: 'ready', revisions: [] })

    vi.mocked(firebaseAuth).mockReturnValue(stubAuth(null, async () => null))
    await expect(loadTeamVersionList('share-1')).resolves.toEqual({ status: 'signed-out' })
  })

  it('preserves the original visit across version hops and restores diagram, viewport, and selection on return', async () => {
    const historyTo = vi.fn().mockResolvedValue(undefined)
    useDiagrams.setState({
      id: 'present-id',
      trail: [{ diagram: 'parent-id', name: 'Parent', block: 'b1' }],
      viewport: { x: 120, y: -40, zoom: 1.25 },
      historyTo,
    })
    useUi.setState({
      timeline: true,
      selected: { nodes: ['svc1'], edges: [] },
      tab: 'properties',
      panelOpen: true,
    })

    vi.mocked(openVersionAt).mockImplementation(async () => {
      useDiagrams.setState({ id: 'v2-copy', trail: [], viewport: { x: 0, y: 0, zoom: 1 } })
      return 'v2-copy'
    })

    const v2: TimelineRevision = {
      id: 'team:2',
      source: 'team-version',
      scope: 'team-link',
      label: 'Version 2',
      at: '2026-12-20T10:00:00Z',
      summaryLines: [],
      teamVersion: { n: 2, share: 'share-1' },
      openable: true,
    }
    const v1: TimelineRevision = {
      ...v2,
      id: 'team:1',
      label: 'Version 1',
      teamVersion: { n: 1, share: 'share-1' },
    }

    openTeamRevision(v2, 'present-id')
    await Promise.resolve()
    expect(useDiagrams.getState().id).toBe('v2-copy')
    expect(useUi.getState().timelineVisits['v2-copy']).toEqual({
      diagramId: 'present-id',
      trail: [{ diagram: 'parent-id', name: 'Parent', block: 'b1' }],
      viewport: { x: 120, y: -40, zoom: 1.25 },
      selected: { nodes: ['svc1'], edges: [] },
      tab: 'properties',
      panelOpen: true,
    })

    // Hopping from v2 to v1 keeps the original present visit intact.
    vi.mocked(openVersionAt).mockImplementation(async () => {
      useDiagrams.setState({ id: 'v1-copy', trail: [], viewport: { x: 5, y: 5, zoom: 0.8 } })
      return 'v1-copy'
    })
    openTeamRevision(v1, 'v2-copy')
    await Promise.resolve()
    expect(useUi.getState().timelineVisits['v1-copy']?.diagramId).toBe('present-id')

    returnFromTimeline('v1-copy')
    expect(useUi.getState().timelineVisits['v1-copy']).toBeUndefined()
    expect(useUi.getState().timeline).toBe(false)
    expect(historyTo).toHaveBeenCalledWith(
      'present-id',
      [{ diagram: 'parent-id', name: 'Parent', block: 'b1' }],
      null,
      {
        history: 'replace',
        viewport: { x: 120, y: -40, zoom: 1.25 },
        tab: 'properties',
        selected: { nodes: ['svc1'], edges: [] },
        panelOpen: true,
      },
    )
  })

  it('does not assign a return visit to another diagram when a pending open times out', async () => {
    let finishOpen!: (id: null) => void
    const pending = new Promise<null>((resolve) => { finishOpen = resolve })
    vi.mocked(openVersionAt).mockReturnValueOnce(pending)
    useDiagrams.setState({ id: 'a-present' })
    openTeamRevision({
      id: 'team:2', source: 'team-version', scope: 'team-link', label: 'Version 2',
      at: '2026-12-20T10:00:00Z', summaryLines: [], openable: true,
      teamVersion: { n: 2, share: 'share-a' },
    }, 'a-present')
    useDiagrams.setState({ id: 'b-present' })
    finishOpen(null)
    await pending
    expect(useUi.getState().timelineVisits['b-present']).toBeUndefined()
  })

  it('scopes Return to present to the active revision chain and keeps independent visits separate', async () => {
    const historyTo = vi.fn().mockResolvedValue(undefined)
    const aRev: TimelineRevision = {
      id: 'team:2',
      source: 'team-version',
      scope: 'team-link',
      label: 'A v2',
      at: '2026-12-20T10:00:00Z',
      summaryLines: [],
      teamVersion: { n: 2, share: 'share-a' },
      openable: true,
    }
    const bRev1: TimelineRevision = { ...aRev, id: 'team:1', label: 'B v1', teamVersion: { n: 1, share: 'share-b' } }
    const bRev2: TimelineRevision = { ...aRev, id: 'team:2', label: 'B v2', teamVersion: { n: 2, share: 'share-b' } }

    useDiagrams.setState({ id: 'a-present', trail: [], viewport: { x: 10, y: 20, zoom: 1.1 }, historyTo })
    useUi.setState({ selected: { nodes: ['a1'], edges: [] }, tab: 'review', panelOpen: true })
    vi.mocked(openVersionAt).mockImplementationOnce(async () => {
      useDiagrams.setState({ id: 'a-v2', trail: [], viewport: { x: 0, y: 0, zoom: 1 } })
      return 'a-v2'
    })
    openTeamRevision(aRev, 'a-present')
    await Promise.resolve()

    // Switching via Library to unrelated B must NOT jump back to A on Return to present.
    useDiagrams.setState({ id: 'b-present', trail: [], viewport: { x: 300, y: 400, zoom: 0.75 }, historyTo })
    useUi.setState({ selected: { nodes: ['b1'], edges: [] }, tab: 'properties', panelOpen: false })
    returnFromTimeline('b-present')
    expect(historyTo).not.toHaveBeenCalled()

    // Opening B v1 then hopping to B v2 keeps B's visit separate from A's.
    vi.mocked(openVersionAt).mockImplementationOnce(async () => {
      useDiagrams.setState({ id: 'b-v1', trail: [], viewport: { x: 0, y: 0, zoom: 1 } })
      return 'b-v1'
    })
    openTeamRevision(bRev1, 'b-present')
    await Promise.resolve()
    vi.mocked(openVersionAt).mockImplementationOnce(async () => {
      useDiagrams.setState({ id: 'b-v2', trail: [], viewport: { x: 1, y: 1, zoom: 1 } })
      return 'b-v2'
    })
    openTeamRevision(bRev2, 'b-v1')
    await Promise.resolve()

    returnFromTimeline('b-v2')
    expect(historyTo).toHaveBeenLastCalledWith('b-present', [], null, {
      history: 'replace',
      viewport: { x: 300, y: 400, zoom: 0.75 },
      tab: 'properties',
      selected: { nodes: ['b1'], edges: [] },
      panelOpen: false,
    })

    // Switching back to A's revision copy still restores A's original visit.
    returnFromTimeline('a-v2')
    expect(historyTo).toHaveBeenLastCalledWith('a-present', [], null, {
      history: 'replace',
      viewport: { x: 10, y: 20, zoom: 1.1 },
      tab: 'review',
      selected: { nodes: ['a1'], edges: [] },
      panelOpen: true,
    })
  })

  it('requests a snapshot retry when reselecting an active endpoint after a load error', () => {
    expect(selectTimelineEndpoint('team:1', 'team:1', 'Could not reach the service.')).toEqual({ id: 'team:1', retry: true })
    expect(selectTimelineEndpoint('current', 'current', 'Could not reach the service.')).toEqual({ id: 'current', retry: true })
    expect(selectTimelineEndpoint('team:2', 'team:1', 'Could not reach the service.')).toEqual({ id: 'team:2', retry: false })
    expect(selectTimelineEndpoint('team:1', 'team:1', null)).toEqual({ id: 'team:1', retry: false })
  })
})
