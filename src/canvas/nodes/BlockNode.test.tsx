import { renderToStaticMarkup } from 'react-dom/server'
import type { NodeProps } from '@xyflow/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createInitialState, useDiagram } from '../../state/store.ts'
import { useUi } from '../../state/ui.ts'
import { edge, model, node } from '../../testing/fixtures.ts'
import type { BlockFlowNode } from '../toFlow.ts'

const renderedHandles: Array<{ type: string; isConnectable?: boolean }> = []

// Only what a block asks of the canvas library for this: the two dots a link is drawn from and to, which draw nothing here.
vi.mock('@xyflow/react', () => ({
  Handle: (props: { type: string; isConnectable?: boolean }) => {
    renderedHandles.push({ type: props.type, isConnectable: props.isConnectable })
    return null
  },
  NodeResizer: () => null,
  Position: { Left: 'left', Right: 'right', Top: 'top', Bottom: 'bottom' },
  useConnection: () => ({ inProgress: false }),
}))

// The block is drawn once, the way a server draws a page, so each store is read as it is now and not as it was made (testing/drawnOnce.ts).
vi.mock('zustand', async (original) => (await import('../../testing/drawnOnce.ts')).drawnOnce(original))

import { BlockNode } from './BlockNode.tsx'

const badge = { isConnected: true } as Element

/** A block as the canvas draws it, carrying how many open questions there are about it. */
const drawn = (questions: BlockFlowNode['data']['questions'], id = 'db') =>
  renderToStaticMarkup(<BlockNode {...({ id, selected: false, data: { questions } } as unknown as NodeProps<BlockFlowNode>)} />)

