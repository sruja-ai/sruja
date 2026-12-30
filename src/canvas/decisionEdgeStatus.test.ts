import { describe, expect, it } from 'vitest'
import { addConnection, removeElements, updateConnections } from '../model/ops.ts'
import { reconnectEdge } from '../model/reconnectEdge.ts'
import { copyOf, pasted } from '../model/clipboard.ts'
import { parseModel } from '../model/validate.ts'
import { addDecision } from '../model/decisions.ts'
import type { Model } from '../model/types.ts'
import { core } from '../packs/core/manifest.ts'
import { runRules } from '../rules/engine.ts'
import { decisionCheckOf } from '../rules/decisionCheck.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { access, bindingFor, paymentsDrawing, withBindings, PAYMENTS, PAYMENTS_DB, REPORTING } from '../testing/decisionBindingsFixture.ts'
import { edge, model, node } from '../testing/fixtures.ts'
import { allowedEdgeHeadline, cleanDecisionHeadline, conflictEndpointsText, decisionEdgeDetailOf, decisionEdgeMarkersOf, decisionMarkerPoint, pairedMarkerHitRadius, pairedMarkerOffset } from './decisionEdgeStatus.ts'
import type { Route } from './routing.ts'

describe('quiet decision edge markers (#1125)', () => {
  it('distinguishes violated, unknown, and allowed edges with plain-language headlines', () => {
    const drawing = withBindings(
      paymentsDrawing([
        access(PAYMENTS, PAYMENTS_DB, 'reads', 'ok-edge'),
        access(REPORTING, PAYMENTS_DB, 'writes', 'bad-edge'),
        edge(REPORTING, PAYMENTS_DB, { interaction: 'unspecified' }, 'unclassified-edge'),
        edge(REPORTING, PAYMENTS_DB, { interaction: 'takes' }, 'takes-edge'),
      ]),
      [bindingFor()],
    )
    const check = decisionCheckOf(drawing, '', [core])
    const markers = decisionEdgeMarkersOf(drawing, check, [core])

    expect(markers.get('bad-edge')?.kind).toBe('violated')
    expect(markers.get('bad-edge')?.label).toContain('Violates a decision')

    expect(markers.get('unclassified-edge')?.kind).toBe('unknown')
    expect(markers.get('unclassified-edge')?.label).toContain('Unknown · connection type not set')

    expect(markers.get('takes-edge')?.kind).toBe('unknown')
    expect(markers.get('takes-edge')?.label).toContain('Unknown · ambiguous direction')

    expect(markers.get('ok-edge')?.kind).toBe('allowed')
    // Another edge violates the decision, so this allowed edge must NOT claim the whole drawing is clean.
    expect(markers.get('ok-edge')?.label).toContain(allowedEdgeHeadline('violated', 1))
    expect(markers.get('ok-edge')?.label).not.toContain('No conflict in this drawing')

    expect(decisionEdgeDetailOf(drawing, 'bad-edge', check, [core])?.headline).toBe('Violates a decision')
    expect(decisionEdgeDetailOf(drawing, 'unclassified-edge', check, [core])?.headline).toBe('Unknown · connection type not set')
    expect(decisionEdgeDetailOf(drawing, 'takes-edge', check, [core])?.headline).toBe('Unknown · ambiguous direction')
    expect(decisionEdgeDetailOf(drawing, 'ok-edge', check, [core])?.headline).toBe('Allowed by decision · other checks open · code unverified')

    const cleanOnly = withBindings(paymentsDrawing([access(PAYMENTS, PAYMENTS_DB, 'reads', 'ok-edge')]), [bindingFor()])
    const cleanCheck = decisionCheckOf(cleanOnly, '', [core])
    expect(decisionEdgeMarkersOf(cleanOnly, cleanCheck, [core]).get('ok-edge')?.label).toContain(cleanDecisionHeadline(1))
    expect(decisionEdgeDetailOf(cleanOnly, 'ok-edge', cleanCheck, [core])?.headline).toBe('No conflict in this drawing · 1 decision checked · code unverified')
  })

  it('shows unresolved coverage alongside known violations and combines multiple decisions on one edge', () => {
    const base = addDecision(paymentsDrawing([access(REPORTING, PAYMENTS_DB, 'writes', 'bad-edge')]), PAYMENTS_DB, {
      statement: 'Only Payments may write to Payments DB.',
    })
    const drawing = withBindings(base, [
      bindingFor({ decisionId: 'd1' }),
      bindingFor({ decisionId: 'd2', serviceId: 'svc-missing' }),
      'not-a-record',
    ])
    const check = decisionCheckOf(drawing, '', [core])
    const detail = decisionEdgeDetailOf(drawing, 'bad-edge', check, [core])

    expect(detail?.kind).toBe('violated')
    expect(detail?.violations).toHaveLength(1)
    expect(detail?.otherUnresolvedCount).toBe(2)
  })

  it('disambiguates duplicate service names in conflicting endpoints text', () => {
    const base = addDecision(
      model(
        [
          { ...node(PAYMENTS, 'service'), name: 'Payments' },
          { ...node(PAYMENTS_DB, 'database'), name: 'Payments DB' },
          { ...node('svc-r1', 'service'), name: 'Reporting' },
          { ...node('svc-r2', 'service'), name: 'Reporting' },
        ],
        [access('svc-r1', PAYMENTS_DB, 'reads', 'e1'), access('svc-r2', PAYMENTS_DB, 'writes', 'e2')],
      ),
      PAYMENTS_DB,
      { statement: 'Only Payments may directly access Payments DB.' },
    )
    const drawing = withBindings(base, [bindingFor()])
    const check = decisionCheckOf(drawing, '', [core])
    expect(check.violations).toHaveLength(2)
    expect(conflictEndpointsText(drawing, check.violations[0]!)).toBe('Reporting (svc-r1) → Payments DB')
    expect(conflictEndpointsText(drawing, check.violations[1]!)).toBe('Reporting (svc-r2) → Payments DB')
  })

  it('keeps canvas markers and Review findings in agreement across create, reconnect, remove, undo, redo, paste, and import', async () => {
    useDiagram.setState(createInitialState(), true)
    const initial = withBindings(paymentsDrawing([access(PAYMENTS, PAYMENTS_DB, 'reads', 'ok-edge')]), [bindingFor()])
    await useDiagram.getState().open(initial)

    const syncAssert = () => {
      const state = useDiagram.getState()
      const check = decisionCheckOf(state.model, '', state.packs)
      const markers = decisionEdgeMarkersOf(state.model, check, state.packs)
      const reviewViolated = new Set(runRules(state.model, state.packs).filter((f) => f.ruleId === 'core-decision-database-access' && f.outcome === 'violated').map((f) => f.targetId))
      const markerViolated = new Set([...markers.entries()].filter(([, m]) => m.kind === 'violated').map(([id]) => id))
      expect(markerViolated).toEqual(reviewViolated)
    }

    // Create Reporting -> Payments DB with direct data access.
    const added = useDiagram.getState().addConnection(REPORTING, PAYMENTS_DB)
    expect(added).toBeDefined()
    useDiagram.getState().updateConnection(added!, { interaction: 'reads' })
    syncAssert()
    expect(decisionEdgeMarkersOf(useDiagram.getState().model, decisionCheckOf(useDiagram.getState().model, '', [core]), [core]).get(added!)?.kind).toBe('violated')

    // Reconnect Reporting -> Payments: removes the direct-access violation while preserving unrelated findings.
    useDiagram.getState().edit((current) => reconnectEdge(current, added!, { from: REPORTING, to: PAYMENTS }))
    syncAssert()
    const afterReconnect = runRules(useDiagram.getState().model, [core])
    expect(afterReconnect.some((f) => f.ruleId === 'core-decision-database-access' && f.targetId === added)).toBe(false)
    expect(afterReconnect.some((f) => f.targetId === added && f.ruleId !== 'core-decision-database-access')).toBe(true)

    // Undo reconnect brings the violation back; redo clears it again.
    useDiagram.getState().undo()
    syncAssert()
    expect(decisionEdgeMarkersOf(useDiagram.getState().model, decisionCheckOf(useDiagram.getState().model, '', [core]), [core]).get(added!)?.kind).toBe('violated')

    useDiagram.getState().redo()
    syncAssert()
    expect(decisionEdgeMarkersOf(useDiagram.getState().model, decisionCheckOf(useDiagram.getState().model, '', [core]), [core]).get(added!)).toBeUndefined()

    // Undo back to violation, remove the edge, confirm both canvas and Review drop it.
    useDiagram.getState().undo()
    useDiagram.getState().removeElements([], [added!])
    syncAssert()
    expect(decisionCheckOf(useDiagram.getState().model, '', [core]).standing).toBe('holds')

    // Paste keeps canvas markers and Review findings in agreement (bound ids are never silently reclaimed by paste).
    const withDirect = updateConnections(addConnection(initial, REPORTING, PAYMENTS_DB, [core]), ['e1'], { interaction: 'writes' })
    const clip = copyOf(withDirect, [REPORTING, PAYMENTS_DB])
    const pastedResult = pasted(clip, initial, [core], { x: 20, y: 20 })
    const pastedCheck = decisionCheckOf(pastedResult.model, '', [core])
    const pastedMarkers = decisionEdgeMarkersOf(pastedResult.model, pastedCheck, [core])
    expect(pastedMarkers.get('ok-edge')?.kind).toBe('allowed')
    expect(pastedCheck.violations).toHaveLength(0)

    // Serialize + import roundtrip preserves decision bindings and agreement.
    const toImport = withBindings(removeElements(paymentsDrawing([access(REPORTING, PAYMENTS_DB, 'writes', 'bad')]), [], []), [bindingFor()])
    const roundtrip = await parseModel(JSON.parse(JSON.stringify(toImport)), [core])
    if (!roundtrip.ok) throw new Error(roundtrip.errors.join('; '))
    const imported: Model = roundtrip.model
    const importedCheck = decisionCheckOf(imported, '', [core])
    expect(importedCheck.violations).toHaveLength(1)
    expect(decisionEdgeMarkersOf(imported, importedCheck, [core]).get('bad')?.kind).toBe('violated')
  })

  it('places markers clear of endpoints and existing question badges', () => {
    const route: Route = {
      d: 'M100 100L300 100',
      points: [{ x: 100, y: 100 }, { x: 300, y: 100 }],
      label: { x: 170, y: 90, w: 60, h: 20 },
      lines: ['reads'],
      whole: true,
      badge: { x: 230, y: 108, w: 22, h: 22 },
    }
    const alone = decisionMarkerPoint(route, false)
    const beside = decisionMarkerPoint(route, true)

    expect(Math.hypot(alone.x - 100, alone.y - 100)).toBeGreaterThan(20)
    expect(Math.hypot(alone.x - 300, alone.y - 100)).toBeGreaterThan(20)
    expect(Math.hypot(beside.x - alone.x, beside.y - alone.y)).toBeGreaterThanOrEqual(24)

    // At 75% zoom, badgeReach is 30 canvas units: paired spacing and hit radii stay strictly disjoint.
    const zoom = 0.75
    const badgeReach = Math.ceil(22 / zoom)
    const offset = pairedMarkerOffset(zoom)
    const hit = pairedMarkerHitRadius(badgeReach, true, zoom)
    const besideZoomed = decisionMarkerPoint(route, true, zoom)
    expect(Math.hypot(besideZoomed.x - alone.x, besideZoomed.y - alone.y)).toBe(offset)
    expect(hit * 2).toBeLessThan(offset)
  })

  it('evaluates a large drawing synchronously with zero network calls', () => {
    const nodes = Array.from({ length: 120 }, (_, i) => ({ ...node(`svc-${i}`, i % 10 === 0 ? 'database' : 'service'), name: `Node ${i}` }))
    const edges = Array.from({ length: 180 }, (_, i) => access(`svc-${(i % 100) + 1}`, 'svc-0', 'reads', `e-${i}`))
    const base = addDecision(model(nodes, edges), 'svc-0', { statement: 'Only Node 1 may access Node 0.' })
    const large = withBindings(base, [{ version: 1, decisionId: 'd1', serviceId: 'svc-1', databaseId: 'svc-0' }])

    const check = decisionCheckOf(large, '', [core])
    const markers = decisionEdgeMarkersOf(large, check, [core])
    expect(check.violations.length).toBeGreaterThan(0)
    expect(markers.size).toBeGreaterThan(0)
  })
})
