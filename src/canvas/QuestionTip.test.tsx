import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { core } from '../packs/core/manifest.ts'
import { manifest as healthcare } from '../packs/healthcareIndia/manifest.ts'
import { questionsAbout, presentationKey, groupFindings, mergeFindings } from '../rules/engine.ts'
import { severityLabel } from '../rules/severity.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { edge, model, node } from '../testing/fixtures.ts'

// The list follows its badge, and asks the canvas where the view is for that alone. Nothing here has a canvas.
vi.mock('@xyflow/react', async (original) => ({
  ...(await original<typeof import('@xyflow/react')>()),
  useViewport: () => ({ x: 0, y: 0, zoom: 1 }),
  useInternalNode: () => undefined,
}))

// The list is drawn once, the way a server draws a page, so each store is read as it is now and not as it was made (testing/drawnOnce.ts).
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))

import { beside, pressBadge } from './focus.ts'
import { QuestionTip } from './QuestionTip.tsx'

/**
 * A service that writes to a store of personal data and reads through a cache, with the healthcare pack on. The store
 * carries five questions, two of them serious; the cache carries two of different strengths; the call to the store carries one.
 */
const drawn = async () => {
  useDiagram.setState(createInitialState(), true)
  await useDiagram.getState().open(
    model(
      [node('api', 'service'), node('raw', 'database', { dataClass: 'personal' }), node('cache', 'cache')],
      [edge('api', 'raw', { interaction: 'writes' }), edge('api', 'cache')],
      [],
      [
        { id: core.id, version: core.version },
        { id: healthcare.id, version: healthcare.version },
      ],
    ),
  )
}