describe('the count of questions on a block', () => {
  beforeEach(async () => {
    useDiagram.setState(createInitialState(), true)
    await useDiagram.getState().open(model([node('svc', 'service'), node('db', 'database')], [edge('svc', 'db')]))
    useUi.setState({ questionTip: null })
  })

  it('is a button named for what it counts and for what a press does, and it starts no drag of the block', () => {
    expect(drawn({ count: 2, severity: 'warn' })).toMatch(
      /^<div class="block[\s\S]*<button type="button" class="block__badge nodrag is-warn" aria-label="2 open questions\. Show them in the review\." title="">2<\/button>/,
    )
  })

  it('reserves the blocking class for invariant questions while keeping the severity class', () => {
    expect(drawn({ count: 1, severity: 'high' })).toContain('class="block__badge nodrag is-high"')
    expect(drawn({ count: 1, severity: 'high' })).not.toContain('is-blocking')
    expect(drawn({ count: 2, severity: 'high', blocking: true })).toContain('class="block__badge nodrag is-high is-blocking"')
    expect(drawn({ count: 1, severity: 'warn', blocking: true })).toContain('class="block__badge nodrag is-warn is-blocking"')
  })

  it('is not drawn where there is no question', () => {
    expect(drawn(null)).not.toContain('block__badge')
  })

  it('points, for someone who cannot see it, to the list beside it, and only while that list is its own', () => {
    useUi.setState({ questionTip: { target: 'db', anchor: badge } })
    expect(drawn({ count: 2, severity: 'warn' })).toContain('aria-describedby="question-tip"')

    // The list beside another block's badge is not this block's.
    useUi.setState({ questionTip: { target: 'svc', anchor: badge } })
    expect(drawn({ count: 2, severity: 'warn' })).not.toContain('aria-describedby')
  })

  it('leaves the warning of a type no pack defines as it was: a mark, and not a button', async () => {
    await useDiagram.getState().open(model([node('odd', 'no-such-type')]))

    expect(drawn(null, 'odd')).toMatch(/<span class="block__badge block__badge--unknown" title="[^"]*">/)
  })

  // A press and the keys are dealt with in a page, which a server that draws a page once has none of. So they are read from the
  // source, as the canvas's other chrome is.
  it('keeps a press to itself and takes it to the review, keeps Enter and Space from the block around it, and has its questions listed while it is rested on or held', () => {
    const [block] = Object.values(import.meta.glob<string>('./BlockNode.tsx', { eager: true, query: '?raw', import: 'default' }))
    const comment = /(?:\s*\/\/[^\n]*)*/

    // A click made by the keys has no clicks behind it, and the focus then follows to the first card.
    expect(block).toMatch(new RegExp(`onClick=\\{\\(event\\) => \\{${comment.source}\\s*event\\.stopPropagation\\(\\)${comment.source}\\s*pressBadge\\(\\{ node: id \\}, event\\.detail === 0\\)`))
    expect(block).toMatch(/onKeyDown=\{\(event\) => \{\s*(?:\/\/[^\n]*\n\s*)*if \(event\.key === 'Enter' \|\| event\.key === ' '\) event\.stopPropagation\(\)/)
    // Escape puts the list away, and goes on to do what Escape does elsewhere.
    expect(block).toMatch(/if \(event\.key === 'Escape'\) useUi\.getState\(\)\.leaveBadge\(id\)/)
    expect(block).toContain('restOnBadge(id, event.currentTarget)')
    expect(block).toContain('leaveBadge(id)')
  })
})

describe('the mark of comments on a block', () => {
  beforeEach(async () => {
    useDiagram.setState(createInitialState(), true)
    await useDiagram.getState().open(model([node('svc', 'service'), node('db', 'database')], [edge('svc', 'db')]))
    useUi.setState({ questionTip: null })
  })

  it('marks a block that comments were left beside, and says how many', () => {
    useDiagram.getState().addComment('db', 'Asha', 'Do we need a read replica before launch?')
    useDiagram.getState().addComment('db', 'Dev', 'The vendor guarantees failover, so no.')

    const said = drawn({ count: 0, severity: 'info' }, 'db')

    expect(said).toContain('block__comments')
    expect(said).toContain('2 comments. Open its properties to read them.')
    // The block beside it, with none, carries no mark.
    expect(drawn({ count: 0, severity: 'info' }, 'svc')).not.toContain('block__comments')
  })
})

describe('the about card on a block', () => {
  beforeEach(async () => {
    useDiagram.setState(createInitialState(), true)
    await useDiagram.getState().open(model([node('svc', 'service')]))
    useUi.setState({ questionTip: null })
  })

  it('shows the owner and links the block names (spec 19, N.5)', async () => {
    await useDiagram.getState().open(model([{ ...node('svc', 'service'), about: { owner: 'Payments team', runbook: 'https://wiki.example.com/pay' } }]))

    const said = drawn(null, 'svc')

    expect(said).toContain('block__about-owner')
    expect(said).toContain('Payments team')
    expect(said).toContain('block__about-link')
  })

  it('shows what the block inherits from its group and the diagram, not only its own words (roadmap #166)', async () => {
    await useDiagram.getState().open({
      ...model([
        { ...node('zone1', 'group'), name: 'Raw zone', props: { kind: 'zone' }, about: { owner: 'Data team' } },
        { ...node('svc', 'service'), parent: 'zone1' },
      ]),
      about: { runbook: 'https://wiki.example.com/system' },
    })

    const said = drawn(null, 'svc')

    expect(said).toContain('Data team')
    expect(said).toContain('wiki.example.com/system')
  })
})

// The whole-branch review found the canvas crashing on a selector that computed a fresh object on
// every read: React requires the value a store hands out to be the same object until the state moves.
describe('the store reads of a block on the canvas', () => {
  it('selects only what the state holds, and works the About card out beside the render', () => {
    const [source] = Object.values(import.meta.glob<string>('./BlockNode.tsx', { eager: true, query: '?raw', import: 'default' }))

    // No selector may compute: what is selected is a piece of the state, nothing else.
    expect(source).not.toMatch(/useDiagram\(\(state\) =>[^)]*resolveAbout/)
    expect(source).not.toMatch(/useDiagram\(\(state\) =>[^)]*plainAboutOf/)
    // The card is worked out in the render, from the pieces, and only when they move.
    expect(source).toMatch(/useMemo\(\(\) => plainAboutOf\(resolveAbout\(/)
  })
})

describe('the words beside a presented step (whole-PR review)', () => {
  it('carry their own stylesheet, wherever the bar is drawn from', () => {
    const [source] = Object.values(import.meta.glob<string>('./../../panels/PresentBar.tsx', { eager: true, query: '?raw', import: 'default' }))
    expect(source).toMatch(/import '\.\/present\.css'/)
  })
})

describe('fact states on a block (#938)', () => {
  beforeEach(async () => {
    useDiagram.setState(createInitialState(), true)
    useUi.setState({ questionTip: null, presenting: null, reviewMarks: true, showAssumptions: false })
  })

  it('shows no mark for confirmed facts or plain values without evidence', async () => {
    await useDiagram.getState().open(
      model([
        {
          ...node('confirmedSvc', 'service', { instances: 2, stateless: true }),
          evidence: {
            instances: { origin: 'inferred', confirmedBy: 'Ada' },
            stateless: { origin: 'human', confirmed: true },
          },
        },
        node('plainSvc', 'service', { instances: 2 }),
      ]),
    )
    const confirmed = drawn(null, 'confirmedSvc')
    expect(confirmed).not.toContain('block__fact-assumed')
    expect(confirmed).not.toContain('block__fact-unknown')
    expect(confirmed).not.toContain('block--assumed')
    expect(confirmed).toContain('data-fact-state="confirmed"')

    const plain = drawn(null, 'plainSvc')
    expect(plain).not.toContain('block__fact-assumed')
    expect(plain).not.toContain('block__fact-unknown')
    expect(plain).not.toContain('data-fact-state="confirmed"')
  })

  it('shows dotted underline plus assumed word for unconfirmed inferred or generated evidence', async () => {
    await useDiagram.getState().open(
      model([
        {
          ...node('svc', 'service', { instances: 2 }),
          evidence: { '': { origin: 'imported', tool: 'outline import' }, instances: { origin: 'inferred', confidence: 0.6 } },
        },
      ]),
    )
    const compact = drawn(null, 'svc')
    expect(compact).not.toContain('block__fact-assumed')
    expect(compact).toContain('block__fact-unknown')
    useUi.setState({ showAssumptions: true })
    const html = drawn(null, 'svc')
    expect(html).toContain('block--assumed')
    expect(html).toContain('block__fact-assumed')
    expect(html).toContain('>assumed<')
    // Details stay tucked in the inspector, not on the canvas.
    expect(html).not.toContain('confidence 0.6')
  })

  it('shows a question mark prompt button for unknown evidence from partial sources', async () => {
    await useDiagram.getState().open(
      model([
        {
          ...node('svc', 'service', {}),
          evidence: { '': { origin: 'human', tool: 'outline import' } },
        },
      ]),
    )
    const html = drawn(null, 'svc')
    expect(html).toContain('block__fact-unknown')
    expect(html).toContain('>?<')
    expect(html).toContain('Unknown evidence. Open properties to add or confirm evidence.')
  })

  it('hides fact-state marks while presenting', async () => {
    await useDiagram.getState().open(
      model([
        {
          ...node('svc', 'service', {}),
          evidence: { '': { origin: 'inferred', tool: 'outline import' } },
        },
      ]),
    )
    useUi.setState({ presenting: { flowId: 'f1', index: 0, away: null } })
    const html = drawn(null, 'svc')
    // The audience reads what the block is, as in the clean view, even when the review is on.
    expect(html).toContain('<span class="block__line">Service</span>')
    expect(html).not.toContain('block--assumed')
    expect(html).not.toContain('block__fact-assumed')
    expect(html).not.toContain('block__fact-unknown')
  })
})

describe('a ghost block not yet in the store', () => {
  beforeEach(async () => {
    renderedHandles.length = 0
    useDiagram.setState(createInitialState(), true)
    await useDiagram.getState().open(model([node('svc', 'service')], []))
    useUi.setState({ questionTip: null, presenting: null, reviewMarks: true })
  })

  it('renders from data.ghost with inert handles and no interactive children', () => {
    const ghostNode = {
      ...node('q-payments', 'queue'),
      name: 'Payment events',
      about: { owner: 'Payments team', runbook: 'https://wiki.example.com/pay' },
      opens: 'other-diagram',
      evidence: { '': { origin: 'inferred' as const, tool: 'proposal' } },
    }
    const html = renderToStaticMarkup(
      <BlockNode
        {...({
          id: 'q-payments',
          selected: true,
          data: {
            questions: { count: 2, severity: 'warn' },
            preview: 'added',
            ghost: { node: ghostNode, layout: { x: 340, y: 180, w: 200, h: 64 } },
          },
        } as unknown as NodeProps<BlockFlowNode>)}
      />,
    )
    expect(html).toContain('block--preview-added')
    expect(html).toContain('Payment events')
    expect(html).not.toContain('opens-marker')
    expect(html).not.toContain('block__about')
    expect(html).not.toContain('block__badge')
    expect(html).not.toContain('block__fact-unknown')
    expect(renderedHandles).toEqual([
      { type: 'target', isConnectable: false },
      { type: 'source', isConnectable: false },
    ])
  })
})
