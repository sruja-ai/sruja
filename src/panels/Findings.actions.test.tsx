import { jsxDEV } from 'react/jsx-dev-runtime'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { core } from '../packs/core/manifest.ts'
import { downloadDesignNotes } from '../io/designNotes.ts'
import { mergeFindings, presentationKey, questionKey, runRules } from '../rules/engine.ts'
import type { Question } from '../rules/engine.ts'
import { findingKey } from '../rules/types.ts'
import type { Props } from '../model/types.ts'
import type { ReviewReturn } from '../state/uiReview.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { edge, model, node } from '../testing/fixtures.ts'
import { copyText } from '../io/systemClipboard.ts'
import type { Control } from '../testing/panelTest.ts'
import { label, panelReactHooks, panelTest } from '../testing/panelTest.ts'
import { FindingCard } from './FindingCard.tsx'
import { Findings } from './Findings.tsx'
import { returnWordOf } from './reviewReturn.ts'

// The notes go to the browser's downloads, which nothing here has. What is said when they go is what is followed.
vi.mock('../io/designNotes.ts', async (original) => ({
  ...(await original<typeof import('../io/designNotes.ts')>()),
  downloadDesignNotes: vi.fn(),
}))

// The review moves the view to what a card is about. Nothing here has a view to move.
vi.mock('@xyflow/react', async (original) => ({ ...(await original<typeof import('@xyflow/react')>()), useReactFlow: () => ({}) }))

// The stores are read as they are now, the way a server reads them. The card's own state, effects and refs are kept
// between draws, so that a press on one of its controls can be followed to what it draws next.
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))
vi.mock('react/jsx-dev-runtime', { spy: true })

// The way to copy the context for an agent gathers the facts from the page and hands them to the clipboard; what the
// browser does with them is replaced, so a press can be followed to what the card says of it.
vi.mock('../io/systemClipboard.ts', () => ({ copyText: vi.fn() }))
vi.mock('./currentAgentContext.ts', () => ({
  currentAgentContext: async () => ({ context: { questionAgentContext: () => 'The facts of one question.' }, above: [] }),
}))

// The hooks here are kept by position and not by component, so a card that appears later would take over the state of the
// statistics fold drawn after it. No test here is about that fold.
vi.mock('./ReviewStats.tsx', () => ({ ReviewStats: () => null }))

let phone = false
vi.mock('../state/layout.ts', async (original) => ({
  ...await original<typeof import('../state/layout.ts')>(),
  phoneWindow: () => phone,
  compactReviewWindow: () => phone,
}))

/** The card on its own, as the review draws it among the others. */
let question: Question
let putAside = false
let cardOpen = false
function Card() {
  return <FindingCard open={cardOpen} onToggle={() => useUi.getState().setReviewOpen([presentationKey(question)])} question={question} about={about()} putAside={putAside} nameOf={(id) => names.get(id) ?? id} leave={(finding) => useUi.getState().setReviewReturn(returnWordOf(question, finding, (id) => names.get(id) ?? id, []))} />
}

/** What the panel draws: the card on its own, or the whole review. */
let shown: 'card' | 'review' = 'card'

const names = new Map([
  ['lb1', 'Load balancer'],
  ['svc1', 'Service 1'],
  ['svc2', 'Service 2'],
  ['db1', 'DB 1'],
  ['c1', 'Cache 1'],
  ['svc1->db1', 'Service 1 → DB 1'],
  ['svc1->c1', 'Service 1 → Cache 1'],
])
const about = () => (question.findings.length === 1 ? names.get(question.findings[0]!.targetId) ?? question.findings[0]!.targetId : `${question.findings.length} services`)

const panel = panelTest(() => renderToStaticMarkup(shown === 'review' ? <Findings /> : <Card />), { beforeEffects: attachFocusTargets })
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
  cardOpen = false
  shown = 'card'
  useDiagram.setState(createInitialState(), true)
  await useDiagram.getState().open(model([node('lb1', 'load-balancer'), node('svc1', 'service')], [edge('lb1', 'svc1')]))
  useUi.setState({ panelOpen: true, tab: 'review', selected: { nodes: [], edges: [] }, toasts: [], reviewOpen: [], reviewFocus: null, reviewReturn: null, reviewAccount: null, reviewDrafts: {} })
  question = mergeFindings(runRules(useDiagram.getState().model, [core]))[0]!
})

afterEach(() => {
  panel.dispose()
  vi.unstubAllGlobals()
  vi.mocked(copyText).mockReset()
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

  // A square with two overlapping sheets was taken for copying the question, or for a duplicate (#977).
  it('names the way to copy the context for an agent in words, as its neighbours are named, with the whole of what it does on hover', () => {
    const html = panel.draw()
    // In the row, before Answer, in the order a finger or the Tab key meets them.
    expect(html.indexOf('aria-label="Copy context for an agent"')).toBeGreaterThan(html.indexOf('class="finding__row"'))
    expect(html.indexOf('aria-label="Copy context for an agent"')).toBeLessThan(html.indexOf('aria-label="Answer with a comment"'))
    // The word on the page begins the name a screen reader gives, and hover says the whole of it.
    const copy = buttonSaying(html, 'Copy context')
    expect(copy).toContain('aria-label="Copy context for an agent"')
    expect(copy).toContain('title="Copy context for an agent"')
    expect(copy).toContain('lucide-copy')
  })

  it('says what came of the copy where the word stands: the icon and the name change, and the word stays so the row does not move', async () => {
    panel.draw()
    vi.mocked(copyText).mockResolvedValue(true)
    panel.click('Copy context for an agent')
    await vi.waitFor(() => expect(panel.draw()).toContain('aria-label="Copied the context for an agent"'))
    const copied = panel.draw()
    expect(buttonSaying(copied, 'Copy context')).toContain('aria-label="Copied the context for an agent"')
    expect(buttonSaying(copied, 'Copy context')).toContain('lucide-check')
    expect(buttonSaying(copied, 'Copy context')).not.toContain('lucide-copy')

    // The button is found by the name it carries now, which is what a screen reader hears.
    vi.mocked(copyText).mockResolvedValue(false)
    panel.click('Copied the context for an agent')
    await vi.waitFor(() => expect(panel.draw()).toContain('aria-label="The browser would not allow the copy"'))
    const refused = panel.draw()
    expect(buttonSaying(refused, 'Copy context')).toContain('aria-label="The browser would not allow the copy"')
    expect(buttonSaying(refused, 'Copy context')).toContain('lucide-circle-alert')
  })

  it('lets the actions go on to another line inside the row when the words do not fit, each line ending where the head ends', () => {
    const actions = ruleOf('finding-details.css', '.finding__actions')
    expect(actions).toMatch(/flex-wrap:\s*wrap;/)
    expect(actions).toMatch(/justify-content:\s*flex-end;/)
    expect(actions).toMatch(/margin-left:\s*auto;/)
    // A word is never broken to make it fit: it is the row that gives way.
    expect(ruleOf('inspector.css', '.finding__action')).toMatch(/white-space:\s*nowrap;/)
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
    expect(buttonSaying(several, 'Put aside')).toContain(`aria-label="Put this question aside in ${question.findings.length} places"`)

    putAside = true
    const aside = panel.draw()
    expect(buttonSaying(aside, 'Bring back')).toContain(`aria-label="Bring these ${question.findings.length} questions back"`)
    expect(aside).not.toContain('aria-label="Answer')
  })
})

/* The severity and what the question is about share a line where they fit, and part company where they do not. A card 287
   wide squeezed "Notification service → Email provider" into the corner beside CONSIDER, eight pixels from it (#977). */