/** The list drawn while the pointer rests on the badge of one thing, without its markup. */
const listedFor = (target: string, badge: Partial<Element> = { isConnected: true }) => {
  useUi.setState({ questionTip: { target, anchor: badge as Element } })
  return renderToStaticMarkup(<QuestionTip />)
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

describe('the questions of a badge, listed beside it', () => {
  beforeEach(async () => {
    await drawn()
    useUi.setState({ questionTip: null })
  })

  it('are listed most serious first, each with how serious it is as a word', () => {
    expect(listedFor('cache')).toBe('2 open questions Consider What happens when the data behind this cache changes? Info What happens when this cache is lost?')
  })

  it('are four at most, and the rest are counted', () => {
    const own = questionsAbout(useDiagram.getState().findings, 'raw')
    const said = listedFor('raw')

    expect(own.length).toBe(5)
    // The first four, each as the review words it, and then how many are left.
    expect(said).toBe(`5 open questions ${own.slice(0, 4).map((asked) => `${severityLabel(asked.severity)} ${asked.question}`).join(' ')} +1 more`)
    expect(said).not.toContain(own[4]!.question)
  })

  it('are said to be one where there is one', () => {
    expect(listedFor('api->raw')).toBe('1 open question Consider What happens when the downstream hangs?')
  })

  it('are nothing while no badge is rested on, and nothing once its badge has gone from the page', () => {
    expect(renderToStaticMarkup(<QuestionTip />)).toBe('')
    expect(listedFor('raw', { isConnected: false })).toBe('')
  })

  it('are named for the badge, so that the badge can say what is listed beside it', () => {
    useUi.setState({ questionTip: { target: 'cache', anchor: { isConnected: true } as Element } })

    expect(renderToStaticMarkup(<QuestionTip />)).toMatch(/^<div class="question-tip" role="tooltip" id="question-tip"/)
  })

  it('adds is-blocking only to invariant rows while preserving severity labels', () => {
    useDiagram.setState({
      findings: [
        { ruleId: 'adv', packId: 'core', severity: 'high', kind: 'advisory', targetId: 'cache', question: 'Advisory question?', why: 'Because.' },
        { ruleId: 'inv', packId: 'core', severity: 'high', kind: 'invariant', targetId: 'cache', question: 'Blocking question?', why: 'Because.' },
      ],
    })
    useUi.setState({ questionTip: { target: 'cache', anchor: { isConnected: true } as Element } })
    const html = renderToStaticMarkup(<QuestionTip />)
    expect(html).toContain(`class="question-tip__item is-high"`)
    expect(html).toContain(`class="question-tip__item is-high is-blocking"`)
    expect(html).toContain(severityLabel('high'))
  })
})

describe('where the list stands beside its badge', () => {
  // A canvas 1000 by 700, a badge 20 square, and a list 300 by 120.
  const canvas = { w: 1000, h: 700 }
  const list = { w: 300, h: 120 }
  const badge = (x: number, y: number) => ({ x, y, w: 20, h: 20 })

  it('under the badge, with the middle of the list over the middle of the badge', () => {
    expect(beside(badge(400, 200), canvas, list)).toEqual({ x: 260, y: 226 })
  })

  it('over the badge where there is no room under it', () => {
    expect(beside(badge(400, 640), canvas, list)).toEqual({ x: 260, y: 514 })
  })

  it('inside the sides of the canvas, wherever the badge is', () => {
    expect(beside(badge(0, 200), canvas, list).x).toBe(8)
    expect(beside(badge(980, 200), canvas, list).x).toBe(692)
  })

  // It is set in its place from where its badge is on the page, which a server that draws a page once cannot say. So where
  // it stands is read from the source, as the canvas's other chrome is: from the badge's own box, after each drawing of the
  // list, which is drawn again wherever the view or the block goes.
  it('is taken from where its badge is on the canvas, after each drawing of the list', () => {
    const [tip] = Object.values(import.meta.glob<string>('./QuestionTip.tsx', { eager: true, query: '?raw', import: 'default' }))

    expect(tip).toMatch(/useLayoutEffect\(\(\) => \{[^}]*?boxOnCanvas\(canvas, /)
    expect(tip).toContain('useViewport()')
    expect(tip).toContain('useInternalNode(')
  })

  // Each row is known by the name its card carries, not by the saved key alone: a rule of another
  // pack that asked twice about one thing, once proven and once on a guess, would give two
  // questions the same saved key, and two rows on one key would collide.
  it('keys its rows by the name the card is known by', () => {
    const [tip] = Object.values(import.meta.glob<string>('./QuestionTip.tsx', { eager: true, query: '?raw', import: 'default' }))

    expect(tip).toContain('key={presentationKey(question)}')
  })
})

// The count of questions on a block or a connection is a badge. Pressed, it is the way from the canvas to its cards.
describe('what pressing a badge does', () => {
  it('opens the review at the cards about that block or connection, with them marked, and picks it out', async () => {
    useDiagram.setState(createInitialState(), true)
    await useDiagram.getState().open(model([node('svc1', 'service'), node('db1', 'database'), node('svc2', 'service')], [edge('svc1', 'db1'), edge('svc2', 'db1')]))
    useUi.setState({ panelOpen: false, tab: 'properties', selected: { nodes: [], edges: [] }, reviewOpen: [], reviewFocus: null })
    const { findings, packs } = useDiagram.getState()
    const drawn = new Set(groupFindings(findings, packs).flatMap(([, own]) => own.map(presentationKey)))
    // What each card about a thing is known by: a card's key comes from its words alone.
    const cardsAbout = (target: string) => new Set(findings.filter((finding) => finding.targetId === target).map((finding) => presentationKey(mergeFindings([finding])[0]!)))

    pressBadge({ node: 'svc1' })
    const block = useUi.getState()
    expect([block.panelOpen, block.tab, block.selected]).toEqual([true, 'review', { nodes: ['svc1'], edges: [] }])
    expect(new Set(block.reviewFocus?.keys)).toEqual(cardsAbout('svc1'))
    expect([...block.reviewOpen]).toEqual(block.reviewFocus?.keys)

    pressBadge({ edge: 'svc2->db1' }, true)
    const link = useUi.getState()
    expect([link.tab, link.selected]).toEqual(['review', { nodes: [], edges: ['svc2->db1'] }])
    expect(new Set(link.reviewFocus?.keys)).toEqual(cardsAbout('svc2->db1'))
    expect(link.reviewFocus?.byKeys).toBe(true)

    // Something is asked of each, and every card is one the review draws.
    expect(cardsAbout('svc1').size).toBeGreaterThan(0)
    expect(cardsAbout('svc2->db1').size).toBeGreaterThan(0)
    expect([...(link.reviewFocus?.keys ?? [])].every((key) => drawn.has(key))).toBe(true)
  })

  describe('to the list beside it', () => {
    const anchor = { isConnected: true } as Element
    /** A window `width` pixels wide, for the layout's own width queries. */
    const windowOf = (width: number) =>
      vi.stubGlobal('window', { matchMedia: (query: string) => ({ matches: width <= Number(/max-width: (\d+)px/.exec(query)?.[1]) }) })

    beforeEach(async () => {
      await drawn()
      useUi.setState({ questionTip: { target: 'cache', anchor } })
    })
    afterEach(() => vi.unstubAllGlobals())

    // A tap focuses the badge before it presses it, so the list is up when the review opens over the canvas.
    it.each([390, 899])('puts it away in a window %i wide, where the review opens over the canvas', (width) => {
      windowOf(width)
      pressBadge({ node: 'cache' })
      expect(useUi.getState().tab).toBe('review')
      expect(useUi.getState().questionTip).toBeNull()

      useUi.setState({ questionTip: { target: 'api->raw', anchor } })
      pressBadge({ edge: 'api->raw' }, true)
      expect(useUi.getState().questionTip).toBeNull()
    })

    it('keeps it in a wider window, where the review stands beside the canvas', () => {
      windowOf(1280)
      pressBadge({ node: 'cache' })
      expect(useUi.getState().questionTip).toEqual({ target: 'cache', anchor })
    })
  })
})
