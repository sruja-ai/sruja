import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { model, node } from '../testing/fixtures.ts'
import type { ModelEdge } from '../model/types.ts'
import { useAgentAsk } from '../state/agentAsk.ts'
import { useAgentLink } from '../state/agentLink.ts'
import { createDiagramsState, useDiagrams } from '../state/diagrams.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { AgentAsk } from './AgentAsk.tsx'

/*
 * The deliberate Ask: it shows what will leave the page before the person sends, and only a Send
 * sends. Drawn to static markup, as the other panels are in their tests.
 */

// A server draws from the state as it was made; the stores are read as they are now instead.
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))

const REVISION = `sha256:${'a'.repeat(64)}`
const edge = (id: string, from: string, to: string, props: ModelEdge['props'] = {}): ModelEdge => ({ id, from, to, props })
const block = (id: string, type: string, name: string, props: ModelEdge['props'] = {}) => ({ ...node(id, type, props), name })
const drawing = model(
  [block('reporting', 'service', 'Reporting', { instances: 2 }), block('payments', 'database', 'Payments DB', { replicas: 1 }), block('audit', 'service', 'Audit')],
  [edge('read', 'reporting', 'payments', { retries: 3 }), edge('log', 'payments', 'audit', {})],
)
const withDecision: typeof drawing = { ...drawing, decisions: [{ id: 'd1', target: 'read', statement: 'Only Payments may reach the database directly.', context: 'After the incident.', status: 'accepted', date: '2026-11-02' }] }

const text = () => renderToStaticMarkup(<AgentAsk />)
const strip = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()