describe('the head of a question card', () => {
  it('keeps the severity whole, and sends what the question is about under it rather than into the corner beside it', () => {
    // The severity, then what it is about inside one part of its own: the two move together, or the second goes under.
    expect(panel.draw()).toMatch(/<span class="finding__top"><span class="finding__severity">[^<]*<\/span><span class="finding__subject"><span class="finding__target">[^<]*<\/span><\/span><\/span>/)
    const top = ruleOf('inspector.css', '.finding__top')
    expect(top).toMatch(/flex-wrap:\s*wrap;/)
    expect(top).toMatch(/justify-content:\s*space-between;/)
    // Apart by a clear step at the least: the eight that were there left the two reading as one run of words.
    expect(top).toMatch(/gap:\s*var\(--space-2\) var\(--space-12\);/)
    const severity = ruleOf('inspector.css', '.finding__severity')
    expect(severity).toMatch(/flex:\s*none;/)
    expect(severity).toMatch(/white-space:\s*nowrap;/)
    // The second side is as long as its words, and begins at the left where it goes under: no corner to be squeezed into.
    const subject = ruleOf('inspector.css', '.finding__subject')
    expect(subject).toMatch(/flex:\s*0 1 auto;/)
    expect(subject).toMatch(/min-width:\s*0;/)
    expect(ruleOf('inspector.css', '.finding__target')).not.toMatch(/text-align:\s*right/)
  })

  it('keeps the chevron of a card that opens to show what it is about beside what it is about, on either line', async () => {
    useDiagram.setState(createInitialState(), true)
    await useDiagram.getState().open(model([node('svc1', 'service'), node('db1', 'database'), node('c1', 'cache')], [edge('svc1', 'db1'), edge('svc1', 'c1')]))
    question = mergeFindings(runRules(useDiagram.getState().model, [core])).find((own) => own.findings.length > 1)!
    panel.reset()
    expect(panel.draw()).toMatch(/<span class="finding__subject"><span class="finding__target">[^<]*<\/span><svg[^>]*class="[^"]*finding__chevron"[^>]*>[\s\S]*?<\/svg><\/span><\/span>/)
  })
})

/** The markup of the one button of class `className`, as the last draw wrote it. Nothing, where there is no such button. */
const buttonMarkup = (html: string, className: string) => html.match(new RegExp(`<button\\b[^>]*class="${escaped(className)}"[^>]*>[\\s\\S]*?</button>`))?.[0] ?? ''

/** How many times a way to the properties is offered in a draw. */
const waysToProperties = (html: string) => (html.match(/class="link-button finding__open"/g) ?? []).length

describe('the way into why a question is asked', () => {
  it('is a toggle that says which way it goes, with a chevron and for a screen reader', () => {
    const closed = buttonMarkup(panel.draw(), 'link-button finding__why-toggle')
    // The words on the page are the ones the card has always used, and the reason is not read until they are pressed.
    expect(closed).toContain('aria-expanded="false"')
    expect(closed).toContain('lucide-chevron-right')
    expect(closed).toContain('>Show<')
    expect(closed).toContain('Why this question')
    expect(closed).not.toContain('lucide-chevron-down')

    const opened = panel.click(/Why this question/)
    const open = buttonMarkup(opened, 'link-button finding__why-toggle')
    expect(open).toContain('aria-expanded="true"')
    expect(open).toContain('lucide-chevron-down')
    expect(open).toContain('>Hide<')
    // The words stay where they were, so the row does not move.
    expect(open).toContain('Why this question')
    expect(opened).toContain('class="finding__why"')

    expect(buttonMarkup(panel.click(/Why this question/), 'link-button finding__why-toggle')).toContain('aria-expanded="false"')
  })

  it('is a button and not a link: no underline that stays the same whether it is open or shut', () => {
    const toggle = ruleOf('finding-details.css', '.link-button.finding__why-toggle')
    expect(toggle).toMatch(/display:\s*inline-flex;/)
    expect(toggle).toMatch(/text-decoration:\s*none;/)
  })

  it('offers the way to the properties of what the question is about as soon as the why is open, with nothing picked', () => {
    // At rest the card offers no way to the properties: what it is about is shown on the canvas first.
    expect(waysToProperties(panel.draw())).toBe(0)

    const opened = panel.click(/Why this question/)
    // One way, for the one thing the question is about.
    expect(waysToProperties(opened)).toBe(1)
    expect(buttonMarkup(opened, 'link-button finding__open')).toContain('Open the properties of Service 1')
  })

  it('picks what it is for out on the canvas when it is followed, so the properties are of it', () => {
    vi.stubGlobal('document', page)
    vi.stubGlobal('requestAnimationFrame', (run: () => void) => run())
    panel.draw()
    panel.click(/Why this question/)
    const drawn = vi.mocked(jsxDEV).mock.calls.find(([tag, props]) => tag === 'button' && (props as { className?: string }).className === 'link-button finding__open')
    if (!drawn) throw new Error('Missing button: the way to the properties')
    const press = (drawn[1] as { onClick: (event: { detail: number }) => void }).onClick
    expect(useUi.getState().selected).toEqual({ nodes: [], edges: [] })

    press({ detail: 1 })

    const ui = useUi.getState()
    expect(ui.selected).toEqual({ nodes: ['svc1'], edges: [] })
    expect(ui.tab).toBe('properties')
    // The first question of this model is asked of the service's instances, so the way opens at that field.
    expect(ui.reviewField).toBe(question.findings[0]!.propertyKey ?? 'instances')
  })

  it('opens at the field the question asks of, here the time of the call that can outlast its caller', async () => {
    vi.stubGlobal('document', page)
    vi.stubGlobal('requestAnimationFrame', (run: () => void) => run())
    useDiagram.setState(createInitialState(), true)
    await useDiagram.getState().open(model([node('lb1', 'load balancer'), node('svc1', 'service'), node('db1', 'database')], [edge('lb1', 'svc1', { timeoutMs: 100 }), edge('svc1', 'db1', { timeoutMs: 500 })]))
    question = mergeFindings(runRules(useDiagram.getState().model, [core])).find((own) => own.question.startsWith('What happens if this call takes longer'))!
    expect(question.findings.map((finding) => finding.targetId)).toEqual(['svc1->db1'])
    panel.reset()
    panel.draw()
    panel.click(/Why this question/)
    const drawn = vi.mocked(jsxDEV).mock.calls.find(([tag, props]) => tag === 'button' && (props as { className?: string }).className === 'link-button finding__open')
    if (!drawn) throw new Error('Missing button: the way to the properties')
    ;(drawn[1] as { onClick: (event: { detail: number }) => void }).onClick({ detail: 1 })

    // The rule leaves the key off the finding; the way still knows the field: the time the connection waits.
    expect(useUi.getState().reviewField).toBe('timeoutMs')
  })

  it('offers a question about several things a way for each of them once the why is open, and for the picked one before', async () => {
    useDiagram.setState(createInitialState(), true)
    await useDiagram.getState().open(model([node('svc1', 'service'), node('db1', 'database'), node('c1', 'cache')], [edge('svc1', 'db1'), edge('svc1', 'c1')]))
    question = mergeFindings(runRules(useDiagram.getState().model, [core])).find((own) => own.findings.length > 1)!
    panel.reset()

    // The card is not about the first of its blocks, so a shut why offers none of them by name.
    panel.draw()
    expect(waysToProperties(panel.draw())).toBe(0)

    // With the why open, the way is offered for each of them by name, so no canvas detour is needed to reach the
    // properties of any one of them.
    const opened = panel.click(/Why this question/)
    expect(waysToProperties(opened)).toBe(question.findings.length)
    const ways = [...opened.matchAll(/<button[^>]*class="link-button finding__open"[^>]*>([\s\S]*?)<\/button>/g)].map(([, words]) => (words ?? '').trim())
    expect(ways).toEqual(question.findings.map((finding) => `Open the properties of ${names.get(finding.targetId) ?? finding.targetId}`))

    // One of them picked out: its way stands once on the card, and the why offers the others — one way a target,
    // nothing said twice, so the rest are still reached from the card after the way was followed and come back from.
    useUi.setState({ selected: { nodes: [], edges: ['svc1->db1'] } })
    const picked = panel.draw()
    expect(waysToProperties(picked)).toBe(2)
    expect([...picked.matchAll(/<button[^>]*class="link-button finding__open"[^>]*>([\s\S]*?)<\/button>/g)].map(([, said]) => (said ?? '').trim()))
      .toEqual([
        'Open the properties of Service 1 → Cache 1',
        'Open the properties of Service 1 → DB 1',
      ])
  })

  it('offers the one picked its way beside the others in the why, so the second of them needs no detour', async () => {
    vi.stubGlobal('requestAnimationFrame', (run: () => void) => run())
    vi.stubGlobal('document', { getElementById: () => null })
    useDiagram.setState(createInitialState(), true)
    await useDiagram.getState().open(model([node('svc1', 'service'), node('db1', 'database'), node('c1', 'cache')], [edge('svc1', 'db1'), edge('svc1', 'c1')]))
    question = mergeFindings(runRules(useDiagram.getState().model, [core])).find((own) => own.findings.length > 1)!
    panel.reset()
    panel.draw()
    panel.click(/Why this question/)

    // The way for the first is followed: it is picked out on the canvas, and the tab goes over to the properties.
    const first = vi.mocked(jsxDEV).mock.calls.filter(([tag, props]) => tag === 'button' && (props as { className?: string }).className === 'link-button finding__open').at(0)
    if (!first) throw new Error('Missing the first way to the properties')
    ;(first[1] as { onClick: (event: { detail: number }) => void }).onClick({ detail: 0 })
    expect(useUi.getState().selected).toEqual({ nodes: [], edges: ['svc1->db1'] })
    expect(useUi.getState().tab).toBe('properties')

    // Coming back, the card is drawn again from the start (its why stands shut): its one way is the picked one.
    useUi.getState().showReview()
    panel.reset()
    const back = panel.draw()
    expect(waysToProperties(back)).toBe(1)
    expect(buttonMarkup(back, 'link-button finding__open')).toContain('Open the properties of Service 1 → DB 1')

    // Its why open again, the others are offered each by their name — the second needs no detour over the canvas.
    const opened = panel.click(/Why this question/)
    const said = [...opened.matchAll(/<button[^>]*class="link-button finding__open"[^>]*>([\s\S]*?)<\/button>/g)].map(([, words]) => (words ?? '').trim())
    expect(said).toEqual([
      'Open the properties of Service 1 → Cache 1',
      'Open the properties of Service 1 → DB 1',
    ])
  })

  it('opens the properties of the one of them the way is for, with the review kept and no canvas detour', async () => {
    vi.stubGlobal('requestAnimationFrame', (run: () => void) => run())
    vi.stubGlobal('document', { getElementById: () => null })
    useDiagram.setState(createInitialState(), true)
    await useDiagram.getState().open(model([node('svc1', 'service'), node('db1', 'database'), node('c1', 'cache')], [edge('svc1', 'db1'), edge('svc1', 'c1')]))
    question = mergeFindings(runRules(useDiagram.getState().model, [core])).find((own) => own.findings.length > 1)!
    panel.reset()
    panel.draw()
    panel.click(/Why this question/)

    // The second of them, pressed the way a finger or a key would press it.
    const ways = vi.mocked(jsxDEV).mock.calls.filter(([tag, props]) => tag === 'button' && (props as { className?: string }).className === 'link-button finding__open')
    const second = ways.at(1)
    if (!second) throw new Error('Missing the second way to the properties')
    ;(second[1] as { onClick: (event: { detail: number }) => void }).onClick({ detail: 1 })

    const ui = useUi.getState()
    expect(ui.panelOpen).toBe(true)
    expect(ui.selected).toEqual({ nodes: [], edges: ['svc1->c1'] })
    expect(ui.tab).toBe('properties')
    expect(ui.reviewField).toBe(question.findings[1]!.propertyKey ?? 'timeoutMs')
  })
})

