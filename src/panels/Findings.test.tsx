import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { systemFromOutline } from '../model/fromOutline.ts'
import { isDeploymentFinding } from '../packs/core/deployment.ts'
import type { Model, ModelNode } from '../model/types.ts'
import { core } from '../packs/core/manifest.ts'
import { manifest as healthcare } from '../packs/healthcareIndia/manifest.ts'
import { createRegistry } from '../packs/registry.ts'
import type { PackManifest } from '../packs/types.ts'
import { presentationKey, questionKey, groupFindings, mergeFindings, runRules } from '../rules/engine.ts'
import type { Question } from '../rules/engine.ts'
import { findingKey } from '../rules/types.ts'
import type { Rule } from '../rules/types.ts'
import { blockingLabel } from '../rules/severity.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { access, bindingFor, paymentsDrawing, withBindings } from '../testing/decisionBindingsFixture.ts'
import { edge, model, node, openedTrap } from '../testing/fixtures.ts'
import { coreFindings, savedWith, stored, systemRecord } from '../testing/fixtures.ts'
import { summariesOf } from '../io/diagrams.ts'
import { loadSaved, saveSaved } from '../io/storage.ts'
import type { StoredDiagram, SystemRecord } from '../io/storage.ts'
import { createDiagramsState, useDiagramStorage, useDiagrams } from '../state/diagrams.ts'
import { reviewQuestionKey, systemReviewOf } from '../io/systemReview.ts'
import type { StorageLike } from '../io/storage.ts'

// The review moves the view to what a card is about. Nothing here has a view to move.
vi.mock('@xyflow/react', async (original) => ({ ...(await original<typeof import('@xyflow/react')>()), useReactFlow: () => ({}) }))

// The review is drawn once, the way a server draws a page, so each store is read as it is now and not as it was made (testing/drawnOnce.ts).
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))
// The decision checks' part stands in at once, so the review is drawn the way a server draws a page.
vi.mock('./DecisionCheckCoverage.tsx', async () => ({ DecisionCheckCoverage: (await import('./DecisionCheckCoveragePart.tsx')).DecisionCheckCoveragePart }))

import { commentDate } from './commentDate.ts'
import { Findings } from './Findings.tsx'
import { FindingCard, QuestionTargets } from './FindingCard.tsx'
import { jumpTo } from './overviewJump.ts'
import { questionRowsOf } from './overviewOps.ts'
import { returnWordOf } from './reviewReturn.ts'

/** Four data stores that hold personal data, with no retention period on any. The healthcare pack asks of each. */
const fourStores = () =>
  model(
    ['raw', 'curated', 'analytics', 'registry'].map((id) => node(id, 'database', { dataClass: 'personal' })),
    [],
    [],
    [
      { id: core.id, version: core.version },
      { id: healthcare.id, version: healthcare.version },
    ],
  )
const RETENTION = 'When is this data deleted, and who decides?'

/** The question about the retention period, as the review groups it: one question about the stores still asked about. */
const retentionAsked = () => {
  const question = groupFindings(runRules(useDiagram.getState().model, [core, healthcare]), [core, healthcare])
    .flatMap(([, own]) => own)
    .find((question) => question.question === RETENTION)
  if (!question) throw new Error('The pack asks nothing about the retention period.')
  return question
}

/** What is drawn, without its markup. */
const words = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')

/** The name of every button drawn, in order. */
const buttonNames = (html: string) => [...html.matchAll(/<button\b[^>]*\baria-label="([^"]*)"/g)].map((match) => match[1])

/**
 * What each card's main button says, in order. The button has no name of its own, so a screen reader names it from its
 * content, which is what is read here.
 */
const cardNames = (html: string) =>
  [...html.matchAll(/<button\b[^>]*class="finding__main"[^>]*>([\s\S]*?)<\/button>/g)].map((match) => words(match[1]!).trim())

