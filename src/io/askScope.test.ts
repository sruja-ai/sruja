import { describe, expect, it } from 'vitest'
import { loadReportingReroute } from './exampleProposal.ts'
import { askScope } from './askScope.ts'

/*
 * What an Ask is about, as the page discloses it before a Send and as the link builds the prompt from it
 * (cli/src/link/askPrompt.ts). On the shipped "Reporting reroute" example, whose Reporting → Payments DB
 * connection contradicts bound decision d1, the binding is named by the stable ids a reroute has to satisfy.
 */

describe('the scope of an Ask', () => {
  it('names the binding a selected violating connection contradicts', async () => {
    const scope = askScope(await loadReportingReroute(), { nodes: [], edges: ['e-reporting-reads'] })
    expect(scope.violated).toEqual([{ decisionId: 'd1', databaseId: 'db-payments', serviceId: 'svc-payments', callerId: 'svc-reporting', connectionId: 'e-reporting-reads' }])
  })

  it('reports no violation when the selected connection breaks no decision', async () => {
    const model = await loadReportingReroute()
    // The orders call never reaches the bound database, and the permitted service reaches it as the decision allows.
    expect(askScope(model, { nodes: [], edges: ['e-orders-call'] }).violated).toEqual([])
    expect(askScope(model, { nodes: [], edges: ['e-payments-writes'] }).violated).toEqual([])
  })

  it('names no violation for a conflicting connection only joined to a picked block, since the person did not pick it', async () => {
    // The database is picked, so the conflicting connection is context; a violation is about a connection the person picked.
    const scope = askScope(await loadReportingReroute(), { nodes: ['db-payments'], edges: [] })
    expect(scope.joined.map(edge => edge.id)).toContain('e-reporting-reads')
    expect(scope.violated).toEqual([])
  })

  it('carries the words of a contradicted decision with its ids, whatever block the decision is recorded against', async () => {
    // d1 is recorded against Orders API: neither the database nor an end of the picked connection, so nothing else brings its words.
    const example = await loadReportingReroute()
    const model = { ...example, decisions: example.decisions?.map(item => item.id === 'd1' ? { ...item, target: 'svc-orders' } : item) }
    const scope = askScope(model, { nodes: [], edges: ['e-reporting-reads'] })
    expect(scope.violated.map(one => one.decisionId)).toEqual(['d1'])
    expect(scope.decisions.map(item => item.id)).toEqual(['d1'])
  })
})