/** Something that can hold the focus, as the page counts it. */
class FocusTarget extends EventTarget {
  value = ''
  focus() {
    page.activeElement = this
  }
}

const body = new FocusTarget()
/** The page as far as the card asks of it: what has the focus. Nothing on it lies on a canvas. */
const page = Object.assign(new EventTarget(), { body, activeElement: body, querySelector: () => null, getElementById: () => null })
let textarea = new FocusTarget()

/** Before the effects of a draw run: the form finds its two fields, each holding the text it was last drawn with. */
function attachFocusTargets() {
  textarea = new FocusTarget()
  const input = new FocusTarget()
  for (const [tag, props] of vi.mocked(jsxDEV).mock.calls) {
    const drawn = props as { ref?: { current: unknown }; value?: string }
    if (tag === 'textarea') textarea.value = drawn.value ?? ''
    if (tag === 'input') input.value = drawn.value ?? ''
    if (tag === 'div' && drawn.ref) drawn.ref.current = { querySelector: (selector: string) => ({ textarea, input })[selector] ?? null }
  }
}

describe('answering a question', () => {
  it('puts the focus in the answer as soon as the form opens, and leaves it where it is carried after', () => {
    vi.stubGlobal('document', page)
    page.activeElement = body
    expect(panel.draw()).not.toContain('finding__answer-form')

    const opened = panel.click('Answer with a comment')
    // The field the focus goes to is the one named "The answer" by its label. The tag is built from parts, since a
    // field written without a name is what the sources are read for.
    const area = '<text' + 'area'
    expect(opened).toMatch(new RegExp(`<label class="field__label" for="([^"]+)">The answer</label></span>${area} id="\\1"`))
    expect(page.activeElement).toBe(textarea)

    // Drawn again with the form still open, the focus is not pulled back to the answer from the name or the save button.
    const name = new FocusTarget()
    page.activeElement = name
    panel.draw()
    expect(page.activeElement).toBe(name)
  })

  it('leaves the focus where it was while the form is shut', () => {
    vi.stubGlobal('document', page)
    const elsewhere = new FocusTarget()
    page.activeElement = elsewhere
    panel.draw()
    expect(page.activeElement).toBe(elsewhere)
  })
})

