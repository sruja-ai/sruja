import { describe, expect, it } from 'vitest'
import { model, node } from '../testing/fixtures.ts'
import { violatedAbout, WHAT_THE_CLIENT_RECEIVES } from './askedAbout.ts'

/*
 * What the Ask says before a Send (src/panels/AgentAsk.tsx): the binding a picked connection violates, in the names
 * of the drawing and then the ids that travel; and the summary of what the client receives, which has to name them.
 */

const named = (id: string, type: string, name: string) => ({ ...node(id, type), name })
const drawing = model([named('svc-payments', 'service', 'Payments'), named('db-payments', 'database', 'Payments DB'), named('svc-reporting', 'service', 'Reporting')])
const binding = { decisionId: 'd1', databaseId: 'db-payments', serviceId: 'svc-payments', callerId: 'svc-reporting', connectionId: 'e-reporting-reads' }

describe('what the Ask says of a violated binding', () => {
  it('names the decision, the one permitted caller and this connection, by the names on the drawing and then by the ids that travel', () => {
    expect(violatedAbout(drawing, [binding])).toEqual(['Decision d1: only Payments (svc-payments) may reach Payments DB (db-payments) directly; this connection is Reporting (svc-reporting) → Payments DB'])
  })

  it('says nothing without a violation, and falls back to the id for a block the drawing does not name', () => {
    expect(violatedAbout(drawing, [])).toEqual([])
    expect(violatedAbout(drawing, [{ ...binding, callerId: 'svc-gone' }])).toEqual(['Decision d1: only Payments (svc-payments) may reach Payments DB (db-payments) directly; this connection is svc-gone (svc-gone) → Payments DB'])
  })
})

describe('what the client receives', () => {
  it('names the ids of a violated binding beside the decisions, as the prompt carries them', () => {
    expect(WHAT_THE_CLIENT_RECEIVES).toContain('uncertainty labels, applicable decisions, and, for a picked connection that contradicts a decision, the decision, database, service, caller and connection ids.')
  })
})
