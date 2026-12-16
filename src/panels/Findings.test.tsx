import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { core } from '../packs/core/manifest.ts'
import { manifest as healthcare } from '../packs/healthcareIndia/manifest.ts'
import { questionKey, groupFindings, mergeFindings, runRules } from '../rules/engine.ts'
import { findingKey } from '../rules/types.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { edge, model, node, openedTrap } from '../testing/fixtures.ts'

// The review moves the view to what a card is about. Nothing here has a view to move.
vi.mock('@xyflow/react', async (original) => ({ ...(await original<typeof import('@xyflow/react')>()), useReactFlow: () => ({}) }))

// The review is drawn once, the way a server draws a page, so each store is read as it is now and not as it was made (testing/drawnOnce.ts).
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))

import { FindingCard, Findings, QuestionTargets } from './Findings.tsx'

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

/** The question about the retention period, as the review groups it: one question about the stores still question about. */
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

describe('the review', () => {
  beforeEach(async () => {
    useDiagram.setState(createInitialState(), true)
    await useDiagram.getState().open(fourStores())
    useUi.setState({ toasts: [], reviewOpen: [], reviewFocus: null, questionTip: null })
  })

  it('draws one card for a question question of four blocks, and says how many there are', () => {
    const html = renderToStaticMarkup(<Findings />)

    // Question once, and not once for each store.
    expect(html.split(RETENTION).length - 1).toBe(1)
    expect(words(html)).toContain('4 blocks')
    // The other questions the pack asks of each store are drawn once each as well.
    expect(html.split('<li class="finding').length - 1).toBeLessThan(10)
  })

  it("counts a pack's questions as the tab does, one for each block question about, however few cards they fill", () => {
    const question = runRules(useDiagram.getState().model, [core, healthcare]).filter((finding) => finding.packId === healthcare.id).length
    const said = words(renderToStaticMarkup(<Findings />))

    expect(said).toContain(`${question} questions`)
    expect(question).toBeGreaterThan(4)
  })

  it('counts connections as connections', async () => {
    // Two calls with no timeout chosen: core asks the same gentle question about each.
    await useDiagram.getState().open(model([node('svc1', 'service'), node('db1', 'database'), node('c1', 'cache')], [edge('svc1', 'db1'), edge('svc1', 'c1')]))
    const html = renderToStaticMarkup(<Findings />)

    // Question once, about both.
    expect(html.split('What happens when the downstream hangs?').length - 1).toBe(1)
    expect(words(html)).toContain('2 connections')
  })

  it("keeps a card's list open while one of its blocks is looked at, so the review can be come back to", () => {
    const closed = renderToStaticMarkup(<Findings />)
    useUi.getState().setReviewOpen([questionKey(retentionAsked())])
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

    useUi.getState().showQuestions({ node: 'curated' }, [questionKey(question)])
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
    useUi.getState().setReviewOpen([questionKey(question)])

    useDiagram.getState().setDismissed([findingKey(question.findings[0]!)], true)
    const html = renderToStaticMarkup(<Findings />)

    // The question is known by its words and not by the first block it asks about, so the list does not fold up.
    expect(html).toContain('What the question is about')
    expect(words(html)).toContain('3 blocks')
    expect(words(html)).toContain('curated analytics registry')
    expect(words(html)).not.toContain('raw curated')
  })

  // Found by hand: pressing a question picked its block on the canvas and swapped the review for that block's properties, so
  // the list being read through was gone. The review now stays, and offers the properties from the card.
  it('offers the properties of a block it is about once that block is picked, and nothing until then', async () => {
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
    const html = renderToStaticMarkup(<FindingCard open={false} onToggle={() => {}} question={retention} about="4 blocks" nameOf={(id) => id} />)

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
    const html = renderToStaticMarkup(<QuestionTargets question={retentionAsked()} nameOf={(id) => id.toUpperCase()} putAside={false} />)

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
    expect(said).not.toContain('Connect the blocks')
  })

  it('tells someone whose blocks are not joined to connect them', async () => {
    // Two services, which the rules ask nothing of while nothing calls them.
    await useDiagram.getState().open(model([node('svc1', 'service'), node('svc2', 'service')]))

    expect(words(renderToStaticMarkup(<Findings />))).toContain('Connect the blocks so the rules have something to read.')
  })

  // Found with the trap drawing: eight blocks joined by ten connections, and a review that said to connect the blocks. The trap
  // asks what it should now, so the drawing the rules ask nothing of is built here.
  it('does not tell someone whose blocks are joined to connect them when the rules ask nothing', async () => {
    // Two instances, replicas, backups and a timeout: everything a rule reads has been said.
    await useDiagram.getState().open(model([node('svc', 'service', { instances: 2 }), node('db', 'database', { replicas: 3, backups: true, stateful: true })], [edge('svc', 'db', { interaction: 'writes', timeoutMs: 500 })]))

    const said = words(renderToStaticMarkup(<Findings />))

    expect(useDiagram.getState().findings).toEqual([])
    expect(said).not.toContain('Connect the blocks')
    expect(said).toContain('No questions from the current rules.')
    expect(said).toContain('They do not check everything.')
  })

  it('says that every question was put aside, rather than that there were none', async () => {
    const question = useDiagram.getState().findings.map(findingKey)
    useDiagram.getState().setDismissed(question, true)

    const said = words(renderToStaticMarkup(<Findings />))

    expect(question.length).toBeGreaterThan(0)
    expect(said).not.toContain('Connect the blocks')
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
    const html = renderToStaticMarkup(<QuestionTargets question={{ ...mergeFindings(aside)[0]!, findings: aside }} nameOf={(id) => id} putAside />)

    expect(buttonNames(html).filter((name) => name?.startsWith('Bring'))).toEqual([
      'Bring the question about raw back',
      'Bring the question about curated back',
      'Bring the question about analytics back',
      'Bring the question about registry back',
    ])
  })
})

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

    expect(said).toContain('Answered')
    expect(said).toContain('Accepted risk: the vendor guarantees failover.')
    expect(said).toContain('Take the answer away')
    // It is no longer among what is open.
    const openPart = said.split('Answered')[0]!
    expect(openPart).not.toContain(question.question)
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
      renderToStaticMarkup(<FindingCard question={question} about="Service 1" putAside open onToggle={() => undefined} nameOf={(id) => id} />)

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
})