describe('the Ask on the agent link', () => {
  beforeEach(() => {
    useDiagram.setState({ ...createInitialState(), model: withDecision }, true)
    useDiagrams.setState(createDiagramsState(), true)
    useDiagrams.setState({ id: 'orders', name: 'orders' })
    useAgentAsk.setState({ isOpen: false, turn: null, refusal: null, isSending: false })
    useUi.getState().select({ nodes: [], edges: ['read'] })
  })

  it('is drawn only when the link has a client and the person allowed sharing, and sends nothing by being drawn', () => {
    useAgentLink.setState({ status: 'off', isAllowed: false, client: null, fileName: 'orders.json', diagramId: 'orders', revision: null })
    expect(text()).toBe('')
    useAgentLink.setState({ status: 'linked', isAllowed: false, client: { name: 'Codex', access: 'in /p' } })
    expect(text()).toBe('')
    useAgentLink.setState({ isAllowed: true, client: null })
    expect(text()).toBe('')
    useAgentLink.setState({ client: { name: 'Codex', access: 'in /p' } })
    expect(strip(text())).toMatch(/Ask/)
    expect(useAgentAsk.getState()).toMatchObject({ isOpen: false, turn: null })
  })

  it('shows, before anything is sent, the client, what is picked, the decision about it, the diagram with its unsaved changes, what the client receives, and what it may reach', () => {
    useAgentLink.setState({ status: 'linked', isAllowed: true, client: { name: 'Codex', access: 'Codex runs in /work/project, read-only.' }, fileName: 'orders.json', diagramId: 'orders', revision: REVISION })
    useAgentAsk.setState({ isOpen: true })
    const shown = strip(text())
    expect(shown).toContain('Ask Codex')
    expect(shown).toContain('Reporting → Payments DB')
    expect(shown).toContain('Only Payments may reach the database directly.')
    expect(shown).toContain('2026-11-02')
    expect(shown).toContain('orders.json, with your unsaved changes')
    expect(shown).toContain('Your question, the selected blocks and connections with their names, types, properties and notes')
    // What the client may reach beyond the diagram is said apart, and that each send is one turn.
    expect(shown).toContain('Codex runs in /work/project, read-only.')
    expect(shown).toMatch(/billed|one turn/)
    // Nothing of a block only named by the connection is said as selected, and nothing was sent.
    expect(shown).not.toContain('Audit')
    expect(strip(text())).not.toContain('Stop')
  })

  it('says when no decision is recorded on the selection', () => {
    useDiagram.setState({ model: drawing })
    useAgentLink.setState({ status: 'linked', isAllowed: true, client: { name: 'Codex', access: 'in /p' }, fileName: 'orders.json', diagramId: 'orders', revision: REVISION })
    useAgentAsk.setState({ isOpen: true })
    expect(strip(text())).toContain('No decision is recorded on the selection.')
  })

  it('offers Stop and no Send while the turn runs, shows what the client did, and then the answer', () => {
    useAgentLink.setState({ status: 'linked', isAllowed: true, client: { name: 'Codex', access: 'in /p' }, fileName: 'orders.json', diagramId: 'orders', revision: REVISION })
    useAgentAsk.setState({ isOpen: true, turn: { requestId: 'ask-1', baseRevision: REVISION, state: 'running', progress: ['Running: ls architecture'], answer: null, reason: null, usage: null, diagramId: 'orders' } })
    const running = strip(text())
    expect(running).toContain('Codex is thinking')
    expect(running).toContain('Running: ls architecture')
    expect(running).toContain('Stop')
    expect(running).not.toMatch(/Send/)
    useAgentAsk.setState({ refusal: 'Could not confirm Stop.' })
    expect(text()).toContain('role="alert">Could not confirm Stop.')

    useAgentAsk.setState({ turn: { requestId: 'ask-1', baseRevision: REVISION, state: 'answered', progress: [], answer: 'Through an event stream.', reason: null, usage: { inputTokens: 1200, outputTokens: 80 }, diagramId: 'orders' } })
    const answered = strip(text())
    expect(answered).toContain('Through an event stream.')
    expect(answered).toContain('1,200')
    expect(answered).toContain('80')
    expect(answered).toMatch(/Ask again/)
  })

  it.each([
    ['proposed', 'proposed a change', ''],
    ['refused', 'declined', 'That is not in the drawing.'],
    ['error', 'did not finish', 'not signed in'],
    ['stale', 'changed', ''],
    ['timed-out', 'longer than', ''],
    ['cancelled', 'stopped', ''],
  ] as const)('says what came of a turn that %s', (state, word, detail) => {
    useAgentLink.setState({ status: 'linked', isAllowed: true, client: { name: 'Codex', access: 'in /p' }, fileName: 'orders.json', diagramId: 'orders', revision: REVISION })
    useAgentAsk.setState({ isOpen: true, turn: { requestId: 'ask-1', baseRevision: REVISION, state, progress: [], answer: null, reason: detail || null, usage: null, diagramId: 'orders' } })
    const shown = strip(text())
    expect(shown, state).toContain(word)
    if (detail) expect(shown).toContain(detail)
  })

  it('does not show an answer on another diagram, and offers the one it was asked of', () => {
    useAgentLink.setState({ status: 'linked', isAllowed: true, client: { name: 'Codex', access: 'in /p' }, fileName: 'orders.json', diagramId: 'orders', revision: REVISION })
    useAgentAsk.setState({ isOpen: true, turn: { requestId: 'ask-1', baseRevision: REVISION, state: 'answered', progress: [], answer: 'Through an event stream.', reason: null, usage: null, diagramId: 'orders' } })
    useDiagrams.setState({ id: 'other', name: 'other' })
    expect(useAgentAsk.getState().turn).toBeNull()
    useAgentAsk.setState({ isOpen: true })
    const shown = strip(text())
    expect(shown).not.toContain('Through an event stream.')
    expect(shown).toContain('orders.json')
  })

  it('says why a send was refused', () => {
    useAgentLink.setState({ status: 'linked', isAllowed: true, client: { name: 'Codex', access: 'in /p' }, fileName: 'orders.json', diagramId: 'orders', revision: REVISION })
    useAgentAsk.setState({ isOpen: true, refusal: 'the diagram changed since you looked' })
    expect(strip(text())).toContain('the diagram changed since you looked')
  })
})