describe('the words of an answer while the review goes away', () => {
  /** The one field of the form, found by the tag the last draw wrote it with. */
  const field = (tag: 'textarea' | 'input') => {
    const drawn = vi.mocked(jsxDEV).mock.calls.filter(([own]) => own === tag).at(-1)
    if (!drawn) throw new Error(`Missing field: ${tag}`)
    return drawn[1] as { value: string; onChange: (event: { target: { value: string } }) => void; onBlur: () => void }
  }

  beforeEach(() => {
    vi.stubGlobal('document', page)
    useUi.setState({ author: '' })
  })

  it('keeps them while the review is away, and they are saved once it is back', async () => {
    phone = true
    panel.draw()
    panel.click('Answer with a comment')
    // The words are written into the field, and a press anywhere else leaves the field, which is when
    // the words are handed over to the kept draft. The draw in between is the render the blur commits from.
    field('textarea').onChange({ target: { value: 'Let the caller wait longer than the retries take.' } })
    panel.draw()
    field('textarea').onBlur()
    field('input').onChange({ target: { value: 'Dilip' } })
    panel.draw()
    field('input').onBlur()

    // A press on the card shows what it is about on the canvas, where the review covers it, and the review goes away.
    const control = vi.mocked(jsxDEV).mock.calls.find(([tag, props]) => tag === 'button' && (props as { className?: string }).className === 'finding__main')
    if (!control) throw new Error('Missing button: the card')
    ;(control[1] as { onClick: (event: { detail: number }) => void }).onClick({ detail: 1 })
    expect(useUi.getState().panelOpen).toBe(false)

    // The review comes back and the card is drawn as a new one — the real unmount a phone's close is. Its words are
    // not in the card, they are in the review, so a card drawn fresh reads them where they were left. The same
    // question in another grouped row keeps nothing on show: the words are the question's, not the row's.
    useUi.setState({ panelOpen: true })
    putAside = true
    panel.reset()
    const row = panel.draw()
    expect(row).not.toContain('finding__answer-form')
    putAside = false
    panel.reset()
    const back = panel.draw()
    expect(back).toContain('finding__answer-form')
    expect(back).toContain('Let the caller wait longer than the retries take.')
    expect(back).toContain('value="Dilip"')

    // Saved once: the comment is kept with the diagram, and the kept words are given up.
    panel.click('Save answer')
    const drafts = useUi.getState().reviewDrafts
    const comments = useDiagram.getState().model.comments ?? []
    expect(drafts[questionKey(question)]).toBeUndefined()
    expect(comments).toHaveLength(1)
    expect(comments[0]).toMatchObject({ text: 'Let the caller wait longer than the retries take.', author: 'Dilip' })
  })

  // A tap in Firefox on a touch screen does not blur the field before the button's click.
  it('saves an answer whose field was never left', () => {
    panel.draw()
    panel.click('Answer with a comment')
    field('textarea').onChange({ target: { value: ' Wait for the retries. ' } })
    panel.draw()
    panel.click('Save answer')

    expect(useDiagram.getState().model.comments).toMatchObject([{ text: 'Wait for the retries.', author: 'Someone' }])
    expect(useUi.getState().reviewDrafts[questionKey(question)]).toBeUndefined()
  })

  it('saves the name with the answer when the name field was never left', () => {
    panel.draw()
    panel.click('Answer with a comment')
    field('textarea').onChange({ target: { value: 'Wait for the retries.' } })
    panel.draw()
    field('textarea').onBlur()
    panel.draw()
    field('input').onChange({ target: { value: ' Asha ' } })
    panel.draw()
    panel.click('Save answer')

    expect(useDiagram.getState().model.comments).toMatchObject([{ text: 'Wait for the retries.', author: 'Asha' }])
    expect(useUi.getState().author).toBe('Asha')
  })

  const draftOf = () => useUi.getState().reviewDrafts[questionKey(question)]
  const writeHalfAnAnswer = () => {
    panel.draw()
    panel.click('Answer with a comment')
    field('textarea').onChange({ target: { value: 'Half a draft.' } })
    panel.draw()
    field('textarea').onBlur()
    panel.draw()
  }

  it('keeps the words when the form is closed, and offers to continue them', () => {
    writeHalfAnAnswer()
    const closed = panel.click('Answer with a comment')
    expect(closed).not.toContain('finding__answer-form')
    expect(buttonSaying(closed, 'Continue answer')).toContain('aria-label="Continue your answer"')
    expect(draftOf()?.words).toBe('Half a draft.')
    expect(panel.click('Continue your answer')).toContain('Half a draft.')
  })

  it('discards the words on Cancel, and Undo brings them back', () => {
    writeHalfAnAnswer()
    expect(panel.click('Cancel')).not.toContain('finding__answer-form')
    expect(draftOf()).toBeUndefined()
    const toast = useUi.getState().toasts.at(-1)
    expect(toast?.message).toBe('Answer discarded.')
    toast?.action?.run()
    expect(panel.draw()).toContain('Half a draft.')
  })

  it('says nothing when an empty answer is cancelled', () => {
    panel.draw()
    panel.click('Answer with a comment')
    panel.click('Cancel')
    expect(draftOf()).toBeUndefined()
    expect(useUi.getState().toasts).toEqual([])
  })

  it('offers the setting to change beside the form', () => {
    expect(panel.draw()).not.toContain('Open the properties of')
    expect(panel.click('Answer with a comment')).toContain('Open the properties of')
  })
})

/** Two calls of a service, with the time each waits for an answer: null where none is chosen, 0 where it waits for good. */
const calls = (db: number | null, cache: number | null, dismissed: string[] = []) => {
  const time = (ms: number | null): Props => (ms === null ? {} : { timeoutMs: ms })
  return model([node('svc1', 'service'), node('db1', 'database'), node('c1', 'cache')], [edge('svc1', 'db1', time(db)), edge('svc1', 'c1', time(cache))], dismissed)
}
/** The cards on screen as the review reads them: the open ones in the order they are drawn, then the put aside and the answered. */
const asked = (openOnly = true) => {
  const open = mergeFindings(useDiagram.getState().findings)
  if (openOnly) return open
  const every = mergeFindings(runRules(useDiagram.getState().model, [core], { includeDismissed: true }))
  return [...open, ...every.filter((card) => !open.some((own) => presentationKey(own) === presentationKey(card)))]
}
/** The card asking one rule's question. */
const asking = (ruleId: string, openOnly = true) => asked(openOnly).find((card) => card.ruleId === ruleId)!
const nameOf = (id: string) => names.get(id) ?? id

describe('the way back to the card the review left from', () => {
  beforeEach(() => {
    vi.stubGlobal('document', page)
    useUi.setState({ reviewReturn: null })
  })

  /** A control of the last draw, found by the class it carries. */
  const control = (className: string) => {
    const drawn = vi.mocked(jsxDEV).mock.calls.find(([tag, props]) => tag === 'button' && (props as { className?: string }).className === className)
    if (!drawn) throw new Error(`Missing button: .${className}`)
    return (drawn[1] as { onClick: (event: { detail: number }) => void }).onClick
  }

  it('is left behind for the one finding of the card when the card shows what it is about on a phone, and when its way to the properties is followed', () => {
    vi.stubGlobal('requestAnimationFrame', (run: () => void) => run())
    phone = true
    panel.draw()
    panel.draw()
    control('finding__main')({ detail: 1 })
    // The card, its words, and the one finding the way was followed for, with what it is about.
    expect(useUi.getState().reviewReturn).toMatchObject({ key: presentationKey(question), question: question.question, followed: { key: findingKey(question.findings[0]!), about: 'Service 1' } })

    // The way to the properties leaves the same word behind, from the why or from a pick.
    useUi.setState({ panelOpen: true, reviewReturn: null })
    panel.draw()
    panel.click(/Why this question/)
    control('link-button finding__open')({ detail: 1 })
    expect(useUi.getState().reviewReturn).toMatchObject({ key: presentationKey(question), followed: { key: findingKey(question.findings[0]!) } })
  })

  // The review was stopped here (round 1): a card asking a question of several things keeps its key while one of them
  // changes, so the way back has to know which of them it was followed for.
  it('is left behind for the one row of a card about several things that was shown on the canvas', async () => {
    vi.stubGlobal('requestAnimationFrame', (run: () => void) => run())
    await useDiagram.getState().open(calls(null, null))
    question = asking('core-no-timeout')
    cardOpen = true
    phone = true
    panel.reset()
    panel.draw()
    /** The row that shows one call on the canvas, as the last draw wrote it. */
    const row = (target: string) => {
      const drawn = vi.mocked(jsxDEV).mock.calls.find(([tag, props]) => tag === 'button' && (props as { 'aria-label'?: string })['aria-label'] === `Show ${nameOf(target)} on the canvas`)
      if (!drawn) throw new Error(`Missing the row of ${target}`)
      return (drawn[1] as { onClick: (event: { detail: number }) => void }).onClick
    }

    // A press on a phone puts the review away, where it covers the canvas: the second call, then, the review back, the first.
    row('svc1->c1')({ detail: 1 })
    expect(useUi.getState().reviewReturn).toMatchObject({ key: presentationKey(question), followed: { key: 'core-no-timeout:svc1->c1', about: 'Service 1 → Cache 1' } })
    useUi.setState({ panelOpen: true, reviewReturn: null })
    panel.draw()
    row('svc1->db1')({ detail: 1 })
    expect(useUi.getState().reviewReturn).toMatchObject({ key: presentationKey(question), followed: { key: 'core-no-timeout:svc1->db1', about: 'Service 1 → DB 1' } })
  })

  it('is not left behind where the review never went away', () => {
    phone = false
    panel.draw()
    control('finding__main')({ detail: 1 })
    expect(useUi.getState().reviewReturn).toBeNull()
  })
})

