import { jsxDEV } from 'react/jsx-dev-runtime'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { core } from '../packs/core/manifest.ts'
import { downloadDesignNotes } from '../io/designNotes.ts'
import { mergeFindings, presentationKey, runRules } from '../rules/engine.ts'
import type { Question } from '../rules/engine.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { edge, model, node } from '../testing/fixtures.ts'
import type { Control } from '../testing/panelTest.ts'
import { label, panelReactHooks, panelTest } from '../testing/panelTest.ts'
import { FindingCard } from './FindingCard.tsx'
import { Findings } from './Findings.tsx'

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

let phone = false
vi.mock('../state/layout.ts', async (original) => ({
  ...await original<typeof import('../state/layout.ts')>(),
  phoneWindow: () => phone,
}))

/** The card on its own, as the review draws it among the others. */
let question: Question
let putAside = false
let cardOpen = false
function Card() {
  return <FindingCard open={cardOpen} onToggle={() => useUi.getState().setReviewOpen([presentationKey(question)])} question={question} about={about()} putAside={putAside} nameOf={(id) => names.get(id) ?? id} />
}

const names = new Map([
  ['lb1', 'Load balancer'],
  ['svc1', 'Service 1'],
  ['svc2', 'Service 2'],
  ['svc1->db1', 'Service 1 → DB 1'],
])
const about = () => (question.findings.length === 1 ? names.get(question.findings[0]!.targetId) ?? question.findings[0]!.targetId : `${question.findings.length} services`)

const panel = panelTest(() => renderToStaticMarkup(<Card />), { beforeEffects: attachFocusTargets })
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

  it('offers a question about several things the way for the one picked, and for none before', async () => {
    useDiagram.setState(createInitialState(), true)
    await useDiagram.getState().open(model([node('svc1', 'service'), node('db1', 'database'), node('c1', 'cache')], [edge('svc1', 'db1'), edge('svc1', 'c1')]))
    question = mergeFindings(runRules(useDiagram.getState().model, [core])).find((own) => own.findings.length > 1)!
    panel.reset()

    // The card is not about the first of its blocks, so an open why offers none of them by name.
    panel.draw()
    expect(waysToProperties(panel.click(/Why this question/))).toBe(0)

    useUi.setState({ selected: { nodes: [], edges: ['svc1->db1'] } })
    const picked = panel.draw()
    expect(waysToProperties(picked)).toBe(1)
    expect(buttonMarkup(picked, 'link-button finding__open')).toContain('Open the properties of Service 1 → DB 1')
  })
})

/** Something that can hold the focus, as the page counts it. */
class FocusTarget extends EventTarget {
  focus() {
    page.activeElement = this
  }
}

const body = new FocusTarget()
/** The page as far as the card asks of it: what has the focus. Nothing on it lies on a canvas. */
const page = Object.assign(new EventTarget(), { body, activeElement: body, querySelector: () => null, getElementById: () => null })
let textarea = new FocusTarget()

/** Before the effects of a draw run: the form's textarea is a target, and the form finds it when it is asked for one. */
function attachFocusTargets() {
  textarea = new FocusTarget()
  for (const [tag, props] of vi.mocked(jsxDEV).mock.calls) {
    const drawn = props as { ref?: { current: unknown } }
    if (tag === 'div' && drawn.ref) drawn.ref.current = { querySelector: (selector: string) => (selector === 'textarea' ? textarea : null) }
  }
}

describe('answering a question', () => {
  it('puts the focus in the answer as soon as the form opens, and leaves it where it is carried after', () => {
    vi.stubGlobal('document', page)
    page.activeElement = body
    expect(panel.draw()).not.toContain('finding__answer-form')

    const opened = panel.click('Answer with a comment')
    // The field the focus goes to is the one named "The answer", inside its label. The tag is built from parts, since a
    // field written without a name is what the sources are read for.
    const area = '<text' + 'area'
    expect(opened).toContain(`<span class="field__heading"><span class="field__label">The answer</span></span>${area}`)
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

describe('the head of the review', () => {
  it('says when the design notes are downloaded', () => {
    vi.mocked(jsxDEV).mockClear()
    renderToStaticMarkup(<Findings />)
    const notes = vi.mocked(jsxDEV).mock.calls.find(([tag, props]) => tag === 'button' && label((props as Control).children).trim() === 'Design notes')
    if (!notes) throw new Error('Missing button: Design notes')
    expect(useUi.getState().toasts).toEqual([])

    ;(notes[1] as Control).onClick()

    expect(downloadDesignNotes).toHaveBeenCalled()
    expect(useUi.getState().toasts.at(-1)).toMatchObject({ tone: 'success', message: 'Design notes downloaded.' })
  })

  it('sets the packs line and the design notes on one row, under the counts it leaves as they are', () => {
    vi.mocked(jsxDEV).mockClear()
    const html = renderToStaticMarkup(<Findings />)

    const toolbar = html.match(/<div class="review__toolbar">[\s\S]*?<\/div>/)?.[0] ?? ''
    expect(toolbar).toContain('<p class="review__packs">')
    expect(toolbar).toContain('change packs')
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
