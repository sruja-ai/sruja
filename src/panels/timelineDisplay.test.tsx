import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { installCatalog, translatorFor } from '../i18n/catalog.ts'
import { esMessages } from '../i18n/messages.es.ts'
import type { TimelineRevision } from '../io/timeline.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { createDiagramsState, useDiagrams } from '../state/diagrams.ts'
import { useUi } from '../state/ui.ts'
import { model, node } from '../testing/fixtures.ts'
import { buildRevisionDisplays, editRouteMessageKey, restoreEffectText, singleVersionHintKey } from './timelineDisplay.ts'
import { RestoreVersion } from './LocalVersions.tsx'
import { TimelineRevisionList } from './TimelineRevisionList.tsx'

vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))
vi.mock('./useLocalVersions.ts', () => ({ useLocalVersions: vi.fn(() => ({ rows: [], setRows: () => {}, error: '' })) }))

import { useLocalVersions } from './useLocalVersions.ts'
import { TimelineDialog } from './TimelineDialog.tsx'

const words = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
const en = translatorFor('en')
const es = translatorFor('es')

describe('timelineDisplay (#983 and #984)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(useLocalVersions).mockReturnValue({ rows: [], setRows: () => {}, error: '' })
    useDiagram.setState(createInitialState(), true)
    useDiagrams.setState(createDiagramsState(), true)
    useUi.setState({ timeline: false, viewOnly: false, overview: false, presenting: null, staleTab: null, timelineVisits: {} })
  })

  it('distinguishes rapid same-name saves within the same second chronologically', () => {
    const at = '2026-12-30T14:06:12.000Z'
    const revisions: TimelineRevision[] = [
      { id: 'current', source: 'current', scope: 'diagram', label: 'Current working copy', at, summaryLines: [], openable: true },
      { id: 'local:c', source: 'local', scope: 'diagram', label: 'Checkpoint', at, summaryLines: [], openable: false, localKind: 'named' },
      { id: 'local:b', source: 'local', scope: 'diagram', label: 'Checkpoint', at, summaryLines: [], openable: false, localKind: 'named' },
      { id: 'local:a', source: 'local', scope: 'diagram', label: 'Checkpoint', at, summaryLines: [], openable: false, localKind: 'named' },
    ]

    const displays = buildRevisionDisplays(revisions, en)
    expect(displays.get('current')?.label).toBe('Current working copy')
    expect(displays.get('current')?.accessibleName).toBe('Current working copy')
    expect(displays.get('local:a')?.label).toBe('Checkpoint (#1)')
    expect(displays.get('local:b')?.label).toBe('Checkpoint (#2)')
    expect(displays.get('local:c')?.label).toBe('Checkpoint (#3)')

    const names = ['local:a', 'local:b', 'local:c'].map(id => displays.get(id)!.accessibleName)
    expect(new Set(names).size).toBe(3)
    for (const name of names) {
      expect(name).toMatch(/Checkpoint \(#\d\) · .+12/)
    }

    const html = renderToStaticMarkup(
      <TimelineRevisionList
        revisions={revisions}
        displays={displays}
        effectiveFromId="local:c"
        effectiveToId="current"
        hasHistory
        awayFromPresent={false}
        revealId={null}
        onRevealed={() => {}}
        onOpen={() => {}}
        onChooseFrom={() => {}}
        onChooseTo={() => {}}
      />,
    )
    expect(html).toContain(`aria-label="Compare from ${displays.get('local:a')!.accessibleName}"`)
    expect(html).toContain(`aria-label="Compare from ${displays.get('local:b')!.accessibleName}"`)
    expect(html).toContain(`aria-label="Compare from ${displays.get('local:c')!.accessibleName}"`)
    expect(html).toContain(`aria-label="Compare to ${displays.get('local:c')!.accessibleName}"`)
  })

  it('distinguishes automatic saves and backups with badges and chronological numbers', () => {
    const revisions: TimelineRevision[] = [
      { id: 'local:a2', source: 'local', scope: 'diagram', label: 'Automatic save', at: '2026-12-30T14:10:00Z', summaryLines: [], openable: false, localKind: 'automatic' },
      { id: 'local:a1', source: 'local', scope: 'diagram', label: 'Automatic save', at: '2026-12-30T14:00:00Z', summaryLines: [], openable: false, localKind: 'automatic' },
      { id: 'local:b1', source: 'local', scope: 'diagram', label: 'Before restore', at: '2026-12-30T14:05:00Z', summaryLines: [], openable: false, localKind: 'backup' },
    ]
    const displays = buildRevisionDisplays(revisions, en)
    expect(displays.get('local:a1')).toMatchObject({ label: 'Automatic save (#1)', kindBadge: 'Automatic', collides: true })
    expect(displays.get('local:a2')).toMatchObject({ label: 'Automatic save (#2)', kindBadge: 'Automatic', collides: true })
    expect(displays.get('local:b1')).toMatchObject({ label: 'Before restore', kindBadge: 'Backup', collides: false })

    installCatalog('es', esMessages)
    const esDisplays = buildRevisionDisplays(revisions, es)
    expect(esDisplays.get('local:a1')?.kindBadge).toBe('Automático')
    expect(esDisplays.get('local:b1')?.kindBadge).toBe('Respaldo')
  })

  it('disambiguates a local version given the same label as Current working copy', () => {
    const revisions: TimelineRevision[] = [
      { id: 'current', source: 'current', scope: 'diagram', label: 'Current working copy', at: '2026-12-30T14:00:00Z', summaryLines: [], openable: true },
      { id: 'local:1', source: 'local', scope: 'diagram', label: 'Current working copy', at: '2026-12-30T13:59:00Z', summaryLines: [], openable: false },
    ]
    const displays = buildRevisionDisplays(revisions, en)
    expect(displays.get('current')?.accessibleName).toBe('Current working copy (Current copy)')
    expect(displays.get('local:1')?.accessibleName).toBe('Current working copy (This browser)')
  })

  it('returns the exact route to editing for phone/desktop overview/canvas and suppresses it when unavailable', () => {
    expect(editRouteMessageKey({ viewOnly: true, presenting: false, staleTab: false, phone: true, overviewOpen: true })).toBe('history.editRoute.phoneOverview')
    expect(editRouteMessageKey({ viewOnly: true, presenting: false, staleTab: false, phone: true, overviewOpen: false })).toBe('history.editRoute.phoneCanvas')
    expect(editRouteMessageKey({ viewOnly: true, presenting: false, staleTab: false, phone: false, overviewOpen: true })).toBe('history.editRoute.desktopOverview')
    expect(editRouteMessageKey({ viewOnly: true, presenting: false, staleTab: false, phone: false, overviewOpen: false })).toBe('history.editRoute.desktopCanvas')
    expect(editRouteMessageKey({ viewOnly: true, presenting: true, staleTab: false, phone: true, overviewOpen: true })).toBeNull()
    expect(editRouteMessageKey({ viewOnly: true, presenting: false, staleTab: true, phone: false, overviewOpen: false })).toBeNull()
    expect(editRouteMessageKey({ viewOnly: false, presenting: false, staleTab: false, phone: false, overviewOpen: false })).toBeNull()
  })

  it('explains how to get a second version instead of asking to pick two', () => {
    expect(singleVersionHintKey({ teamStatus: 'loading', editable: true, awayFromPresent: false, viewOnly: false, presenting: false, staleTab: false })).toBe('history.single.loading')
    expect(singleVersionHintKey({ teamStatus: 'idle', editable: true, awayFromPresent: false, viewOnly: false, presenting: false, staleTab: false })).toBe('history.single.editable')
    expect(singleVersionHintKey({ teamStatus: 'idle', editable: false, awayFromPresent: false, viewOnly: true, presenting: false, staleTab: false })).toBe('history.single.viewOnly')
    expect(singleVersionHintKey({ teamStatus: 'idle', editable: false, awayFromPresent: false, viewOnly: true, presenting: true, staleTab: false })).toBe('history.single.unavailable')
    expect(singleVersionHintKey({ teamStatus: 'idle', editable: false, awayFromPresent: false, viewOnly: false, presenting: false, staleTab: true })).toBe('history.single.unavailable')
  })

  it('shows Changes summary before Restore and never turns editing on when opened view-only', async () => {
    const base = { ...model([node('svc1', 'service')]), layout: { svc1: { x: 10, y: 10, w: 120, h: 60 } } }
    const moved = { ...base, layout: { svc1: { x: 80, y: 10, w: 120, h: 60 } } }
    await useDiagram.getState().open(moved)
    useDiagrams.setState({ id: 'open-copy' })
    vi.mocked(useLocalVersions).mockReturnValue({
      rows: [{
        id: 'local:1', source: 'local', scope: 'diagram', label: 'Checkpoint',
        at: '2026-12-30T14:00:00Z', model: base, summaryLines: [], openable: false, localKind: 'named',
      }],
      setRows: () => {},
      error: '',
    })

    // Editable: Changes section appears before Restore this version button.
    useUi.setState({ timeline: true, viewOnly: false, presenting: null, staleTab: null })
    const editableHtml = renderToStaticMarkup(<TimelineDialog />)
    expect(editableHtml.indexOf('aria-label="Changes between revisions"')).toBeGreaterThan(-1)
    expect(editableHtml.indexOf('Restore this version')).toBeGreaterThan(editableHtml.indexOf('aria-label="Changes between revisions"'))
    expect(words(editableHtml)).toContain('Layout changed')

    // View-only: opening history leaves viewOnly true and shows toolbar route on desktop.
    useUi.setState({ timeline: true, viewOnly: true, overview: false, presenting: null, staleTab: null })
    const viewOnlyHtml = renderToStaticMarkup(<TimelineDialog />)
    expect(useUi.getState().viewOnly).toBe(true)
    expect(words(viewOnlyHtml)).toContain('choose Edit diagram in the toolbar')
    expect(viewOnlyHtml).not.toContain('Restore this version')

    // Presenting while viewOnly: never suggests Edit diagram.
    useUi.setState({ timeline: true, viewOnly: true, presenting: { flowId: 'f1', index: 0, away: null }, staleTab: null })
    const presentingHtml = renderToStaticMarkup(<TimelineDialog />)
    expect(words(presentingHtml)).not.toContain('Edit diagram')
    expect(words(presentingHtml)).toContain('Editing is unavailable right now')
  })

  it('never tells the reader to choose two versions on a single-version legacy checked diagram', async () => {
    await useDiagram.getState().open({
      ...model([node('svc1', 'service')]),
      checked: { by: 'Asha', at: '2026-12-01' },
    })
    useUi.setState({ timeline: true, viewOnly: false })
    const text = words(renderToStaticMarkup(<TimelineDialog />))
    expect(text).toContain('Only one version exists so far.')
    expect(text).not.toContain('Choose two available versions to compare them.')
  })

  it('says what restoring does to the current copy, so a block added since is one it removes', () => {
    const saved = model([node('a', 'service')])
    const now = model([node('a', 'service'), node('b', 'cache'), node('c', 'database')])
    expect(restoreEffectText(now, saved, en)).toBe('2 removed')
    expect(restoreEffectText(saved, now, en)).toBe('2 added')
  })

  it.each([
    ['a decision', { decisions: [{ id: 'd1', target: 'a', statement: 'Use queue', status: 'accepted' as const }] }, 'Decisions changed', 'Cambiaron las decisiones'],
    ['a flow', { flows: [{ id: 'f1', name: 'Pay', steps: [] }] }, 'Flows changed', 'Cambiaron los flujos'],
    ['the challenge', { challenge: 'Handle a sale' }, 'Other details changed', 'Cambiaron otros detalles'],
    ['a layer', { layers: [{ id: 'l1', name: 'Edge' }] }, 'Other details changed', 'Cambiaron otros detalles'],
  ])('never hides that a restore replaces %s', (_case, extra, english, spanish) => {
    const saved = model([node('a', 'service')])
    const now = { ...saved, ...extra } as typeof saved
    expect(restoreEffectText(now, saved, en)).toBe(english)
    expect(restoreEffectText(now, saved, es)).toBe(spanish)
  })

  it('does not report a detail that is only unset in one copy and empty in the other', () => {
    const saved = model([node('a', 'service')])
    expect(restoreEffectText({ ...model([node('b', 'service')]), flows: [], challenge: '' }, saved, en)).not.toMatch(/Flows|Other/)
  })

  it('names a change to a kept block or connection the counts leave out, beside one they include', () => {
    const saved = { ...model([node('a', 'service'), node('b', 'cache')]), edges: [{ id: 'e1', from: 'a', to: 'b', props: {} }] } as ReturnType<typeof model>
    const linked = saved.nodes.map((one) => (one.id === 'a' ? { ...one, externalLinks: [{ label: 'Runbook', url: 'https://example.com' }] } : one))
    const added = node('c', 'database')
    expect(restoreEffectText({ ...saved, nodes: [...saved.nodes, added] }, saved, en)).toBe('1 removed')
    expect(restoreEffectText({ ...saved, nodes: [...linked, added] } as typeof saved, saved, en)).toBe('1 removed, Other details changed')
    const redrawn = saved.edges.map((edge) => ({ ...edge, bend: 12 }))
    expect(restoreEffectText({ ...saved, nodes: [...saved.nodes, added], edges: redrawn } as typeof saved, saved, en)).toBe('1 removed, Other details changed')
    expect(restoreEffectText({ ...saved, nodes: saved.nodes.map((one) => ({ ...one, name: `${one.name} 2` })) }, saved, en)).toBe('2 renamed')
  })

  it.each(['error', 'signed-out'] as const)('does not claim only one version exists when team versions are %s', (teamStatus) => {
    for (const editable of [true, false]) {
      const key = singleVersionHintKey({ teamStatus, editable, awayFromPresent: false, viewOnly: !editable, presenting: false, staleTab: false })
      expect(en(key)).toBe('Only the current copy is available here. Published team versions have not loaded, so there may be more.')
    }
  })

  it('says so when the version already matches the current copy', () => {
    const saved = model([node('a', 'service')])
    expect(restoreEffectText(saved, { ...saved, flows: [] }, en)).toBe('Nothing. It matches this version.')
  })

  it('offers the restore from its own button', () => {
    expect(renderToStaticMarkup(
      <RestoreVersion id="d1" model={model([node('a', 'service')])} snapshot={model([node('b', 'service')])} label="Checkpoint (#2)" />,
    )).toContain('Restore this version')
  })
})