describe('the review', () => {
  beforeEach(async () => {
    useDiagram.setState(createInitialState(), true)
    await useDiagram.getState().open(fourStores())
    useUi.setState({ toasts: [], reviewOpen: [], reviewFocus: null, questionTip: null })
  })

  it('draws one card for a question asked of four blocks, and says how many there are', () => {
    const html = renderToStaticMarkup(<Findings />)

    // Asked once, and not once for each store.
    expect(html.split(RETENTION).length - 1).toBe(1)
    expect(words(html)).toContain('4 blocks')
    // The other questions the pack asks of each store are drawn once each as well.
    expect(html.split('<li class="finding').length - 1).toBeLessThan(10)
  })

  it("counts a pack's questions as the tab does, one for each card", () => {
    const findings = runRules(useDiagram.getState().model, [core, healthcare]).filter((finding) => finding.packId === healthcare.id)
    const question = mergeFindings(findings).length
    const said = words(renderToStaticMarkup(<Findings />))

    expect(said).toContain(`${question} questions`)
    expect(question).toBeLessThan(findings.length)
  })

  it('counts connections as connections', async () => {
    // Two calls with no timeout chosen: core asks the same gentle question about each.
    await useDiagram.getState().open(model([node('svc1', 'service'), node('db1', 'database'), node('c1', 'cache')], [edge('svc1', 'db1'), edge('svc1', 'c1')]))
    const html = renderToStaticMarkup(<Findings />)

    // Asked once, about both.
    expect(html.split('What happens when the downstream hangs?').length - 1).toBe(1)
    expect(words(html)).toContain('2 connections')
  })

  // A rule whose questions are advisory by default can prove something about one of its targets. The
  // review draws the question a person answers and the fact the gate blocks on as two cards, whichever
  // was raised first, each known on screen by its own name.
  it('draws an advisory card and an invariant card of one rule apart, whichever is raised first', async () => {
    const mixed: Rule = {
      id: 'mixed',
      severity: 'warn',
      kind: 'advisory',
      question: 'Why?',
      why: 'Because.',
      evaluate: ({ raise, nodes }) => [...raise([nodes[0]!]), ...raise([nodes[1]!], { kind: 'invariant' })],
    }
    const invariantFirst: Rule = { ...mixed, evaluate: ({ raise, nodes }) => [...raise([nodes[0]!], { kind: 'invariant' }), ...raise([nodes[1]!])] }
    const packOf = (rule: Rule): PackManifest => ({ id: 'one', name: 'One', version: '1.0.0', description: '', palette: [], edges: { defaults: {}, props: [] }, rules: [rule] })

    for (const rule of [mixed, invariantFirst]) {
      useDiagram.setState(createInitialState(createRegistry([{ folder: 'one', load: () => Promise.resolve(packOf(rule)) }])), true)
      await useDiagram.getState().open(model([node('alpha', 'service'), node('beta', 'service')], [], [], [{ id: 'one', version: '1.0.0' }]))
      useUi.setState({ toasts: [], reviewOpen: [], reviewFocus: null, questionTip: null })
      const html = renderToStaticMarkup(<Findings />)
      const cards = html.match(/<li class="finding [^"]*" data-question="one:[^"]*"/g) ?? []

      // Two cards of this rule, each about one block: not one card that says it is about two.
      expect(cards, rule === mixed ? 'advisory raised first' : 'invariant raised first').toHaveLength(2)
      expect(new Set(cards).size).toBe(2)
      const said = words(html)
      expect(said).toContain('alpha')
      expect(said).toContain('beta')
      expect(said).not.toContain('2 blocks')
    }
  })

  it("keeps a card's list open while one of its blocks is looked at, so the review can be come back to", () => {
    const closed = renderToStaticMarkup(<Findings />)
    useUi.getState().setReviewOpen([presentationKey(retentionAsked())])
    const opened = renderToStaticMarkup(<Findings />)

    expect(closed).not.toContain('What the question is about')
    expect(opened).toContain('What the question is about')
    expect(words(opened)).toContain('raw curated analytics registry')
  })

  // The count of questions on a block or a connection is a badge on the canvas. Pressed, the review opens at the cards it
  // stands for and marks them, so that they are found among the rest.
  it('marks the cards a badge stands for, and in a card about several things the row of what the badge is on, until the mark goes', () => {
    const question = retentionAsked()
    useUi.setState({ selected: { nodes: [], edges: [] }, reviewOpen: [], reviewFocus: null })
    expect(renderToStaticMarkup(<Findings />)).not.toContain('is-marked')

    useUi.getState().showQuestions({ node: 'curated' }, [presentationKey(question)])
    const html = renderToStaticMarkup(<Findings />)
    const cards = (of: string) => (of.match(/<li class="finding [^"]*"/g) ?? []).filter((card) => card.includes('is-marked'))

    // Its card alone, of every card.
    expect(cards(html)).toEqual([`<li class="finding is-${question.severity} is-marked"`])
    // Its list is opened by the press, and the row of the store the badge is on is the one marked.
    expect(words(html)).toContain('raw curated analytics registry')
    expect(html.match(/<li class="finding__target-row[^"]*">/g)).toEqual([
      '<li class="finding__target-row">',
      '<li class="finding__target-row is-marked">',
      '<li class="finding__target-row">',
      '<li class="finding__target-row">',
    ])

    useUi.setState({ selected: { nodes: [], edges: [] }, reviewFocus: null })
    expect(renderToStaticMarkup(<Findings />)).not.toContain('is-marked')
  })

  // Bringing a card into view, taking the focus to it and letting the mark go are done in a page, which a server that draws a
  // page once has none of. So they are read from the source, as the canvas's other chrome is.
  it('marks the cards of a badge in the whole system as the rows of the diagram on screen', () => {
    const [review] = Object.values(import.meta.glob<string>('./Findings.tsx', { eager: true, query: '?raw', import: 'default' }))

    // A badge stands on the diagram on screen. In the whole system its cards are that diagram's rows,
    // known by the diagram they are asked in; in this diagram's own review, the cards themselves.
    expect(review).toMatch(/reviewScope === 'system' \? `\$\{useDiagrams\.getState\(\)\.id\}::\$\{key\}` : key/)
  })

  it('brings the first marked card into view, takes the focus to it when the keys pressed the badge, and lets the mark go after a few seconds', () => {
    const [review] = Object.values(import.meta.glob<string>('./Findings.tsx', { eager: true, query: '?raw', import: 'default' }))

    expect(review).toMatch(/if \(!focus\) return[\s\S]*?scrollIntoView\(\{ block: 'nearest' \}\)/)
    // Taken once: the review may be closed and opened again while the mark lasts, and the focus is not to be pulled back then.
    expect(review).toMatch(/if \(focus\.byKeys\) \{[\s\S]*?\.focus\(\)\s*useUi\.getState\(\)\.setReviewFocus\(\{ \.\.\.focus, byKeys: false \}\)/)
    expect(review).toMatch(/setTimeout\(\(\) => useUi\.getState\(\)\.setReviewFocus\(null\), MARK_HOLDS\)/)
    // One that lasted its time while the review was put away is not marked again when the review comes back.
    expect(review).toMatch(/if \(Date\.now\(\) - focus\.at >= MARK_HOLDS\) return useUi\.getState\(\)\.setReviewFocus\(null\)/)
  })

  it("stays open, and goes on listing what is left, when one of its blocks is put aside from the list", () => {
    const question = retentionAsked()
    useUi.getState().setReviewOpen([presentationKey(question)])

    useDiagram.getState().setDismissed([findingKey(question.findings[0]!)], true)
    const html = renderToStaticMarkup(<Findings />)

    // The question is known by its words and not by the first block it asks about, so the list does not fold up.
    expect(html).toContain('What the question is about')
    expect(words(html)).toContain('3 blocks')
    expect(words(html)).toContain('curated analytics registry')
    expect(words(html)).not.toContain('raw curated')
  })

  // Found by hand: pressing a question picked its block on the canvas and swapped the review for that block's properties, so
  // the list being read through was gone. The review now stays, and offers the properties from the card: once the block is
  // picked, and once "Why this question" is opened. A page drawn once cannot press it; Findings.actions.test.tsx follows that.
  it('offers the properties of a block it is about once that block is picked, and nothing at rest', async () => {
    expect(words(renderToStaticMarkup(<Findings />))).not.toContain('Open the properties of')

    // One of the four stores that a single card is about.
    useUi.setState({ selected: { nodes: ['curated'], edges: [] } })
    expect(words(renderToStaticMarkup(<Findings />))).toContain('Open the properties of curated')

    // A card about one block: the database with one copy, which the core rules ask about.
    await useDiagram.getState().open(model([node('svc', 'service'), node('db', 'database')], [edge('svc', 'db')]))
    useUi.setState({ selected: { nodes: ['db'], edges: [] } })
    expect(words(renderToStaticMarkup(<Findings />))).toContain('Open the properties of db')
  })

  // Severity, target and question stand first, and read at a glance; the why and the suggestion open
  // on demand, so a list of questions is a list of questions and not a wall of prose (P1.4).
  it('keeps the why and the suggestion behind a way to open them', () => {
    const retention = retentionAsked()
    const html = renderToStaticMarkup(<FindingCard open={false} onToggle={() => {}} question={retention} about="4 blocks" nameOf={(id) => id} leave={() => undefined} />)

    // Severity and target stand above the question.
    const severity = html.indexOf('finding__severity')
    const target = html.indexOf('finding__target')
    const question = html.indexOf(retention.question)
    expect(severity).toBeGreaterThan(-1)
    expect(severity).toBeLessThan(target)
    expect(target).toBeLessThan(question)
    // The why and the suggestion are not read over the question; they are there to be opened.
    expect(html).not.toMatch(/class="finding__why"/)
    expect(html).not.toMatch(/class="finding__suggestion"/)
    expect(html).toMatch(/aria-expanded="false"[^>]*>[\s\S]*?Why this question</)
  })

  it('lists the blocks a question is about, each named and each with its own way to be put aside', () => {
    const html = renderToStaticMarkup(<QuestionTargets question={retentionAsked()} nameOf={(id) => id.toUpperCase()} putAside={false} leave={() => undefined} />)

    expect(words(html)).toContain('RAW CURATED ANALYTICS REGISTRY')
    expect(buttonNames(html)).toEqual([
      'Show RAW on the canvas',
      'Put the question about RAW aside',
      'Show CURATED on the canvas',
      'Put the question about CURATED aside',
      'Show ANALYTICS on the canvas',
      'Put the question about ANALYTICS aside',
      'Show REGISTRY on the canvas',
      'Put the question about REGISTRY aside',
    ])
  })

  it('tells someone with nothing on the canvas to add a few blocks and connect them', async () => {
    await useDiagram.getState().open(model())

    const said = words(renderToStaticMarkup(<Findings />))

    expect(said).toContain('Add a few blocks and connect them.')
    expect(said).not.toContain('Drag from the dot')
  })

  it('offers a type picker for an editable sketch before suggesting more blocks', async () => {
    await useDiagram.getState().open(model([node('Checkout', 'unclassified'), node('Orders', 'unclassified')]))
    const review = () => words(renderToStaticMarkup(<Findings />))
    expect(review()).toContain('What is “Checkout”?')
    expect(review()).toContain('Set type')
    expect(review()).not.toContain('Add a second block')
    useUi.setState({ viewOnly: true })
    try {
      expect(review()).not.toContain('Set type')
      useUi.setState({ viewOnly: false, presenting: { flowId: 'flow', index: 0, away: null } })
      expect(review()).not.toContain('Set type')
    } finally {
      useUi.setState({ viewOnly: false, presenting: null })
    }
  })

  it('suggests adding a second block before asking for a connection', async () => {
    await useDiagram.getState().open(model([node('svc1', 'service')]))
    expect(words(renderToStaticMarkup(<Findings />))).toContain('Add a second block')
    useUi.setState({ viewOnly: true })
    try {
      expect(words(renderToStaticMarkup(<Findings />))).not.toContain('Add a second block')
    } finally {
      useUi.setState({ viewOnly: false })
    }
  })

  it('tells someone whose blocks are not joined to connect them', async () => {
    // Two services, which the rules ask nothing of while nothing calls them.
    await useDiagram.getState().open(model([node('svc1', 'service'), node('svc2', 'service')]))

    expect(words(renderToStaticMarkup(<Findings />))).toContain('Drag from the dot on one block to the other block.')
  })

  // Found with the trap drawing: eight blocks joined by ten connections, and a review that said to connect the blocks. The trap
  // asks what it should now, so the drawing the rules ask nothing of is built here.
  it('does not tell someone whose blocks are joined to connect them when the rules ask nothing', async () => {
    // Two instances, replicas, backups and a timeout: everything a rule reads has been said.
    await useDiagram.getState().open(model([node('svc', 'service', { instances: 2 }), node('db', 'database', { replicas: 3, backups: true, stateful: true })], [edge('svc', 'db', { interaction: 'writes', timeoutMs: 500 })]))

    const said = words(renderToStaticMarkup(<Findings />))

    expect(useDiagram.getState().findings).toEqual([])
    expect(said).not.toContain('Drag from the dot')
    expect(said).toContain('No questions from the current rules.')
    expect(said).toContain('They do not check everything.')
  })

  it('says that every question was put aside, rather than that there were none', async () => {
    const question = useDiagram.getState().findings.map(findingKey)
    useDiagram.getState().setDismissed(question, true)

    const said = words(renderToStaticMarkup(<Findings />))

    expect(question.length).toBeGreaterThan(0)
    expect(said).not.toContain('Drag from the dot')
    expect(said).not.toContain('No questions from the current rules.')
    expect(said).toContain('Every question about this diagram has been put aside.')
  })

  // Found with the trap drawing: the review said the rules "do not check everything", and not one word about what they leave out.
  it('says what the review does not check, whether or not it has questions on show', async () => {
    for (const drawing of [fourStores(), await openedTrap(), model()]) {
      await useDiagram.getState().open(drawing)
      const said = words(renderToStaticMarkup(<Findings />))

      expect(said).toContain('What the review does not check')
      expect(said).toContain('Capacity')
      expect(said).toContain('Security and access')
      expect(said).toContain('Data correctness')
    }
  })

  it('gives each one of a question that was put aside its own way back', () => {
    const keys = useDiagram.getState().findings.filter((finding) => finding.question === RETENTION).map(findingKey)
    useDiagram.getState().setDismissed(keys, true)
    const aside = runRules(useDiagram.getState().model, [core, healthcare], { includeDismissed: true }).filter((finding) => keys.includes(findingKey(finding)))
    const html = renderToStaticMarkup(<QuestionTargets question={{ ...mergeFindings(aside)[0]!, findings: aside }} nameOf={(id) => id} putAside leave={() => undefined} />)

    expect(buttonNames(html).filter((name) => name?.startsWith('Bring'))).toEqual([
      'Bring the question about raw back',
      'Bring the question about curated back',
      'Bring the question about analytics back',
      'Bring the question about registry back',
    ])
  })
})

/*
 * Whether a question blocks a check (#449). A card showed a finding's severity and its question, never its kind or
 * outcome, so an invariant the CLI blocks on and an advisory it does not read alike but for the severity word. That word
 * cannot stand in for the kind: a high advisory does not block, and a warn invariant does. Plain words for the
 * kind and the outcome are said on the card at rest and in the name a screen reader gives its button.
 */
describe('whether a question blocks a check', () => {
  /** The fixture of #197's evidence: two callers of Orders wait 5 s and 100 ms; Orders waits 10 s on Payments and 1 s on Ledger. */
  const mixedKinds = () =>
    model(
      [
        service('patient', 'Patient caller'),
        service('hasty', 'Hasty caller'),
        service('orders', 'Orders'),
        service('payments', 'Payments'),
        service('ledger', 'Ledger'),
      ],
      [
        call('patient', 'orders', 5000),
        call('hasty', 'orders', 100),
        call('orders', 'payments', 10000),
        call('orders', 'ledger', 1000),
      ],
    )
  const PAYMENTS_ASKED = 'core-timeout-budget:orders->payments'
  const TIMEOUT_QUESTION = 'What happens if this call takes longer than its caller waits?'
  /** The name of the fixture's card about a call out of Orders, as a screen reader gives its button. */
  const callCardName = (severity: string, to: string, blocks: string) => `${severity} Orders → ${to} ${blocks} ${TIMEOUT_QUESTION} Show it on the canvas.`

  /** Opens a drawing with one pack of its own that asks `rule` of it, in this diagram's own review. */
  const askedBy = async (rule: Rule, drawing: Model) => {
    const pack: PackManifest = { id: 'one', name: 'One', version: '1.0.0', description: '', palette: [], edges: { defaults: {}, props: [] }, rules: [rule] }
    useDiagram.setState(createInitialState(createRegistry([{ folder: 'one', load: () => Promise.resolve(pack) }])), true)
    await useDiagram.getState().open(drawing)
    useUi.setState({ toasts: [], reviewOpen: [], reviewFocus: null, questionTip: null, reviewScope: 'diagram', reviewView: 'full' })
  }

  /** What the header counts, in the order it says it. */
  const summaryOf = (html: string) => words(html.match(/<p class="review__summary">[\s\S]*?<\/p>/)?.[0] ?? '').trim()

  it("gives each classification the CLI's words for it, and says whether it blocks", () => {
    expect(blockingLabel({ kind: 'invariant', outcome: 'violated' })).toBe('Blocks CI · invariant · violated')
    expect(blockingLabel({ kind: 'invariant', outcome: 'unverified' })).toBe('Blocks CI · invariant · unverified')
    expect(blockingLabel({ kind: 'advisory' })).toBe('Does not block CI · advisory')
    // A finding whose rule said no kind asks an advisory question, as the CLI reads it.
    expect(blockingLabel({})).toBe('Does not block CI · advisory')
  })

  /** Opens the fixture with the core pack, as the app opens the file. */
  const openMixedKinds = async () => {
    useDiagram.setState(createInitialState(), true)
    await useDiagram.getState().open(mixedKinds())
    useUi.setState({ toasts: [], reviewOpen: [], reviewFocus: null, questionTip: null, reviewScope: 'diagram', reviewView: 'full' })
  }

  // The evidence on #197: `npm run cli -- check --json` exits 1 with `orders->payments` (warn · invariant · violated) in
  // `blocking`, and `orders->ledger` (info · advisory) out of it. Each card says the same, without "Why this question" opened.
  it("says on each card of the fixture whether it blocks CI, in plain words, at rest and in its accessible name", async () => {
    await openMixedKinds()

    const html = renderToStaticMarkup(<Findings />)

    expect(cardNames(html)).toEqual([
      callCardName('Consider', 'Payments', 'Rule broken · blocks checks'),
      callCardName('Info', 'Ledger', 'Suggestion · does not block checks'),
    ])
    // At rest: the reason is still behind "Why this question".
    expect(html).not.toMatch(/class="finding__why"/)
  })

  // The one real flow that puts the advisory above the blocking card: the blocking one is put aside. The CLI still exits 1
  // on it, so its card goes on saying so, and the header goes on counting it.
  it('says the same on the blocking card once it is put aside, below the advisory, and still counts it in the header', async () => {
    await openMixedKinds()
    useDiagram.getState().setDismissed([PAYMENTS_ASKED], true)

    const html = renderToStaticMarkup(<Findings />)

    expect(summaryOf(html)).toBe('1 question 1 info Show 1 CI blocker')
    expect(cardNames(html)).toEqual([callCardName('Info', 'Ledger', 'Suggestion · does not block checks')])
    expect(words(html)).toContain('Show 1 put aside')
    expect(html).toMatch(/<button[^>]*class="review__count review__blocker-jump is-high"[^>]*aria-label="Show 1 CI blocker: Orders → Payments \(put aside\)\.[^"]*"[^>]*>Show 1 CI blocker<\/button>/)

    // The card as the put-aside list draws it.
    const asked = runRules(useDiagram.getState().model, [core], { includeDismissed: true }).filter((finding) => findingKey(finding) === PAYMENTS_ASKED)
    expect(asked).toHaveLength(1)
    const card = renderToStaticMarkup(<FindingCard question={mergeFindings(asked)[0]!} about="Orders → Payments" putAside open onToggle={() => undefined} nameOf={(id) => id} leave={() => undefined} />)
    expect(cardNames(card)).toEqual([callCardName('Consider', 'Payments', 'Rule broken · blocks checks')])

    // With the advisory put aside too, nothing is open and one still blocks: the header says so above the empty review.
    useDiagram.getState().setDismissed(['core-timeout-budget:orders->ledger'], true)
    const none = renderToStaticMarkup(<Findings />)
    expect(summaryOf(none)).toBe('0 questions Show 1 CI blocker')
    expect(words(none)).toContain('Every question about this diagram has been put aside.')
  })

  it('counts how many findings block beside the severity counts, as the CLI counts them', async () => {
    await openMixedKinds()
    expect(summaryOf(renderToStaticMarkup(<Findings />))).toBe('2 questions 1 consider 1 info Show 1 CI blocker')

    // With only the hasty caller, both calls outlast every caller: two proven overruns, both blocking.
    useDiagram.setState(createInitialState(), true)
    await useDiagram.getState().open(
      model(
        [service('hasty', 'Hasty caller'), service('orders', 'Orders'), service('payments', 'Payments'), service('ledger', 'Ledger')],
        [call('hasty', 'orders', 100), call('orders', 'payments', 10000), call('orders', 'ledger', 1000)],
      ),
    )
    const html = renderToStaticMarkup(<Findings />)
    expect(cardNames(html)).toEqual([
      callCardName('Consider', 'Payments', 'Rule broken · blocks checks'),
      callCardName('Consider', 'Ledger', 'Rule broken · blocks checks'),
    ])
    expect(summaryOf(html)).toBe('2 questions 2 consider Show 2 CI blockers')
    expect(html).toMatch(/aria-label="Show 2 CI blockers\. First: Orders → Payments\.[^"]*"/)
  })

  // The strict pair: one rule at one severity, an invariant that is proven and one that is unverified, beside an advisory.
  // The two invariants are told apart at rest by how they came out, and both say they block.
  it("tells a violated and an unverified invariant of one rule apart at rest, and counts them apart in the header", async () => {
    const mixed: Rule = {
      id: 'mixed',
      severity: 'warn',
      kind: 'advisory',
      question: 'Why?',
      why: 'Because.',
      evaluate: ({ raise, nodes }) => [
        ...raise([nodes[0]!]),
        ...raise([nodes[1]!], { kind: 'invariant' }),
        ...raise([nodes[2]!], { kind: 'invariant', outcome: 'unverified' }),
      ],
    }
    await askedBy(mixed, model([node('alpha', 'service'), node('beta', 'service'), node('gamma', 'service')], [], [], [{ id: 'one', version: '1.0.0' }]))

    const html = renderToStaticMarkup(<Findings />)

    // The pack is named on each card, since more than one is registered.
    expect(cardNames(html)).toEqual([
      'Consider alpha · One Suggestion · does not block checks Why? Show it on the canvas.',
      'Consider beta · One Rule broken · blocks checks Why? Show it on the canvas.',
      'Consider gamma · One Needs confirmation · blocks checks Why? Show it on the canvas.',
    ])
    expect(summaryOf(html)).toBe('3 questions 3 consider Show 1 CI blocker Show 1 unverified check')
    // Red is kept for the rule proven broken.
    expect(html).toContain('class="review__count review__blocker-jump is-high"')
    expect(html).toContain('>Show 1 CI blocker</button>')
    expect(html).toContain('>Show 1 unverified check</button>')
  })

  it('names the lower-severity blocking invariant when a high-severity advisory stands above it, and announces gate clear after resolution', async () => {
    const highAdvisory: Rule = {
      id: 'loud',
      severity: 'high',
      kind: 'advisory',
      question: 'Loud question?',
      why: 'Just advisory.',
      evaluate: ({ raise, nodes }) => raise([nodes[0]!]),
    }
    const lowBlocker: Rule = {
      id: 'gate',
      severity: 'warn',
      kind: 'invariant',
      question: 'Stacked retries?',
      why: 'Retries multiply across calls. Fix one layer.',
      evaluate: ({ raise, nodes }) => (nodes.length > 1 ? raise([nodes[1]!]) : []),
    }
    const pack: PackManifest = { id: 'one', name: 'One', version: '1.0.0', description: '', palette: [], edges: { defaults: {}, props: [] }, rules: [highAdvisory, lowBlocker] }
    useDiagram.setState(createInitialState(createRegistry([{ folder: 'one', load: () => Promise.resolve(pack) }])), true)
    await useDiagram.getState().open(model([node('alpha', 'service'), node('beta', 'service')], [], [], [{ id: 'one', version: '1.0.0' }]))
    useUi.setState({ toasts: [], reviewOpen: [], reviewFocus: null, questionTip: null, reviewScope: 'diagram', reviewView: 'conceptual' })

    try {
      const html = renderToStaticMarkup(<Findings />)
      expect(summaryOf(html)).toBe('2 questions 1 high 1 consider Show 1 CI blocker')
      expect(html).toContain('aria-label="Show 1 CI blocker: beta. Retries multiply across calls."')

      // Removing the blocking target leaves the high advisory visible and announces that nothing blocks CI.
      await useDiagram.getState().open(model([node('alpha', 'service')], [], [], [{ id: 'one', version: '1.0.0' }]))
      const after = renderToStaticMarkup(<Findings />)
      expect(summaryOf(after)).toBe('1 question 1 high No blockers in this diagram’s checks')
      expect(words(after)).toContain('Loud question?')
    } finally {
      useUi.setState({ reviewView: 'full' })
    }
  })

  it('shows No blockers in this diagram’s checks after returning from a cleared blocker when no other findings remain', async () => {
    const gate: Rule = {
      id: 'gate',
      severity: 'warn',
      kind: 'invariant',
      question: 'Stacked retries?',
      why: 'Retries multiply across calls.',
      evaluate: ({ raise, nodes }) => (nodes.length > 1 ? raise([nodes[1]!]) : []),
    }
    const pack: PackManifest = { id: 'one', name: 'One', version: '1.0.0', description: '', palette: [], edges: { defaults: {}, props: [] }, rules: [gate] }
    useDiagram.setState(createInitialState(createRegistry([{ folder: 'one', load: () => Promise.resolve(pack) }])), true)
    await useDiagram.getState().open(model([node('alpha', 'service')], [], [], [{ id: 'one', version: '1.0.0' }]))
    useUi.setState({
      reviewScope: 'diagram',
      reviewView: 'full',
      reviewAccount: {
        kind: 'cleared',
        followed: 'gate:beta',
        landed: null,
        section: null,
        stood: 'none',
        question: 'Stacked retries?',
        about: 'beta',
        blocking: true,
      },
    })

    try {
      const html = renderToStaticMarkup(<Findings />)
      expect(summaryOf(html)).toBe('0 questions No blockers in this diagram’s checks')
      expect(html).toContain('role="status" aria-live="polite"')
    } finally {
      useUi.setState({ reviewAccount: null })
    }
  })

  // A value that nobody has checked still blocks the command line's check, so the header must not say that nothing blocks.
  it('counts unconfirmed values as values to confirm, without the CI words, when no rule is proven broken', async () => {
    const guessed: Rule = {
      id: 'guessed',
      severity: 'warn',
      kind: 'invariant',
      question: 'Why?',
      why: 'Because.',
      evaluate: ({ raise, nodes }) => raise(nodes, { outcome: 'unverified' }),
    }
    await askedBy(guessed, model([node('alpha', 'service'), node('beta', 'service')], [], [], [{ id: 'one', version: '1.0.0' }]))

    expect(summaryOf(renderToStaticMarkup(<Findings />))).toBe('1 question in 2 places 1 consider Show 1 unverified check')
  })

  // Severity cannot stand in for the kind: the CLI exits 0 on a drawing whose only finding is a high advisory.
  it('says that a high advisory does not block, and that nothing blocks when every question is advisory', async () => {
    await askedBy({ id: 'loud', severity: 'high', question: 'Why?', why: 'Because.', evaluate: ({ raise, nodes }) => raise([nodes[0]!]) }, model([node('alpha', 'service')], [], [], [{ id: 'one', version: '1.0.0' }]))

    const html = renderToStaticMarkup(<Findings />)

    expect(cardNames(html)).toEqual(['High alpha · One Suggestion Why? Show it on the canvas.'])
    expect(summaryOf(html)).toBe('1 question 1 high No blockers in this diagram’s checks')
  })
})

/** A service of two stateless, autoscaling instances, as the fixture has them, so that nothing else is asked of it. */
function service(id: string, name: string): ModelNode {
  return { ...node(id, 'service', { instances: 2, stateless: true, autoscaling: true }), name }
}

/** A synchronous call that waits `timeoutMs`, without retries or a breaker. */
function call(from: string, to: string, timeoutMs: number) {
  return edge(from, to, { interaction: 'call', call: 'sync', timeoutMs, retries: 0, circuitBreaker: false })
}

describe('answering a question with a comment', () => {
  /** One open question of a service something calls, and the diagram it belongs to. */
  const openQuestion = async () => {
    useDiagram.setState(createInitialState(), true)
    await useDiagram.getState().open(model([node('lb1', 'load-balancer'), node('svc1', 'service')], [edge('lb1', 'svc1')]))
    useUi.setState({ tool: 'select', selected: { nodes: [], edges: [] }, linkFrom: null, saved: 'idle', toasts: [] })
    return mergeFindings(runRules(useDiagram.getState().model, [core]))[0]!
  }

  it('offers Answer beside putting a question aside', async () => {
    const question = await openQuestion()

    const said = renderToStaticMarkup(<Findings />)

    expect(said).toContain('Answer with a comment')
    expect(said).toContain(question.question)
  })

  it('takes the answered question out of the questions still open, and lists it under Answered with its answer', async () => {
    const question = await openQuestion()
    useDiagram.getState().addComment(questionKey(question), 'Asha', 'Accepted risk: the vendor guarantees failover.')

    const said = renderToStaticMarkup(<Findings />)

    expect(said).not.toContain('All questions have been answered.')
    expect(said).toContain('Answered')
    expect(said).toContain('Accepted risk: the vendor guarantees failover.')
    expect(said).toContain('Take the answer away')
    // It is no longer among what is open.
    const openPart = said.split('Answered')[0]!
    expect(openPart).not.toContain(question.question)
  })

  it('acknowledges the last answer instead of saying the rules found nothing', async () => {
    await openQuestion()
    for (const question of mergeFindings(useDiagram.getState().findings)) {
      useDiagram.getState().addComment(questionKey(question), 'Asha', 'Reviewed.')
    }
    const said = words(renderToStaticMarkup(<Findings />))
    expect(said).toContain('All questions have been answered.')
    expect(said).not.toContain('No questions from the current rules.')
  })

  it('says when the question was answered as a readable date, and keeps the stored value for machines', async () => {
    const question = await openQuestion()
    const at = '2026-12-13T10:15:00.123Z'
    useDiagram.getState().addComment(questionKey(question), 'Asha', 'Accepted risk.', at)

    const html = renderToStaticMarkup(<Findings />)

    expect(html).toMatch(new RegExp(`<time[^>]*dateTime="${at}"[^>]*>${commentDate(at)}</time>`))
    expect(html.replace(/<[^>]+>/g, ' ')).not.toContain(at)
  })

  it('shows an answer whose offset has no colon as a date, and gives machines the stored text', async () => {
    const question = await openQuestion()
    const at = '2026-12-13T10:15:00+0530'
    useDiagram.getState().addComment(questionKey(question), 'Asha', 'Accepted risk.', at)

    expect(renderToStaticMarkup(<Findings />)).toContain(`<time class="comments__when" dateTime="${at}">${commentDate('2026-12-13T10:15:00+05:30')}</time>`)
  })

  it.each(['0', '2026-02-30T12:00:00Z'])('shows a stored time of "%s" as it stands, and gives machines no date', async (at) => {
    const question = await openQuestion()
    useDiagram.getState().addComment(questionKey(question), 'Asha', 'Accepted risk.', at)

    const html = renderToStaticMarkup(<Findings />)

    expect(html).toContain(`<span class="comments__when">${at}</span>`)
    expect(html).not.toContain('<time')
  })

  it('brings the question back when its answer is taken away', async () => {
    const question = await openQuestion()
    useDiagram.getState().addComment(questionKey(question), 'Asha', 'Accepted risk.')
    const answer = useDiagram.getState().model.comments?.find((comment) => comment.target === questionKey(question))
    if (!answer) throw new Error('The answer was not kept.')

    useDiagram.getState().removeComment(answer.id)

    expect(renderToStaticMarkup(<Findings />)).toContain(question.question)
  })
})

describe('the design notes of the review', () => {
  it('are offered from the review itself, where the questions they carry are', () => {
    useDiagram.setState(createInitialState(), true)
    useDiagram.getState().open(model([node('svc1', 'service')], []))
    useUi.setState({ tool: 'select', selected: { nodes: [], edges: [] }, linkFrom: null, saved: 'idle', toasts: [] })

    expect(renderToStaticMarkup(<Findings />)).toContain('Design notes')
  })
})

describe('who is responsible, in the review', () => {
  it('is said once for the diagram, and takes no room where nobody is named', async () => {
    useDiagram.setState(createInitialState(), true)
    useUi.setState({ reviewScope: 'diagram' })
    const drawing = model([node('svc1', 'service')], [])
    await useDiagram.getState().open({ ...drawing, responsibilities: [{ aspect: 'security', responsible: 'Platform team' }, { aspect: 'cost', responsible: 'Finance' }] })
    expect(renderToStaticMarkup(<Findings />).match(/Responsible for/g)).toHaveLength(2)

    await useDiagram.getState().open(drawing)
    expect(renderToStaticMarkup(<Findings />)).not.toContain('esponsible')
  })
})

describe('the reason a question was put aside', () => {
  /** One open question of a service something calls, as the review groups it. */
  const singleInstanceAsked = () => {
    const m = model([node('lb1', 'load-balancer'), node('svc1', 'service')], [edge('lb1', 'svc1')])
    const question = mergeFindings(runRules(m, [core]))[0]
    if (!question) throw new Error('The core rules ask nothing of a service something calls.')
    return question
  }

  it('has a place on the card, kept with the diagram, and says the reason there', () => {
    const question = singleInstanceAsked()
    useDiagram.setState(createInitialState(), true)
    useDiagram.getState().open(model([node('lb1', 'load-balancer'), node('svc1', 'service')], [edge('lb1', 'svc1')]))
    useDiagram.getState().setDismissed(question.findings.map(findingKey), true)
    useUi.setState({ tool: 'select', selected: { nodes: [], edges: [] }, linkFrom: null, saved: 'idle', toasts: [] })

    const card = () =>
      renderToStaticMarkup(<FindingCard question={question} about="Service 1" putAside open onToggle={() => undefined} nameOf={(id) => id} leave={() => undefined} />)

    const empty = card()
    expect(empty).toContain('Why was this put aside?')
    expect(empty).not.toContain('value="Accepted risk: traffic stays inside the cluster."')

    useDiagram.getState().setDismissalNote(questionKey(question), 'Accepted risk: traffic stays inside the cluster.')

    expect(card()).toContain('value="Accepted risk: traffic stays inside the cluster."')
    expect(useDiagram.getState().model.dismissalNotes?.[questionKey(question)]).toBe('Accepted risk: traffic stays inside the cluster.')
  })

  it('leaves no reason behind in the model when it is emptied', () => {
    const question = singleInstanceAsked()
    useDiagram.setState(createInitialState(), true)
    useDiagram.getState().open(model([node('lb1', 'load-balancer'), node('svc1', 'service')], [edge('lb1', 'svc1')]))
    useDiagram.getState().setDismissed(question.findings.map(findingKey), true)
    useDiagram.getState().setDismissalNote(questionKey(question), 'Because upstream retries cover it.')
    useDiagram.getState().setDismissalNote(questionKey(question), '')

    expect(useDiagram.getState().model.dismissalNotes?.[questionKey(question)]).toBeUndefined()
  })

  // The way back to the review, from a press on a card that showed its target on the canvas, lands where
  // the press left. A card that was put aside lives in its own section, shut while it is not asked for:
  // the way back opens it, so the card it lands on is there to be found.
  it('opens the put-aside section for the card the way back lands on', async () => {
    const question = singleInstanceAsked()
    useDiagram.setState(createInitialState(), true)
    await useDiagram.getState().open(model([node('lb1', 'load-balancer'), node('svc1', 'service')], [edge('lb1', 'svc1')]))
    useDiagram.getState().setDismissed(question.findings.map(findingKey), true)
    useUi.setState({ reviewReturn: returnWordOf(question, question.findings[0]!, (id) => id, []) })

    const html = renderToStaticMarkup(<Findings />)
    // The section stands open, with the card it lands on among those shown, and the words that say it can be shut.
    expect(words(html)).toContain('Hide 1 put aside')
    expect(html).toContain(`data-question="${presentationKey(question)}"`)
  })
})

// What is said of the question the review left from (#509): drawn at the head of the card the way back landed on, in
// whichever section it stands, which is marked with it, for as long as it holds; and at the top of the review where no card
// is landed on.
describe('what is said of the question the review left from', () => {
  const HANGS = 'What happens when the downstream hangs?'
  const ABOUT = 'Service 1 → Cache 1'
  /** What is written, as the page shows it. */
  const written = (html: string) => words(html).replace(/&#x27;/g, "'")
  /** The open cards of the drawing, in the order they are read. */
  const cards = () => groupFindings(useDiagram.getState().findings, [core]).flatMap(([, own]) => own)
  /** The markup of one card, wherever it stands: from its list item to the next card's. */
  const itemOf = (html: string, key: string) => {
    const at = html.indexOf(`data-question="${key}"`)
    const to = html.indexOf('data-question="', at + 1)
    return html.slice(html.lastIndexOf('<li', at), to === -1 ? undefined : to)
  }
  const said = { kind: 'cleared', followed: 'core-no-timeout:gone', question: HANGS, about: ABOUT } as const

  beforeEach(async () => {
    useDiagram.setState(createInitialState(), true)
    await useDiagram.getState().open(model([node('svc1', 'service'), node('db1', 'database'), node('c1', 'cache')], [edge('svc1', 'db1'), edge('svc1', 'c1')]))
    useUi.setState({ toasts: [], reviewOpen: [], reviewFocus: null, questionTip: null, reviewAccount: null, reviewReturn: null })
  })

  it('stands at the head of the open card it landed on, as a status, and marks that card', () => {
    const landed = cards().find((card) => card.findings.length > 1)!
    useUi.setState({ reviewAccount: { ...said, landed: presentationKey(landed), section: 'open', stood: 'before' } })

    const html = renderToStaticMarkup(<Findings />)
    const item = itemOf(html, presentationKey(landed))
    expect(html.slice(html.lastIndexOf('<li', html.indexOf(`data-question="${presentationKey(landed)}"`)), html.indexOf(`data-question="${presentationKey(landed)}"`))).toContain('is-marked')
    expect(item).toMatch(/<li[^>]*>\s*<p class="review__account" role="status">/)
    expect(html.split('review__account').length - 1).toBe(1)
    expect(written(item)).toContain(`The question before this one is no longer asked: '${HANGS}' · about ${ABOUT}.`)
  })

  it('says a question asked in another form is asked in other words, and not that it is gone', () => {
    const landed = cards()[0]!
    useUi.setState({ reviewAccount: { kind: 'changed', followed: findingKey(landed.findings[0]!), landed: presentationKey(landed), section: 'open' } })

    const saidOnce = written(renderToStaticMarkup(<Findings />))
    expect(saidOnce).toContain('This question is asked in other words now.')
    expect(saidOnce).not.toContain('no longer asked')
  })

  // The review was stopped here (round 1): a changed question that joined Answered, or the put aside, was focused and
  // nothing was said or marked, since only the open cards were given the words.
  it('stands in the card it landed on among the answered, and among the put aside, and marks it there', async () => {
    const [, second, third] = cards() as [Question, Question, Question]
    await useDiagram.getState().addComment(questionKey(second), 'Dilip', 'Left as it is for now.')
    useDiagram.getState().setDismissed(third.findings.map(findingKey), true)

    useUi.setState({ reviewAccount: { kind: 'changed', followed: findingKey(second.findings[0]!), landed: presentationKey(second), section: 'answered' } })
    const answered = renderToStaticMarkup(<Findings />)
    expect(itemOf(answered, presentationKey(second))).toContain('is-marked')
    expect(itemOf(answered, presentationKey(second))).toMatch(/<li[^>]*>\s*<p class="review__account" role="status">This question is asked in other words now\.<\/p>/)
    expect(answered.indexOf('aria-label="Answered"')).toBeLessThan(answered.indexOf(`data-question="${presentationKey(second)}"`))

    // Among the put aside, in a section that stands open for the landing from the first draw.
    useUi.setState({
      reviewReturn: returnWordOf(third, third.findings[0]!, (id) => id, []),
      reviewAccount: { kind: 'changed', followed: findingKey(third.findings[0]!), landed: presentationKey(third), section: 'aside' },
    })
    const aside = renderToStaticMarkup(<Findings />)
    expect(words(aside)).toContain('Hide 1 put aside')
    expect(itemOf(aside, presentationKey(third))).toContain('is-marked')
    expect(written(itemOf(aside, presentationKey(third))).replace('Bring this question back', '')).toContain('This question is asked in other words now.')
    expect(aside.split('review__account').length - 1).toBe(1)
    useUi.setState({ reviewReturn: null })
  })

  it('goes once its card is put aside, brought back, or its answer is taken away', async () => {
    const [first, second] = cards() as [Question, Question]
    useUi.setState({ reviewAccount: { ...said, landed: presentationKey(first), section: 'open', stood: 'before' } })
    expect(renderToStaticMarkup(<Findings />)).toContain('review__account')

    // Put aside: the card leaves the open questions, and the words go with it.
    useDiagram.getState().setDismissed(first.findings.map(findingKey), true)
    expect(renderToStaticMarkup(<Findings />)).not.toContain('review__account')

    // Among the answered, then its answer taken away: the card comes back to the open questions, and the words do not follow.
    await useDiagram.getState().addComment(questionKey(second), 'Dilip', 'Left as it is for now.')
    useUi.setState({ reviewAccount: { ...said, landed: presentationKey(second), section: 'answered', stood: 'none' } })
    expect(renderToStaticMarkup(<Findings />)).toContain('review__account')
    for (const comment of useDiagram.getState().model.comments ?? []) useDiagram.getState().removeComment(comment.id)
    expect(renderToStaticMarkup(<Findings />)).not.toContain('review__account')
  })

  it('goes once the question is asked again, as after an undo', () => {
    const gone = cards()[0]!
    useUi.setState({ reviewAccount: { ...said, followed: findingKey(gone.findings[0]!), landed: null, section: null, stood: 'none' } })
    expect(renderToStaticMarkup(<Findings />)).not.toContain('review__account')
  })

  it('stands at the top of the review, under its head and before the cards, where no card is landed on', () => {
    useUi.setState({ reviewAccount: { ...said, landed: null, section: null, stood: 'none' } })

    const html = renderToStaticMarkup(<Findings />)
    const at = html.indexOf('class="review__account" role="status"')
    expect(at).toBeGreaterThan(html.indexOf('</header>'))
    expect(html.slice(0, at)).not.toContain('data-question=')
    expect(written(html)).toContain(`No longer asked: '${HANGS}' · about ${ABOUT}.`)
  })
})

/*
 * The whole system (the systems change, phase 5A): the review can look past one diagram and list
 * every open question of the system the diagram belongs to, grouped diagram by diagram in the order
 * the tree hangs, each group said with the way to it from the top. From there a question is followed
 * to its own diagram; what is put aside, answered or edited stays with the diagram it is asked in.
 */
describe('the review of the whole system', () => {
  /** The trap drawing kept as a diagram, with all but `open` of its findings put aside. `blocks` are extra blocks it carries, for its children to hang from. */
  const diagramAsking = async (id: string, name: string, open: number, over: Partial<StoredDiagram> = {}, blocks: string[] = []): Promise<StoredDiagram> => {
    const kept = await openedTrap()
    const drawn = { ...kept, nodes: [...kept.nodes, ...blocks.map((id) => node(id, 'service'))] }
    const all = coreFindings(drawn)
    const aside = all.slice(open).map((finding) => findingKey(finding))
    return stored(id, name, [], { ...over, model: { ...drawn, dismissed: aside } })
  }

  /** The plan's fixture: Payments asking 2 / 3 / 4 / 0, and a second system asking 7, as kept diagrams. */
  const twoSystems = async () => {
    const root = await diagramAsking('root', 'Payments overview', 2, { systemId: 'pay' }, ['api', 'ledger'])
    const api = await diagramAsking('api', 'Payment API', 3, { systemId: 'pay', parent: { diagramId: 'root', blockId: 'api' } }, ['fraud'])
    const fraud = await diagramAsking('fraud', 'Fraud detection', 4, { systemId: 'pay', parent: { diagramId: 'api', blockId: 'fraud' } })
    const ledger = await diagramAsking('ledger', 'Ledger', 0, { systemId: 'pay', parent: { diagramId: 'root', blockId: 'ledger' } })
    return [root, api, fraud, ledger]
  }

  /** The browser's storage the diagrams are kept in, filled anew for each test. */
  let backing: StorageLike

  /** The stores set to the fixture, with the named diagram on screen. The storage stand-in is installed by the test's own beginning. */
  const openRootOf = async (diagrams: StoredDiagram[], onScreen = diagrams[0]!.id) => {
    const entries = new Map<string, string>()
    backing = {
      getItem: (key: string) => entries.get(key) ?? null,
      setItem: (key: string, value: string) => void entries.set(key, value),
      removeItem: (key: string) => void entries.delete(key),
    }
    useDiagrams.setState(createDiagramsState(), true)
    // Each system is named, so the kept save stands: a diagram of a system that is not there is refused.
    const systems: Record<string, SystemRecord> = {}
    for (const diagram of diagrams) {
      if (diagram.parent !== null || systems[diagram.systemId] !== undefined) continue
      systems[diagram.systemId] = systemRecord(diagram.systemId, diagram.name, diagram.id)
    }
    const saved = savedWith(diagrams, { open: onScreen, systems })
    saveSaved(saved, backing)
    const listing = summariesOf(saved)
    useDiagrams.setState({ listing, id: onScreen, name: diagrams.find((diagram) => diagram.id === onScreen)?.name ?? '' })
    await useDiagram.getState().open(diagrams.find((diagram) => diagram.id === onScreen)!.model)
    useUi.setState({ toasts: [], reviewOpen: [], reviewFocus: null, questionTip: null, reviewScope: 'diagram', reviewView: 'full' })
  }

  beforeEach(async () => {
    await openRootOf(await twoSystems())
    useDiagramStorage(backing)
  })

  it('offers the two scopes at the top, this diagram the one chosen at first', () => {
    const html = renderToStaticMarkup(<Findings />)
    const scopeGroup = html.match(/role="radiogroup" aria-label="Review scope"[\s\S]*?<\/span>/)?.[0] ?? ''
    expect(scopeGroup).not.toBe('')
    // One scope is chosen, and at first it is this diagram's own.
    expect(scopeGroup.split('aria-checked="true"').length - 1).toBe(1)
    expect(scopeGroup).toMatch(/aria-checked="true"[\s\S]{0,120}>This diagram</)
    expect(scopeGroup).toContain('>Whole system<')
  })

  it('with the whole system chosen, lists the questions diagram by diagram in tree order, each with its way from the top', () => {
    useUi.setState({ reviewScope: 'system' })
    const html = renderToStaticMarkup(<Findings />)
    const said = words(html)

    expect(said).toContain('Payments overview')
    expect(said).toContain('Payment API')
    expect(said).toContain('Fraud detection')
    // A diagram asking nothing is not listed, and another system's diagrams are not either.
    expect(said).not.toContain('Ledger')
    // The way from the top is said under the name, and each group says what it asks alone.
    expect(said).toContain('2 questions')
    expect(said).toContain('3 questions')
    expect(said).toContain('4 questions')
    // In the order the tree hangs: root, its child, its child's child.
    expect(html.indexOf('Payments overview')).toBeLessThan(html.indexOf('Payment API'))
    expect(html.indexOf('Payment API')).toBeLessThan(html.indexOf('Fraud detection'))
  })

  it('hides the scope and the view on an empty canvas when no diagram of the system asks anything, even with the whole system chosen before', async () => {
    await openRootOf([stored('blank', 'Blank overview', [], { systemId: 'blank' })])
    useDiagramStorage(backing)
    for (const reviewScope of ['diagram', 'system'] as const) {
      useUi.setState({ reviewScope })
      const html = renderToStaticMarkup(<Findings />)
      expect(html).not.toContain('aria-label="Review scope"')
      expect(html).not.toContain('aria-label="Review view"')
      expect(words(html)).toContain('Add a few blocks and connect them.')
    }
  })

  it('keeps the scope on an empty canvas while another diagram of the system asks something, and lists it', async () => {
    const root = await diagramAsking('root', 'Payments overview', 2, { systemId: 'pay' }, ['api'])
    const blank = stored('blank', 'Payment API', [], { systemId: 'pay', parent: { diagramId: 'root', blockId: 'api' } })
    await openRootOf([root, blank], 'blank')
    useDiagramStorage(backing)
    const own = renderToStaticMarkup(<Findings />)
    expect(own).toContain('aria-label="Review scope"')
    expect(own).not.toContain('aria-label="Review view"')

    useUi.setState({ reviewScope: 'system' })
    const whole = renderToStaticMarkup(<Findings />)
    expect(whole).toContain('aria-label="Review scope"')
    expect(words(whole)).toContain('Payments overview')
  })

  it('keeps both choices once a block is drawn, though nothing is asked', async () => {
    await openRootOf([stored('one', 'One block', [node('svc1', 'service')], { systemId: 'one' })])
    useDiagramStorage(backing)
    const html = renderToStaticMarkup(<Findings />)
    expect(html).toContain('aria-label="Review scope"')
    expect(html).toContain('aria-label="Review view"')
  })

  it('says plainly when the system it belongs to asks nothing', async () => {
    await openRootOf([stored('quiet', 'Quiet overview', [node('hush', 'service')], { systemId: 'calm' }), stored('hush', 'Hush, inside', [], { systemId: 'calm', parent: { diagramId: 'quiet', blockId: 'hush' } })])
    useDiagramStorage(backing)
    useUi.setState({ reviewScope: 'system' })
    const said = words(renderToStaticMarkup(<Findings />))

    expect(said).toContain('No open questions in this system')
    expect(said).not.toContain('Whole system lists')
  })

  it('follows a question to its own diagram, and keeps the putting aside and answering to the diagram each is asked in', () => {
    useUi.setState({ reviewScope: 'system' })
    const html = renderToStaticMarkup(<Findings />)

    // Every row leads to the diagram it is asked in; none of the cards' ways of editing a question are here.
    expect(buttonNames(html)).toContain('Open this question in Payment API')
    expect(buttonNames(html).filter((one) => one?.startsWith('Put') || one?.startsWith('Answer'))).toEqual([])
    // Each row is known by the diagram it is asked in, so two diagrams asking alike stay apart.
    expect(html).toContain('data-question="api::')
    expect(html).toContain('data-question="fraud::')
  })

  it('offers the children that ask something in this diagram review alone, and not in the whole system review', () => {
    // This diagram's own review points down, at the children that ask something of their own.
    const html = renderToStaticMarkup(<Findings />)
    const said = words(html)
    expect(said).toContain('Payment API has 3 open questions.')
    expect(said).not.toContain('Ledger has')
    expect(buttonNames(html)).toContain('Open Payment API')
    // Pointing is all it does: it is not a question to put aside or answer.
    const inside = html.match(/<section class="review__aside" aria-label="Diagrams inside">[\s\S]*?<\/section>/)?.[0] ?? ''
    expect(buttonNames(inside)).toEqual(['Open Payment API'])

    // The whole system lists the child's questions itself; pointing at them again would say it twice.
    useUi.setState({ reviewScope: 'system' })
    expect(words(renderToStaticMarkup(<Findings />))).not.toContain('Payment API has')
  })

  it('marks the row a canvas badge stands for, as a card is marked', async () => {
    useUi.setState({ reviewScope: 'system' })
    const review = systemReviewOf(await twoSystems(), 'root')
    const key = presentationKey(review.diagrams[0]!.questions[0]!)
    useUi.setState({ reviewFocus: { target: 'lb', keys: [key], byKeys: false, at: Date.now() } })

    const html = renderToStaticMarkup(<Findings />)
    expect(html).toContain('is-marked')
    expect(html).toContain(`data-question="root::${key}"`)
  })

  // The overview's Review tab builds its rows from the review of the system, and a press on one of a
  // row's targets follows the question with the key that row carries (overviewOps → overviewJump).
  // The card it lands on is to open, be marked and be scrolled to, in either scope.
  it('marks and opens the card a question of the overview lands on, in both scopes', async () => {
    const members = loadSaved(backing).saved!.diagrams
    const rows = questionRowsOf(systemReviewOf(members, 'root').diagrams, members)
    const row = rows[0]!
    const target = row.targets[0]!

    await jumpTo(row.diagramId, target.targetId, target.key, members)
    expect(useUi.getState().reviewOpen).toEqual([target.key])

    // This diagram's review: the card the key names is the one marked, and it is opened.
    const marked = (html: string) => (html.match(/<li class="finding [^"]*is-marked"/g) ?? [])
    const diagramView = renderToStaticMarkup(<Findings />)
    expect(marked(diagramView)).toEqual([`<li class="finding is-${row.severity} is-marked"`])
    expect(diagramView).toContain(`data-question="${target.key}"`)

    // The whole system: the row it is asked in is marked the same way.
    useUi.setState({ reviewScope: 'system' })
    const systemView = renderToStaticMarkup(<Findings />)
    expect(systemView).toContain(`<li class="finding is-${row.severity} is-marked" data-question="${row.diagramId}::${target.key}">`)
  })

  it('opens a question about several things to its blocks, each leading to its own place', async () => {
    // Two unproven connections: the rules ask one question of both, the way they do of several things.
    const pair = stored('pair', 'Pair overview', [], {
      systemId: 'psys',
      model: model([node('svc1', 'service'), node('db1', 'database'), node('c1', 'cache')], [edge('svc1', 'db1'), edge('svc1', 'c1')]),
    })
    await openRootOf([pair], 'pair')
    useDiagramStorage(backing)
    const review = systemReviewOf([pair], 'pair')
    const several = review.diagrams.flatMap((group) => group.questions.map((question) => ({ group, question }))).find((one) => one.question.findings.length > 1)
    if (several === undefined) throw new Error('the fixture asks nothing of several things at once')
    const key = reviewQuestionKey(several.group.diagramId, several.question)
    useUi.setState({ reviewScope: 'system', reviewOpen: [key] })
    const html = renderToStaticMarkup(<Findings />)

    // The card says what it is about, and opens to name each one.
    expect(html).toContain('aria-expanded="true"')
    expect(html).toContain('What the question is about')
    // Each of its targets leads on its own, and to the diagram they are asked in.
    const targets = html.match(/<ul class="finding__targets"[\s\S]*?<\/ul>/)?.[0] ?? ''
    const named = [...targets.matchAll(/aria-label="Show ([^"]*) in ([^"]*)"/g)].map((m) => `${m[1]} in ${m[2]}`)
    expect(named.length).toBe(several.question.findings.length)
    expect(named.every((one) => one.endsWith(`in ${several.group.name}`))).toBe(true)
    // Naming is all a target row does here: the putting aside stays with the owning diagram.
    expect(targets).not.toContain('finding__row-action')
  })

  it('counts a question put aside on the diagram on screen as no longer asked, before the save', () => {
    useUi.setState({ reviewScope: 'system' })
    const asked = coreFindings(useDiagram.getState().model)
    useDiagram.getState().setDismissed([findingKey(asked[0]!)], true)

    // The root's own group says one question where it said two, and the other groups are untouched.
    const said = words(renderToStaticMarkup(<Findings />))
    expect(said).toContain('1 question ')
    expect(said).toContain('3 questions')
    expect(said).toContain('4 questions')
  })
})

describe('keeping an answer as a decision (roadmap #172)', () => {
  it('offers it beside an answered question, and records the answer as the decision (roadmap #172)', async () => {
    useDiagram.setState(createInitialState(), true)
    await useDiagram.getState().open(model([node('lb1', 'load-balancer'), node('svc1', 'service')], [edge('lb1', 'svc1')]))
    useUi.setState({ tool: 'select', selected: { nodes: [], edges: [] }, linkFrom: null, saved: 'idle', toasts: [], reviewScope: 'diagram' })
    const question = mergeFindings(runRules(useDiagram.getState().model, [core]))[0]!
    useDiagram.getState().addComment(questionKey(question), 'Asha', 'Accepted risk: the vendor guarantees failover.')

    const said = renderToStaticMarkup(<Findings />)
    expect(said).toContain('Keep this answer as a decision')

    // The words are not retyped: the answer becomes the decision, with the question as its context.
    const [source] = Object.values(import.meta.glob<string>('./FindingCard.tsx', { eager: true, query: '?raw', import: 'default' }))
    expect(source).toMatch(/addDecision\([\s\S]{0,120}answer\.text[\s\S]{0,120}question\.question/)
  })
})

describe('conceptual review view (#226)', () => {
  const OUTLINE = 'Client app\n  Orders API\n    Real-time stream\n    Billing API'

  function openOutlineModel() {
    const built = systemFromOutline(OUTLINE, [core])
    if (!built.ok) throw new Error(built.trouble)
    return built.model
  }

  beforeEach(() => {
    useDiagram.setState(createInitialState(), true)
    useUi.setState({ toasts: [], reviewOpen: [], reviewFocus: null, questionTip: null, reviewScope: 'diagram', reviewView: 'full', reviewDeploymentOpen: false })
  })

  it('groups deployment assumptions separately in conceptual view while keeping counts and invariants accessible', async () => {
    const outlineModel = openOutlineModel()
    await useDiagram.getState().open(outlineModel)

    const fullHtml = renderToStaticMarkup(<Findings />)
    expect(fullHtml).toContain('aria-label="Review scope"')
    expect(fullHtml).toContain('aria-label="Review view"')
    expect(words(fullHtml)).toContain('1 high')
    expect(words(fullHtml)).toContain('3 consider')
    expect(words(fullHtml)).toContain('Show 1 unverified check')
    expect(words(fullHtml)).not.toMatch(/\d+ blocks? CI/)
    expect(fullHtml).toContain('What happens when this instance dies?')

    useUi.getState().setReviewView('conceptual')
    const conceptualHtml = renderToStaticMarkup(<Findings />)
    expect(conceptualHtml).toContain('role="status" aria-live="polite"')
    expect(words(conceptualHtml)).toContain('3 consider')
    expect(words(conceptualHtml)).toContain('1 about running it, grouped below')
    expect(words(conceptualHtml)).toContain('Show 1 unverified check')
    expect(conceptualHtml).toContain('aria-label="Questions about running it"')
    expect(conceptualHtml).toContain('Show 1 question about running it')
    expect(conceptualHtml).toContain('aria-expanded="false"')
    // Invariants and conceptual questions remain in the main list.
    expect(conceptualHtml).toContain('Has a person checked this value?')
    expect(conceptualHtml).toContain('Who is allowed to call this?')
    expect(conceptualHtml).toContain('What happens when the downstream hangs?')
    // Deployment card is collapsed until expanded.
    expect(conceptualHtml).not.toContain('What happens when this instance dies?')

    // Switching back restores full review without mutating model, answers, enabled rules, or rule results.
    const snapshot = JSON.stringify(useDiagram.getState().model)
    const beforeRules = runRules(useDiagram.getState().model, [core])
    useUi.getState().setReviewView('full')
    const restoredHtml = renderToStaticMarkup(<Findings />)
    expect(restoredHtml).toContain('What happens when this instance dies?')
    expect(JSON.stringify(useDiagram.getState().model)).toBe(snapshot)
    expect(runRules(useDiagram.getState().model, [core])).toEqual(beforeRules)
  })

  it('auto-expands deployment assumptions when reviewFocus targets a deployment card', async () => {
    const outlineModel = openOutlineModel()
    await useDiagram.getState().open(outlineModel)
    const deploymentQuestion = mergeFindings(runRules(outlineModel, [core]).filter((f) => f.ruleId === 'core-single-instance-service'))[0]!
    useUi.setState({
      reviewView: 'conceptual',
      reviewDeploymentOpen: true,
      reviewFocus: { target: 'svc1', keys: [presentationKey(deploymentQuestion)], byKeys: true, at: Date.now() },
    })

    const html = renderToStaticMarkup(<Findings />)
    expect(html).toContain('Hide 1 question about running it')
    expect(html).toContain('aria-expanded="true"')
    expect(html).toContain('What happens when this instance dies?')
  })

  it('keeps Deployment assumptions collapsed when Hide is chosen even while a return message or highlight stands', async () => {
    const outlineModel = openOutlineModel()
    await useDiagram.getState().open(outlineModel)
    const deploymentQuestion = mergeFindings(runRules(outlineModel, [core]).filter((f) => f.ruleId === 'core-single-instance-service'))[0]!
    const key = presentationKey(deploymentQuestion)
    useUi.setState({
      reviewView: 'conceptual',
      reviewDeploymentOpen: false,
      reviewFocus: { target: 'svc1', keys: [key], byKeys: false, at: Date.now() },
      reviewAccount: { kind: 'changed', followed: findingKey(deploymentQuestion.findings[0]!), landed: key, section: 'open' },
    })

    const html = renderToStaticMarkup(<Findings />)
    expect(html).toContain('Show 1 question about running it')
    expect(html).toContain('aria-expanded="false"')
    expect(html).not.toContain('What happens when this instance dies?')
  })

  it('groups writer-rate database sizing with deployment assumptions and updates counts in both views', async () => {
    const sizedModel = model(
      [
        { ...node('svc', 'service', { requestsPerSecond: 1000 }), name: 'Orders API' },
        { ...node('db', 'database'), name: 'Orders DB' },
      ],
      [edge('svc', 'db', { interaction: 'writes' })],
    )
    await useDiagram.getState().open(sizedModel)
    const fullHtml = renderToStaticMarkup(<Findings />)
    expect(fullHtml).toContain('How much data does this hold over time?')

    useUi.setState({ reviewView: 'conceptual', reviewDeploymentOpen: false })
    const conceptualHtml = renderToStaticMarkup(<Findings />)
    expect(conceptualHtml).not.toContain('How much data does this hold over time?')
    expect(conceptualHtml).toContain('What happens when the downstream hangs?')
    const deploymentCount = runRules(sizedModel, [core]).filter(isDeploymentFinding).length
    expect(words(conceptualHtml)).toContain(`${deploymentCount} about running it, grouped below`)
    expect(conceptualHtml).toContain(`Show ${deploymentCount} questions about running it`)
    expect(fullHtml).toContain(`${deploymentCount + 1} questions`)
  })

  it('updates deployment counts for explicit counts without altering CI results', async () => {
    const explicitModel: Model = {
      ...openOutlineModel(),
      nodes: openOutlineModel().nodes.map((one) => {
        if (one.id === 'svc1') return { ...one, props: { instances: 2 } }
        if (one.id === 'svc2') return { ...one, props: { instances: 1 } }
        return one
      }),
    }
    await useDiagram.getState().open(explicitModel)
    useUi.setState({ reviewView: 'conceptual' })

    const html = renderToStaticMarkup(<Findings />)
    expect(words(html)).toContain('1 about running it, grouped below')
    expect(html).toContain('Show 1 question about running it')
    expect(words(html)).toContain('Show 1 unverified check')
  })

  it('explains conceptual-only empty state when only deployment assumptions remain', async () => {
    await useDiagram.getState().open(model([node('lb', 'loadBalancer'), node('svc', 'service')], [edge('lb', 'svc')]))
    useUi.setState({ reviewView: 'conceptual' })

    const html = renderToStaticMarkup(<Findings />)
    expect(words(html)).toContain('No design questions right now. 1 about running it is grouped below.')
    expect(html).toContain('Show 1 question about running it')
  })
})

describe('the decision checks of the review', () => {
  /** Opens the drawing with the core pack, as the app opens the file, and reads the review. */
  const openBound = async (drawing: Model) => {
    useDiagram.setState(createInitialState(), true)
    await useDiagram.getState().open(drawing)
    useUi.setState({ toasts: [], reviewOpen: [], reviewFocus: null, questionTip: null, reviewScope: 'diagram', reviewView: 'full' })
    return renderToStaticMarkup(<Findings />)
  }

  it('does not say there are no blockers while a check is unresolved', async () => {
    const html = await openBound(withBindings(paymentsDrawing(), [bindingFor({ serviceId: 'svc-gone' })]))
    expect(html).not.toContain('No blockers in this diagram’s checks')
    expect(html).toContain('1 unresolved decision check')
    expect(html).toContain('Decision d1 cannot be checked: The permitted service is not in this drawing.')
  })

  it('says how many decisions were checked beside the counts of the review', async () => {
    const html = await openBound(withBindings(paymentsDrawing([access('svc-payments', 'db-payments', 'reads')]), [bindingFor()]))
    expect(html).toContain('1 decision checked against the drawing')
    expect(html).toContain('1 connection checked')
    expect(html).toContain('No blockers in this diagram’s checks')
  })

  it('says nothing about decision checks on a drawing without a binding', async () => {
    const html = await openBound(paymentsDrawing([access('svc-reporting', 'db-payments', 'writes')]))
    expect(html).not.toContain('decision checked')
    expect(html).not.toContain('unresolved decision check')
  })
})