describe('coming back to the review after a change', () => {
  const HANGS = 'What happens when the downstream hangs?'
  const TO_DB = 'Service 1 → DB 1'
  /** The word left from `card`, having followed `followed` to the properties, with the open cards as they stand. */
  const leftFrom = (card: Question, followed = card.findings[0]!) => returnWordOf(card, followed, nameOf, asked().map(presentationKey))
  /**
   * A page with the cards the review names, each a thing the focus can go to; which took the focus is kept, by key and, where
   * it stands in one, by section. `inSection` says, of the keys as the page lists them, which stand in the put aside or the
   * answered: the rest are open questions. The panel is scrolled down.
   */
  const pageOf = (keys: readonly string[], inSection: (keys: readonly string[]) => Record<number, string> = () => ({})) => {
    const sections = inSection(keys)
    const focused: string[] = []
    const cards = keys.map((key, at) => ({
      dataset: { question: key },
      closest: () => (sections[at] === undefined ? null : { dataset: { section: sections[at] } }),
      scrollIntoView: () => undefined,
      querySelector: () => ({ focus: () => void focused.push(sections[at] === undefined ? key : `${key}@${sections[at]}`) }),
    }))
    const panel = { scrollTop: 120 }
    vi.stubGlobal('document', { querySelectorAll: () => cards, querySelector: () => null, getElementById: (id: string) => (id === 'tab-review' ? { focus: () => void focused.push('tab-review') } : panel) })
    return { focused, panel }
  }
  /** The review comes back to the word left behind, its frames run as it asks for them: drawn, its effects run, and drawn again as they left it. */
  const comeBack = (left: ReviewReturn, inSection?: (keys: readonly string[]) => Record<number, string>, cards = asked(false)) => {
    vi.stubGlobal('requestAnimationFrame', (run: () => void) => run())
    vi.stubGlobal('cancelAnimationFrame', () => undefined)
    const page = pageOf(cards.map(presentationKey), inSection)
    useUi.setState({ reviewReturn: left })
    shown = 'review'
    panel.reset()
    panel.draw()
    return { ...page, html: panel.draw() }
  }
  /** A page whose frames are kept until the test runs them, and dropped when taken back, as a browser drops them. */
  const framesKept = () => {
    let next = 1
    const kept = new Map<number, () => void>()
    vi.stubGlobal('requestAnimationFrame', (run: () => void) => (kept.set(next, run), next++))
    vi.stubGlobal('cancelAnimationFrame', (id: number) => kept.delete(id))
    const run = () => {
      const entry = kept.entries().next()
      if (entry.done) return
      kept.delete(entry.value[0])
      entry.value[1]()
    }
    return { kept, run, runAll: () => { while (kept.size > 0) run() } }
  }
  /** The markup of one card: from its list item, by its key, to the next card's. */
  const cardWith = (html: string, key: string) => {
    const at = html.indexOf(`data-question="${key}"`)
    const to = html.indexOf('data-question="', at + 1)
    return html.slice(html.lastIndexOf('<li', at), to === -1 ? undefined : to)
  }
  /** What is written, as the page shows it. */
  const written = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/\s+/g, ' ')
  const noTimeout = () => asking('core-no-timeout', false)
  /** The open card that stood after `card` in `cards`, found by its key: the cards are built anew each time they are read. */
  const cardAfter = (cards: readonly Question[], card: Question) => cards[cards.findIndex((own) => presentationKey(own) === presentationKey(card)) + 1]!

  it('says the question is no longer asked, in the card after it, and lands there', async () => {
    await useDiagram.getState().open(calls(null, null))
    const before = asked()
    const gone = asking('core-no-timeout')
    const next = cardAfter(before, gone)
    // The word is left before the change, with the cards as they stood.
    const left = leftFrom(gone)
    await useDiagram.getState().open(calls(1500, 1500))

    const { html, focused } = comeBack(left)

    // The word is taken once the review has landed, and the focus is on the card that stood after the one that is gone.
    expect(useUi.getState().reviewReturn).toBeNull()
    expect(focused).toEqual([presentationKey(next)])
    // Said once, at the head of that card, as a status; and that card is marked.
    const landed = cardWith(html, presentationKey(next))
    expect(html.split('review__account').length - 1).toBe(1)
    expect(html.indexOf('class="review__account" role="status"')).toBeGreaterThan(html.indexOf(`data-question="${presentationKey(next)}"`))
    expect(landed).toContain('is-marked')
    expect(written(landed)).toContain(`The question before this one is no longer asked: '${HANGS}' · about ${TO_DB}.`)
  })

  it('lands on the question asked again in another form, says so, and does not say it is gone', async () => {
    await useDiagram.getState().open(calls(null, null))
    const gentle = asking('core-no-timeout')
    const left = leftFrom(gentle, gentle.findings.find((finding) => finding.targetId === 'svc1->db1'))
    await useDiagram.getState().open(calls(0, null))
    const firm = asking('core-no-timeout')

    const { html, focused } = comeBack(left)

    expect(focused).toEqual([presentationKey(firm)])
    const landed = cardWith(html, presentationKey(firm))
    expect(landed).toContain('is-marked')
    expect(written(landed)).toContain('This question is asked in other words now.')
    expect(written(html)).not.toContain('no longer asked')
  })

  // The review was stopped here (round 1): the card kept its key for the other call, so the focus went there, silently,
  // instead of to the question followed, asked firmly now.
  it('follows the question through a card that keeps its key for another call', async () => {
    // One call waits for good and the other has no timeout chosen: asked firmly of the first, gently of the second.
    await useDiagram.getState().open(calls(0, null))
    const firm = noTimeout()
    const leftFirm = leftFrom(firm)
    // The first call's timeout is cleared: asked gently now, of both calls, in one card.
    await useDiagram.getState().open(calls(null, null))
    const combined = noTimeout()
    const first = comeBack(leftFirm)
    expect(first.focused).toEqual([presentationKey(combined)])
    expect(written(first.html)).toContain('This question is asked in other words now.')

    // From that card the first call is followed again, and set to wait for good: asked firmly of it now, while the card
    // goes on asking it gently of the other. The focus goes to the card asking the question followed.
    const leftCombined = leftFrom(combined, combined.findings.find((finding) => finding.targetId === 'svc1->db1'))
    await useDiagram.getState().open(calls(0, null))
    const again = comeBack(leftCombined)

    expect(again.focused).toEqual([presentationKey(firm)])
    expect(written(cardWith(again.html, presentationKey(firm)))).toContain('This question is asked in other words now.')
    expect(again.html.split('review__account').length - 1).toBe(1)
    // The card that kept its key, asking the other call gently still, carries no words.
    const otherCall = asked(false).find((card) => card.ruleId === 'core-no-timeout' && card.findings[0]!.targetId === 'svc1->c1')!
    expect(written(cardWith(again.html, presentationKey(otherCall)))).not.toContain('review__account')
  })

  it('lands on its own card, and says so there, where the question is no longer asked and the card goes on asking it of another call', async () => {
    await useDiagram.getState().open(calls(null, null))
    const combined = noTimeout()
    const left = leftFrom(combined, combined.findings.find((finding) => finding.targetId === 'svc1->db1'))
    await useDiagram.getState().open(calls(1500, null))
    const stillAsking = noTimeout()

    const { html, focused } = comeBack(left)

    expect(focused).toEqual([presentationKey(stillAsking)])
    const landed = cardWith(html, presentationKey(stillAsking))
    expect(landed).toContain('is-marked')
    expect(written(landed)).toContain(`No longer asked: '${HANGS}' · about ${TO_DB}.`)
  })

  // …and where that other call's warning was put aside meanwhile, the card is no question to consider: the way back goes
  // to the open card beside it, and not into the put aside.
  it('lands on the open card beside it where the card only lives on among the put aside', async () => {
    await useDiagram.getState().open(calls(null, null))
    const before = asked()
    const next = cardAfter(before, noTimeout())
    const left = leftFrom(noTimeout(), noTimeout().findings.find((finding) => finding.targetId === 'svc1->db1'))
    await useDiagram.getState().open(calls(1500, null, ['core-no-timeout:svc1->c1']))

    const { html, focused } = comeBack(left)

    expect(focused).toEqual([presentationKey(next)])
    expect(written(html)).toContain(`The question before this one is no longer asked: '${HANGS}' · about ${TO_DB}.`)
    expect(written(html)).not.toContain('Hide ')
  })

  // The review was stopped here (round 1): a changed question that joined Answered was focused, and nothing was said or
  // marked there.
  it('lands on the question asked again in another form where it joined the answered, says so there, and stops once its answer is taken away', async () => {
    // The gentle question of the call was answered while it was asked gently.
    await useDiagram.getState().open(calls(null, null))
    const gentleWords = questionKey(noTimeout())
    await useDiagram.getState().open(calls(0, null))
    useDiagram.getState().addComment(gentleWords, 'Dilip', 'Left as it is for now.')
    const left = leftFrom(noTimeout())

    // Its timeout for waiting for good is cleared in place: asked gently again, it joins the answered card.
    useDiagram.getState().updateEdge('svc1->db1', { props: { timeoutMs: null } })
    const gentle = noTimeout()
    const { html, focused } = comeBack(left, (keys) => ({ [keys.lastIndexOf(presentationKey(gentle))]: 'answered' }))

    expect(focused).toEqual([`${presentationKey(gentle)}@answered`])
    const landed = cardWith(html, presentationKey(gentle))
    expect(landed).toContain('is-marked')
    expect(written(landed)).toContain('This question is asked in other words now.')
    expect(html.indexOf('aria-label="Answered"')).toBeLessThan(html.indexOf(`data-question="${presentationKey(gentle)}"`))
    expect(html.split('review__account').length - 1).toBe(1)

    // Its answer taken away: the card comes back to the open questions, and the words go with it.
    for (const comment of useDiagram.getState().model.comments ?? []) useDiagram.getState().removeComment(comment.id)
    expect(panel.draw()).not.toContain('review__account')
  })

  it('lands on the question asked again in another form among the put aside, says so there, and stops once it is brought back', async () => {
    // The firm question of a call waiting for good was put aside. Followed from there, the call is given no timeout.
    await useDiagram.getState().open(calls(0, 500, ['core-no-timeout:svc1->db1']))
    const left = leftFrom(noTimeout())
    useDiagram.getState().updateEdge('svc1->db1', { props: { timeoutMs: null } })
    const gentle = noTimeout()
    expect(asked()).not.toContain(gentle)

    const { html, focused } = comeBack(left, (keys) => ({ [keys.lastIndexOf(presentationKey(gentle))]: 'aside' }))

    // The section stands open for the landing, with the one card in it marked and said, and the focus in it.
    expect(written(html)).toContain('Hide 1 put aside')
    expect(focused).toEqual([`${presentationKey(gentle)}@aside`])
    const landed = cardWith(html, presentationKey(gentle))
    expect(landed).toContain('is-marked')
    expect(written(landed)).toContain('This question is asked in other words now.')
    expect(html.split('review__account').length - 1).toBe(1)

    // Brought back: it is an open question again, and the words go with it.
    useDiagram.getState().setDismissed(['core-no-timeout:svc1->db1'], false)
    expect(panel.draw()).not.toContain('review__account')
  })

  // One row of a card about several things was put aside, and the card of the same words is still open about the other:
  // the landing goes to the card asking the question, in its section, and only that one is marked and said.
  it('lands on the one card of two that share their words, in the section it stands in', async () => {
    // The call waiting for good is asked firmly, and that was put aside; the other call's gentle question is open.
    await useDiagram.getState().open(calls(0, null, ['core-no-timeout:svc1->db1']))
    const left = leftFrom(asked(false).find((card) => card.ruleId === 'core-no-timeout' && card.severity === 'high')!)
    useDiagram.getState().updateEdge('svc1->db1', { props: { timeoutMs: null } })
    // The page lists the open cards, then the one in the put aside: two cards of one key.
    const shared = presentationKey(asking('core-no-timeout'))
    const inAside = mergeFindings(runRules(useDiagram.getState().model, [core], { includeDismissed: true }).filter((finding) => finding.ruleId === 'core-no-timeout' && finding.targetId === 'svc1->db1'))[0]!
    expect(presentationKey(inAside)).toBe(shared)
    const page = [...asked(), inAside]

    const { html, focused } = comeBack(left, (keys) => ({ [keys.lastIndexOf(shared)]: 'aside' }), page)

    expect(focused).toEqual([`${shared}@aside`])
    expect(html.split('review__account').length - 1).toBe(1)
    expect(html.split('is-marked').length - 1).toBe(1)
    expect(written(html)).toContain('This question is asked in other words now.')
  })

  // The review was stopped here (round 2): the words stood on a card that kept its key for another call, and stayed after
  // an undo, or after the followed call was put aside, with the question asked elsewhere.
  it.each(['an undo', 'putting the followed call aside'])('clears the words and the mark after %s, though their card goes on asking another call', async (action) => {
    await useDiagram.getState().open(calls(0, null))
    const left = leftFrom(noTimeout())
    useDiagram.getState().updateEdge('svc1->db1', { props: { timeoutMs: null } })
    const combined = noTimeout()

    const { html } = comeBack(left)
    expect(written(html)).toContain('This question is asked in other words now.')
    expect(html.split('is-marked').length - 1).toBe(1)

    // Asked elsewhere now: firmly, in a card of its own; or among the put aside, in a card of the same words.
    if (action === 'an undo') useDiagram.getState().updateEdge('svc1->db1', { props: { timeoutMs: 0 } })
    else useDiagram.getState().setDismissed(['core-no-timeout:svc1->db1'], true)
    const after = panel.draw()
    expect(written(after)).not.toContain('review__account')
    expect(after).not.toContain('is-marked')
    // The other call's warning is still an open question, as the card of the same key.
    expect(asked().map(presentationKey)).toContain(presentationKey(combined))
    expect(cardWith(after, presentationKey(combined))).toContain(HANGS)
  })

  // The review was stopped here (round 2): the match dropped its section, and the open card of the same words took the focus.
  it('lands on the card it left among the put aside, with nothing said, and not on the open card of the same words', async () => {
    await useDiagram.getState().open(calls(null, null))
    // One call's warning is put aside from the card asking of both: the card stays open about the other call, and stands
    // among the put aside about that one.
    useDiagram.getState().setDismissed(['core-no-timeout:svc1->db1'], true)
    const asideCard = mergeFindings(runRules(useDiagram.getState().model, [core], { includeDismissed: true }).filter((finding) => finding.ruleId === 'core-no-timeout' && finding.targetId === 'svc1->db1'))[0]!
    const shared = presentationKey(asideCard)
    expect(asked().map(presentationKey)).toContain(shared)

    const { html, focused } = comeBack(leftFrom(asideCard), (keys) => ({ [keys.lastIndexOf(shared)]: 'aside' }), [...asked(), asideCard])

    expect(written(html)).toContain('Hide 1 put aside')
    expect(focused).toEqual([`${shared}@aside`])
    expect(html).not.toContain('review__account')
    expect(html).not.toContain('is-marked')
  })

  it('lands on the card that is still asked, and says nothing', async () => {
    await useDiagram.getState().open(calls(null, null))
    const still = asked()[0]!

    const { html, focused } = comeBack(leftFrom(still))

    expect(focused).toEqual([presentationKey(still)])
    expect(html).not.toContain('review__account')
    expect(html).not.toContain('is-marked')
  })

  it('takes the words away once their card is put aside, and once the question is asked again', async () => {
    await useDiagram.getState().open(calls(null, null))
    const before = asked()
    const next = cardAfter(before, asking('core-no-timeout'))
    const left = leftFrom(asking('core-no-timeout'))
    await useDiagram.getState().open(calls(1500, 1500))
    comeBack(left)
    expect(written(panel.draw())).toContain('no longer asked')

    useDiagram.getState().setDismissed(next.findings.map(findingKey), true)
    expect(panel.draw()).not.toContain('review__account')

    useDiagram.getState().setDismissed(next.findings.map(findingKey), false)
    await useDiagram.getState().open(calls(null, null))
    expect(panel.draw()).not.toContain('review__account')
  })

  it('takes the words away when the review is left', async () => {
    await useDiagram.getState().open(calls(null, null))
    const gone = asking('core-no-timeout')
    const left = leftFrom(gone)
    await useDiagram.getState().open(calls(1500, 1500))
    comeBack(left)
    expect(useUi.getState().reviewAccount).toMatchObject({ kind: 'cleared' })

    // The review goes away: what was said of the question goes with it, and a way back starts clean.
    panel.dispose()
    expect(useUi.getState().reviewAccount).toBeNull()
  })

  it('says it at the top of the review, and gives the focus to the Review tab, where nothing is left', async () => {
    // Every other question is put aside before, so that the one followed is the only open one.
    await useDiagram.getState().open(calls(null, null))
    const others = asked().flatMap((card) => card.findings.map(findingKey)).filter((key) => !key.startsWith('core-no-timeout:'))
    await useDiagram.getState().open(calls(null, null, others))
    const left = leftFrom(asking('core-no-timeout'))
    useDiagram.getState().updateEdge('svc1->db1', { props: { timeoutMs: 1500 } })
    useDiagram.getState().updateEdge('svc1->c1', { props: { timeoutMs: 1500 } })

    const { html, focused, panel: scrolled } = comeBack(left)

    expect(focused).toEqual(['tab-review'])
    expect(scrolled.scrollTop).toBe(0)
    // At the top of the review: under its head, over the empty state, and before any card.
    const at = html.indexOf('class="review__account" role="status"')
    expect(at).toBeGreaterThan(html.indexOf('</header>'))
    expect(at).toBeLessThan(html.indexOf('empty-state'))
    expect(html.slice(0, at)).not.toContain('data-question=')
    expect(written(html)).toContain(`No longer asked: '${HANGS}' · about ${TO_DB}.`)
  })

  // The review was stopped here (round 1): the landing queued a frame of its own, which could not be taken back, so a
  // review switched away was still focused, on a tab no longer shown.
  it('lands nowhere where the review is switched away before the frame it would land in, and lands on a later way back', async () => {
    await useDiagram.getState().open(calls(null, null))
    const gentle = noTimeout()
    const left = leftFrom(gentle)
    useDiagram.getState().updateEdge('svc1->db1', { props: { timeoutMs: 1500 } })
    const page = pageOf(asked(false).map(presentationKey))
    const frames = framesKept()
    useUi.setState({ reviewReturn: left })
    shown = 'review'
    panel.reset()
    panel.draw()
    expect(frames.kept.size).toBe(1)
    frames.run()
    expect(frames.kept.size).toBe(1)

    // Switched away before the frame the landing would run in: that frame is taken back, and nothing is focused.
    panel.dispose()
    expect(frames.kept.size).toBe(0)
    frames.runAll()
    expect(page.focused).toEqual([])
    expect(useUi.getState().reviewAccount).toBeNull()
    // The word is not taken: a later way back to the review lands then.
    expect(useUi.getState().reviewReturn).toMatchObject({ key: left.key })

    panel.reset()
    panel.draw()
    frames.runAll()
    expect(page.focused).toEqual([presentationKey(gentle)])
  })

  it('keeps no word, and lands nowhere, where another diagram takes the screen before the frame it would land in', async () => {
    await useDiagram.getState().open(calls(null, null))
    const left = leftFrom(noTimeout())
    useDiagram.getState().updateEdge('svc1->db1', { props: { timeoutMs: 1500 } })
    const page = pageOf(asked(false).map(presentationKey))
    const frames = framesKept()
    useUi.setState({ reviewReturn: left })
    shown = 'review'
    panel.reset()
    panel.draw()
    frames.run()
    expect(frames.kept.size).toBe(1)

    // Another diagram takes the screen: the way back and what it said are given up with it.
    useUi.getState().clearReviewDrafts()
    panel.draw()
    expect(useUi.getState().reviewReturn).toBeNull()
    expect(useUi.getState().reviewAccount).toBeNull()
    expect(frames.kept.size).toBe(0)
    frames.runAll()
    expect(page.focused).toEqual([])
  })

  it('is left from a card of the review for the finding its way was followed for, with the open cards in the order they are read', async () => {
    vi.stubGlobal('document', page)
    vi.stubGlobal('requestAnimationFrame', (run: () => void) => run())
    await useDiagram.getState().open(model([node('lb1', 'load-balancer'), node('svc1', 'service')], [edge('lb1', 'svc1')]))
    shown = 'review'
    panel.reset()
    panel.draw()
    const first = asked()[0]!

    panel.click(/Why this question/)
    const way = vi.mocked(jsxDEV).mock.calls.find(([tag, props]) => tag === 'button' && (props as { className?: string }).className === 'link-button finding__open')
    if (!way) throw new Error('Missing the way to the properties')
    ;(way[1] as { onClick: (event: { detail: number }) => void }).onClick({ detail: 1 })

    // Said as the review names the finding's target: by the block's name in the diagram, which here is its id.
    expect(useUi.getState().reviewReturn).toEqual(returnWordOf(first, first.findings[0]!, (id) => id, asked().map(presentationKey)))
  })
})

