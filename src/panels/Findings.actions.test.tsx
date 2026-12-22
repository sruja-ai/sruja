import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { core } from '../packs/core/manifest.ts'
import { mergeFindings, runRules } from '../rules/engine.ts'
import type { Question } from '../rules/engine.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { edge, model, node } from '../testing/fixtures.ts'
import { panelReactHooks, panelTest } from '../testing/panelTest.ts'
import { FindingCard } from './FindingCard.tsx'

// The review moves the view to what a card is about. Nothing here has a view to move.
vi.mock('@xyflow/react', async (original) => ({ ...(await original<typeof import('@xyflow/react')>()), useReactFlow: () => ({}) }))

// The stores are read as they are now, the way a server reads them. The card's own state, effects and refs are kept
// between draws, so that a press on one of its controls can be followed to what it draws next.
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))
vi.mock('react/jsx-dev-runtime', { spy: true })

let phone = false
vi.mock('../state/layout.ts', async (original) => ({
  ...await original<typeof import('../state/layout.ts')>(),
  phoneWindow: () => phone,
}))

/** The card on its own, as the review draws it among the others. */
let question: Question
let putAside = false
function Card() {
  return <FindingCard open={false} onToggle={() => {}} question={question} about={about()} putAside={putAside} nameOf={(id) => names.get(id) ?? id} />
}

const names = new Map([['lb1', 'Load balancer'], ['svc1', 'Service 1'], ['svc2', 'Service 2']])
const about = () => (question.findings.length === 1 ? names.get(question.findings[0]!.targetId) ?? question.findings[0]!.targetId : `${question.findings.length} services`)

const panel = panelTest(() => renderToStaticMarkup(<Card />))
vi.mock('react', async (original) => ({
  ...(await original<typeof import('react')>()),
  ...panelReactHooks(() => panel.slots(), { ref: true }),
}))

const sheets = import.meta.glob<string>(['./inspector.css', './sheets.css', './finding-details.css'], {
  eager: true,
  query: '?raw',
  import: 'default',
})
const escaped = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
/** What the first rule for `selector` says. Nothing, where the sheet has no such rule. */
const ruleOf = (file: 'inspector.css' | 'sheets.css' | 'finding-details.css', selector: string): string =>
  sheets[`./${file}`]?.match(new RegExp(`(?:^|\\n)\\s*${escaped(selector)}\\s*\\{[^}]*\\}`))?.[0] ?? ''

/** A button that says `words` on the page, drawn after the `<svg>` of its icon when it has one. */
const buttonSaying = (html: string, words: string) => html.match(new RegExp(`<button\\b[^>]*>(?:<svg[\\s\\S]*?</svg>)?${escaped(words)}</button>`))?.[0] ?? ''

beforeEach(async () => {
  panel.reset()
  phone = false
  putAside = false
  useDiagram.setState(createInitialState(), true)
  await useDiagram.getState().open(model([node('lb1', 'load-balancer'), node('svc1', 'service')], [edge('lb1', 'svc1')]))
  useUi.setState({ panelOpen: true, tab: 'review', selected: { nodes: [], edges: [] }, toasts: [], reviewOpen: [], reviewFocus: null })
  question = mergeFindings(runRules(useDiagram.getState().model, [core]))[0]!
})

afterEach(() => {
  panel.dispose()
  vi.unstubAllGlobals()
})

describe('the actions of a question card', () => {
  it('sets Answer and Put aside in a row under the question, said in words, where nothing hides them', () => {
    const html = panel.draw()

    // Under the question, in the order a finger or the Tab key meets them: the way into the why, then the two actions.
    const row = html.indexOf('class="finding__row"')
    expect(row).toBeGreaterThan(html.indexOf('class="finding__question"'))
    expect(row).toBeLessThan(html.indexOf('aria-label="Answer with a comment"'))
    expect(html.indexOf('aria-label="Answer with a comment"')).toBeLessThan(html.indexOf('aria-label="Put this question aside"'))
    // The words are on the page, beside the icons; the names a screen reader gives are the ones it was given before.
    expect(buttonSaying(html, 'Answer')).toContain('aria-label="Answer with a comment"')
    expect(buttonSaying(html, 'Put aside')).toContain('aria-label="Put this question aside"')
    // At rest: no rule takes the buttons out of the row, fades them or waits for a hover to show them.
    const inspector = sheets['./inspector.css'] ?? ''
    expect(ruleOf('inspector.css', '.finding__action')).not.toMatch(/position:\s*absolute/)
    expect(inspector).not.toMatch(/\.finding__action[^{]*\{[^}]*opacity:\s*0/)
    expect(inspector).not.toMatch(/\.finding:hover \.finding__action/)
    // The head keeps no room for them, so it is as wide at rest as it is under a hover.
    expect(ruleOf('inspector.css', '.finding__top')).not.toMatch(/padding-right/)
    expect(sheets['./sheets.css'] ?? '').not.toMatch(/\.finding__action--answer\s*\{[^}]*right:/)
  })

  it('makes each of them no smaller than a control, which is a finger where a finger is the pointer', () => {
    const action = ruleOf('inspector.css', '.finding__action')
    expect(action).toMatch(/min-height:\s*var\(--control-s\);/)
    expect(action).toMatch(/min-width:\s*var\(--control-s\);/)
  })

  it('gives a question about several things the same two actions, and a question put aside its way back', async () => {
    // Two calls with no timeout chosen: the rules ask one question of both, as they do of several things.
    useDiagram.setState(createInitialState(), true)
    await useDiagram.getState().open(model([node('svc1', 'service'), node('db1', 'database'), node('c1', 'cache')], [edge('svc1', 'db1'), edge('svc1', 'c1')]))
    question = mergeFindings(runRules(useDiagram.getState().model, [core])).find((own) => own.findings.length > 1)!
    expect(question.findings.length).toBeGreaterThan(1)
    putAside = false
    const several = panel.draw()
    expect(buttonSaying(several, 'Answer')).toContain('aria-label="Answer these with a comment"')
    expect(buttonSaying(several, 'Put aside')).toContain(`aria-label="Put these ${question.findings.length} questions aside"`)

    putAside = true
    const aside = panel.draw()
    expect(buttonSaying(aside, 'Bring back')).toContain(`aria-label="Bring these ${question.findings.length} questions back"`)
    expect(aside).not.toContain('aria-label="Answer')
  })
})
