import { jsxDEV } from 'react/jsx-dev-runtime'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { assistantOptions, hostedAsk } from '../io/portalAssistant.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { model, node } from '../testing/fixtures.ts'
import { panelTest } from '../testing/panelTest.ts'
import { Conversation } from './AssistantPanel.tsx'

/*
 * The panel is the one place a draft, a question about the diagram and the copy-and-paste agent meet.
 * What cannot be seen in a server draw — what is sent, and what a fresh chat keeps out — is read from
 * the state the draws leave behind. The look of a pressed and an unusable control is checked in the
 * browser; here only the wiring of the unusable control is.
 */

const sharing = vi.hoisted(() => ({ on: false }))

vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))
vi.mock('react/jsx-dev-runtime', { spy: true })
vi.mock('react', async (original) => ({
  ...(await original<typeof import('react')>()),
  ...(await import('../testing/panelTest.ts')).panelReactHooks(() => panel.slots(), { ref: true }),
}))
vi.mock('../io/openRouter.ts', () => ({
  accountChange: Object.assign(new EventTarget(), { aborted: false }),
  ask: vi.fn(async () => 'an answer'),
  connect: vi.fn(async () => {}),
  connected: () => false,
  disconnect: vi.fn(),
  validModel: (value: string) => value.includes('/'),
}))
vi.mock('../io/shareRequest.ts', () => ({ sharingOn: () => sharing.on }))
vi.mock('../io/firebaseAuth.ts', async (original) => ({
  ...(await original<typeof import('../io/firebaseAuth.ts')>()),
  firebaseAuth: () => ({ available: false, current: () => null, whenChanged: () => () => {} }),
  ownerOf: () => '',
}))
vi.mock('../state/teamLinks.ts', () => ({
  originOf: () => null,
  subscribeTeamLinks: () => () => {},
}))
vi.mock('../io/portalAssistant.ts', async (original) => ({
  ...(await original<typeof import('../io/portalAssistant.ts')>()),
  assistantOptions: vi.fn(),
  hostedAsk: vi.fn(),
}))
vi.mock('../mcp/DraftPreview.tsx', () => ({
  Preview: ({ draft }: { draft: { title: string } }) => <div>preview:{draft.title}</div>,
}))

const panel = panelTest(() => renderToStaticMarkup(<Conversation user={null} visible close={() => {}} />))
const settled = async () => {
  await new Promise<void>((resolve) => setTimeout(resolve, 5))
  return panel.draw()
}

type Field = { name?: string; value?: string; checked?: boolean; onChange: (event: { target: { value?: string; checked?: boolean } }) => void }

function field(name: string): Field {
  const hit = vi.mocked(jsxDEV).mock.calls.find(([tag, props]) =>
    (tag === 'input' || tag === 'select' || tag === 'textarea') && (props as Field).name === name)
  if (!hit) throw new Error(`Missing field: ${name}`)
  return hit[1] as Field
}

const write = (name: string, value: string) => {
  field(name).onChange({ target: { value } })
  return panel.draw()
}

beforeEach(() => {
  sharing.on = false
  vi.stubGlobal('window', { addEventListener: vi.fn(), removeEventListener: vi.fn() })
  useDiagram.setState(createInitialState(), true)
  useDiagram.setState({ model: model([node('orders', 'service')]) })
  useDiagrams.setState({ id: 'orders' })
  useUi.setState({ selected: { nodes: ['orders'], edges: [] } })
  panel.reset()
})

afterEach(() => {
  panel.dispose()
  vi.unstubAllGlobals()
})

describe('the Ask AI conversation', () => {
  it('starts with no context even when a block is selected, and says what that means', () => {
    const html = panel.draw()
    expect(html).toContain('Exclude current diagram')
    expect(html).not.toContain('No current diagram')
    // The excluded diagram is not sent by scope, but an included turn can still carry its details.
    expect(html).toContain('The current diagram is excluded. The previous question and answer, if included, can still carry details from it.')
    expect(html).toContain('For a question about your selection, choose Selected blocks and check the preview.')
    expect(html).toContain('No diagram context included. Leave out secrets.')
    expect(html).not.toContain('Context to copy')
    expect(html).not.toContain('Context to send')
    // The agent route stays discoverable from the panel whatever model is chosen.
    expect(html).toContain('Connect via MCP')
  })

  it('carries the same caveat when no block is selected', () => {
    useUi.setState({ selected: { nodes: [], edges: [] } })
    const html = panel.draw()
    expect(html).toContain('The previous question and answer, if included, can still carry details from it.')
    expect(html).not.toContain('For a question about your selection')
    expect(html).toContain('Selected blocks (0)')
  })

  it('sends the selected block only after it is chosen by name', () => {
    panel.draw()
    expect(write('assistant-scope', 'selection')).toContain('1. &quot;orders&quot; (&quot;service&quot;)')
    // Choosing the whole diagram or none again keeps the preview exact; the choice stays with the person.
    expect(write('assistant-scope', 'diagram')).toContain('1. &quot;orders&quot; (&quot;service&quot;)')
    expect(write('assistant-scope', 'none')).toContain('No diagram context included.')
  })

  it('keeps a new chat free of the context and question before it', () => {
    panel.draw()
    write('assistant-scope', 'selection')
    write('assistant-question', 'What could break?')
    expect(panel.draw()).toContain('1. &quot;orders&quot;')
    panel.reset()
    useDiagrams.setState({ id: 'other' })
    const fresh = panel.draw()
    expect(fresh).toContain('Exclude current diagram')
    expect(fresh).not.toContain('&quot;orders&quot;')
    expect(field('assistant-question').value).toBe('')
  })

  it('leaves an unready copy disabled until the question is written', () => {
    panel.draw()
    expect(panel.button('Copy prompt').disabled).toBe(true)
    write('assistant-question', 'What could break?')
    expect(panel.button('Copy prompt').disabled).not.toBe(true)
  })

  it('names a sample as a local example, and a generated answer as a proposal to check', async () => {
    sharing.on = true
    vi.mocked(assistantOptions).mockResolvedValue({ providers: [{ id: 'anthropic', model: 'example' }], mode: 'workspace' })
    vi.mocked(hostedAsk).mockResolvedValue(JSON.stringify({
      title: 'Queue proposal', proposal: 'Decouple receipts from checkout.',
      blocks: [{ id: 'q', name: 'Queue', type: 'queue' }], connections: [],
    }))
    await settled()
    await settled()
    const sample = panel.click('Try sample draft')
    expect(sample).toContain('Sample proposal · no AI request')
    expect(sample).toContain('A built-in example to look at here.')
    expect(sample).toContain('preview:Order receipts')
    // The sample region is focusable and named, so opening it can hand it the focus.
    expect(sample).toContain('tabindex="-1"')
    expect(sample).toContain('aria-label="Sample proposal"')

    panel.click('Hide sample')
    write('assistant-question', 'Design the queue')
    panel.click('Draft a diagram')
    panel.click('Generate proposal')
    await settled()
    const proposal = panel.draw()
    expect(proposal).toContain('Proposed diagram · check before opening')
    expect(proposal).toContain('preview:Queue proposal')
    expect(proposal).toContain('aria-label="Proposed diagram"')
    expect(proposal).not.toContain('no AI request')
    // With a hosted model the agent route stays discoverable beside the copy-and-paste one.
    expect(proposal).toContain('Connect via MCP')
    // The safe default held at the boundary: nothing but the question went to the provider.
    expect(vi.mocked(hostedAsk).mock.calls[0]?.[1]?.context).toBe('')
  })
})