describe('the head of the review', () => {
  it.each([
    [true, 'success', 'Design notes downloaded.'],
    [false, 'error', 'The design notes could not be made. Reload the page and try again.'],
  ])('says whether the design notes are downloaded (%s)', async (offered, tone, message) => {
    vi.mocked(downloadDesignNotes).mockResolvedValueOnce(offered)
    vi.mocked(jsxDEV).mockClear()
    renderToStaticMarkup(<Findings />)
    const notes = vi.mocked(jsxDEV).mock.calls.find(([tag, props]) => tag === 'button' && label((props as Control).children).trim() === 'Design notes')
    if (!notes) throw new Error('Missing button: Design notes')
    expect(useUi.getState().toasts).toEqual([])

    ;(notes[1] as Control).onClick()

    await vi.waitFor(() => expect(downloadDesignNotes).toHaveBeenCalledWith(useDiagram.getState().model, useDiagram.getState().packs, expect.any(String)))
    await vi.waitFor(() => expect(useUi.getState().toasts.at(-1)).toMatchObject({ tone, message }))
  })

  it('sets the packs line and the design notes on one row, under the counts it leaves as they are', () => {
    vi.mocked(jsxDEV).mockClear()
    const html = renderToStaticMarkup(<Findings />)

    const toolbar = html.match(/<div class="review__toolbar">[\s\S]*?<\/div>/)?.[0] ?? ''
    expect(toolbar).toContain('<p class="review__packs">')
    expect(toolbar).toContain('Choose checks')
    expect(toolbar).toMatch(/<button[^>]*>(?:<svg[\s\S]*?<\/svg>)?Design notes<\/button>/)
    expect(html.indexOf('<p class="review__summary">')).toBeGreaterThan(-1)
    expect(html.indexOf('<p class="review__summary">')).toBeLessThan(html.indexOf('class="review__toolbar"'))

    const row = ruleOf('inspector.css', '.review__toolbar')
    expect(row).toMatch(/display:\s*flex;/)
    expect(row).toMatch(/justify-content:\s*space-between;/)
  })
})

/** Opens the drawing of one service something calls, with the question the core rules ask of it. */
const oneServiceAsked = async () => {
  useDiagram.setState(createInitialState(), true)
  await useDiagram.getState().open(model([node('lb1', 'load-balancer'), node('svc1', 'service')], [edge('lb1', 'svc1')]))
  question = mergeFindings(runRules(useDiagram.getState().model, [core]))[0]!
  expect(question.findings.map((finding) => finding.targetId)).toEqual(['svc1'])
}

describe('showing a question on the canvas from a phone window', () => {
  /** A control of the last draw, found by the class it carries. */
  const control = (className: string) => {
    const found = vi.mocked(jsxDEV).mock.calls.find(([tag, props]) => tag === 'button' && (props as { className?: string }).className === className)
    if (!found) throw new Error(`Missing button .${className}`)
    return (found[1] as { onClick: (event: { detail: number }) => void }).onClick
  }

  // Showing something on the canvas asks the page what stands there; here nothing does.
  beforeEach(() => vi.stubGlobal('document', page))

  beforeEach(oneServiceAsked)

  it('puts the review away first when the card is pressed with a pointer, and still picks out what it is about', () => {
    phone = true
    panel.draw()
    // A pointer's click carries a count of its presses; a key's carries none.
    control('finding__main')({ detail: 1 })
    expect(useUi.getState().panelOpen).toBe(false)
    expect(useUi.getState().selected).toEqual({ nodes: ['svc1'], edges: [] })
  })

  it('keeps the review when the card is pressed by the keys, since the card the focus is on would go with it', () => {
    phone = true
    panel.draw()
    control('finding__main')({ detail: 0 })
    expect(useUi.getState().panelOpen).toBe(true)
    expect(useUi.getState().selected).toEqual({ nodes: ['svc1'], edges: [] })
  })

  it('leaves the review where it is in a window with room for it beside the canvas, and where it is away already', () => {
    phone = false
    panel.draw()
    control('finding__main')({ detail: 1 })
    expect(useUi.getState().panelOpen).toBe(true)

    phone = true
    useUi.setState({ panelOpen: false })
    control('finding__main')({ detail: 1 })
    expect(useUi.getState().panelOpen).toBe(false)
  })

  it('does the same for a row of what a question about several things is about, and not for the card that opens its list', async () => {
    useDiagram.setState(createInitialState(), true)
    await useDiagram.getState().open(model([node('svc1', 'service'), node('db1', 'database'), node('c1', 'cache')], [edge('svc1', 'db1'), edge('svc1', 'c1')]))
    question = mergeFindings(runRules(useDiagram.getState().model, [core])).find((own) => own.findings.length > 1)!
    cardOpen = true
    phone = true
    panel.reset()
    panel.draw()

    control('finding__target-name')({ detail: 1 })
    expect(useUi.getState().panelOpen).toBe(false)
    expect(useUi.getState().selected).toEqual({ nodes: [], edges: ['svc1->db1'] })

    // The card itself opens the list of what it is about, in the review: nothing goes away.
    useUi.setState({ panelOpen: true })
    panel.draw()
    control('finding__main')({ detail: 1 })
    expect(useUi.getState().panelOpen).toBe(true)
    expect(useUi.getState().reviewOpen).toEqual([presentationKey(question)])
  })
})

describe('jumping from the CI blocker count', () => {
  const retryStack = () =>
    model(
      [
        { ...node('checkout', 'service', { instances: 2, stateless: true, autoscaling: true }), name: 'Checkout' },
        { ...node('orders', 'service', { instances: 2, stateless: true, autoscaling: true }), name: 'Orders' },
        { ...node('payments', 'service', { instances: 2, stateless: true, autoscaling: true }), name: 'Payments' },
      ],
      [
        edge('checkout', 'orders', { call: 'sync', retries: 2, timeoutMs: 4000, idempotent: true, circuitBreaker: true }),
        edge('orders', 'payments', { call: 'sync', retries: 2, timeoutMs: 1000, idempotent: true, circuitBreaker: true }),
      ],
    )

  it('expands a put-aside blocker, reveals its reason and properties link, focuses it, and keeps the review view on return', async () => {
    vi.stubGlobal('requestAnimationFrame', (run: () => void) => run())
    await useDiagram.getState().open(retryStack())
    const blockerKey = findingKey(useDiagram.getState().findings[0]!)
    const blockerCard = mergeFindings(useDiagram.getState().findings)[0]!
    useDiagram.getState().setDismissed([blockerKey], true)
    useUi.setState({ reviewScope: 'diagram', reviewView: 'conceptual', reviewOpen: [], reviewReturn: null, selected: { nodes: [], edges: [] } })

    const focused: string[] = []
    const pageWithAside = {
      ...page,
      querySelectorAll: () => [
        {
          dataset: { question: presentationKey(blockerCard) },
          closest: () => ({ dataset: { section: 'aside' } }),
          scrollIntoView: () => undefined,
          querySelector: (selector: string) => (selector === '.finding__main' ? { focus: () => void focused.push('aside-blocker') } : null),
        },
      ],
    }
    vi.stubGlobal('document', pageWithAside)

    shown = 'review'
    panel.reset()
    const initial = panel.draw()
    expect(initial).toContain('Show 1 CI blocker')
    expect(initial).toContain('Show 1 put aside')
    expect(initial).not.toContain('Open the properties of Orders → Payments')

    const afterJump = panel.click(/Show 1 CI blocker/)
    expect(afterJump).toContain('Hide 1 put aside')
    expect(afterJump).toContain('is-marked')
    expect(afterJump).toContain('class="finding__why"')
    expect(afterJump).toContain('Open the properties of Orders → Payments')
    expect(focused).toEqual(['aside-blocker'])

    // Following the properties link keeps the return word marked as blocking and preserves scope/view.
    const propButton = vi.mocked(jsxDEV).mock.calls.filter(([tag, props]) => tag === 'button' && (props as { className?: string }).className === 'link-button finding__open').at(-1)
    if (!propButton) throw new Error('Missing button: Open the properties of Orders → Payments')
    ;(propButton[1] as { onClick: () => void }).onClick()

    expect(useUi.getState().tab).toBe('properties')
    expect(useUi.getState().reviewField).toBe('retries')
    expect(useUi.getState().reviewScope).toBe('diagram')
    expect(useUi.getState().reviewView).toBe('conceptual')
    expect(useUi.getState().reviewReturn).toMatchObject({ blocking: true, followed: { key: blockerKey, about: 'Orders → Payments' } })
  })
})
