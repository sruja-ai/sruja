import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { EdgeProps } from '@xyflow/react'
import { useUi } from '../../state/ui.ts'
import { createInitialState, useDiagram } from '../../state/store.ts'
import { edge, model, node } from '../../testing/fixtures.ts'
import type { Route } from '../routing.ts'
import type { LinkFlowEdge } from '../toFlow.ts'

// Only what the edge asks of React Flow: the line itself, and how far out the view is, for the line that takes the pointer.
vi.mock('@xyflow/react', () => ({
  BaseEdge: ({ id, path, className }: { id: string; path: string; className?: string }) => <path id={id} d={path} className={className} />,
  EdgeLabelRenderer: ({ children }: { children: unknown }) => <>{children}</>,
  useReactFlow: () => ({ screenToFlowPosition: (point: { x: number; y: number }) => point }),
  useViewportStore: (selector: (state: { transform: [number, number, number] }) => unknown) => selector({ transform: [0, 0, 1] }),
}))

// The edge is drawn once, the way a server draws a page, so each store is read as it is now and not as it was made (testing/drawnOnce.ts).
vi.mock('zustand', async (original) => (await import('../../testing/drawnOnce.ts')).drawnOnce(original))
vi.mock('../../panels/lazyPart.ts', async () => {
  const { EdgeControls } = await import('./EdgeControls.tsx')
  const { EdgeLabelEditor } = await import('./EdgeLabelEditor.tsx')
  return {
    lazyPart: (load: () => Promise<{ default: unknown }>) => {
      const text = load.toString()
      return text.includes('EdgeLabelEditor') ? EdgeLabelEditor : EdgeControls
    },
  }
})

import { createElement } from 'react'
import { DecisionMarkerButton } from './DecisionMarkerButton.tsx'
import { decisionMarkerPoint, pairedMarkerHitRadius } from '../decisionMarkerSpot.ts'
import { FlowEdge } from './FlowEdge.tsx'

/** A connection between two blocks with 80 between them, drawn with the lines its words were set on, and with the questions asked about it. */
const drawn = (lines: string[], whole: boolean, questions: NonNullable<LinkFlowEdge['data']>['questions'] = null) => {
  const route: Route = { d: 'M200 32L280 32', points: [{ x: 200, y: 32 }, { x: 280, y: 32 }], label: { x: 204, y: 32 - (9 * lines.length), w: 72, h: 18 * lines.length }, lines, whole, badge: questions ? { x: 250, y: 50, w: 22, h: 22 } : null }
  const data: LinkFlowEdge['data'] = { call: 'async', line: 'smooth', label: 'WebSocket · streams', derived: true, route, questions }
  return renderToStaticMarkup(<FlowEdge {...({ id: 'ab', data, selected: false } as unknown as EdgeProps<LinkFlowEdge>)} />)
}

describe('the words on a connection, as the canvas draws them', () => {
  it('are one text where they are set on one line, with nothing said for a hover', () => {
    const html = drawn(['sends'], true)

    expect(html).toMatch(/<text text-anchor="middle" dominant-baseline="central">sends<\/text>/)
    expect(html).not.toContain('<title>')
  })

  it('are set one under the other where there are more lines, a line apart, the first lifted by half of what the others add', () => {
    expect(drawn(['WebSocket', 'streams'], true)).toMatch(/<text text-anchor="middle" dominant-baseline="central"><tspan x="0" dy="-9">WebSocket<\/tspan><tspan x="0" dy="18">streams<\/tspan><\/text>/)
    // Three lines: the first two lines' worth up, so that the middle of the three is on the line.
    const three = drawn(['SQL', 'reads and', 'writes'], true).match(/<tspan x="0" dy="(-?\d+)">/g)

    expect(three).toEqual(['<tspan x="0" dy="-18">', '<tspan x="0" dy="18">', '<tspan x="0" dy="18">'])
  })

  it('say the whole of them for a hover where the lines do not, and nothing where they do', () => {
    expect(drawn(['Web…', 'strea…'], false)).toContain('<title>WebSocket · streams</title>')
    expect(drawn(['WebSocket', 'streams'], true)).not.toContain('<title>')
  })

  // The box the words take up is what the pointer lands on, so the hover text is the whole group’s, or it is not shown. The
  // renderer that draws a page once lifts a title with changing words out of the picture, so where it stands is read from
  // the source, as the canvas’s other chrome is. In a browser it is inside the group.
  it('give the hover text to the group the pointer lands on', () => {
    const [edge] = Object.values(import.meta.glob<string>('./FlowEdge.tsx', { eager: true, query: '?raw', import: 'default' }))

    expect(edge).toMatch(/\{!whole && <title>\{data\.label\}<\/title>\}\s*(?:\{\/\*[\s\S]*?\*\/\s*\}\s*)?<rect className="link__words"/)
  })
})

describe('the light on a connection just made', () => {
  it('carries is-flash while it is the one just made, and not while another is', () => {
    useUi.setState({ flashEdge: 'ab' })
    expect(drawn(['sends'], true)).toMatch(/<path id="ab"[^>]*class="[^"]*is-flash/)
    useUi.setState({ flashEdge: 'zz' })
    expect(drawn(['sends'], true)).not.toContain('is-flash')
  })
})

describe('the count of questions on a connection', () => {
  const badge = { isConnected: true } as Element
  /** A connection carrying one open question, drawn while the list of a badge's questions is beside the badge named, or beside none. */
  const asked = (listedBeside: string | null) => {
    useUi.setState({ questionTip: listedBeside ? { target: listedBeside, anchor: badge } : null })
    return drawn(['sends'], true, { count: 1, severity: 'warn' })
  }

  it('is a button the keys can reach, named for what it counts and for what a press does, and said once', () => {
    expect(asked(null)).toMatch(/<g class="link__badge is-warn" role="button" tabindex="0" aria-label="1 open question\. Show it in the review\."/)
    // By its name, and not again in the browser's own way: the list beside it says more.
    expect(asked(null)).not.toContain('<title>')
  })

  it('reserves the blocking class on edge badges for invariant questions while keeping the severity class', () => {
    const advisory = drawn(['sends'], true, { count: 1, severity: 'high' })
    expect(advisory).toContain('class="link__badge is-high"')
    expect(advisory).not.toContain('is-blocking')
    const blocker = drawn(['sends'], true, { count: 1, severity: 'high', blocking: true })
    expect(blocker).toContain('class="link__badge is-high is-blocking"')
  })

  it('points, for someone who cannot see it, to the list beside it, and only while that list is its own', () => {
    expect(asked('ab')).toContain('aria-describedby="question-tip"')
    expect(asked('other')).not.toContain('aria-describedby')
  })

  // A press and the keys are dealt with in a page, which a server that draws a page once has none of. So they are read from the
  // source, as the canvas's other chrome is. A group that stands for a button is not pressed by Enter on its own, as a button
  // is: the keys are read here, and they press it.
  it('keeps a press to itself and takes it to the review; Enter and Space press it and go no further; its questions are listed while it is rested on or held', () => {
    const [edge] = Object.values(import.meta.glob<string>('./FlowEdge.tsx', { eager: true, query: '?raw', import: 'default' }))

    expect(edge).toMatch(/onClick=\{\(event\) => \{[\s\S]*?event\.stopPropagation\(\)[\s\S]*?pressBadge\(\{ edge: id \}, event\.detail === 0\)/)
    expect(edge).toMatch(/onKeyDown=\{\(event\) => \{[\s\S]*?event\.stopPropagation\(\)[\s\S]*?pressBadge\(\{ edge: id \}, true\)/)
    // Escape puts the list away, and goes on to do what Escape does elsewhere.
    expect(edge).toMatch(/if \(event\.key === 'Escape'\) useUi\.getState\(\)\.leaveBadge\(id\)/)
    expect(edge).toContain('restOnBadge(id, event.currentTarget)')
    expect(edge).toContain('leaveBadge(id)')
  })
})

describe('the mark of comments on a connection', () => {
  it('marks a connection that comments were left beside, and not one without', () => {
    useDiagram.setState(createInitialState(), true)
    useDiagram.getState().open(model([node('a', 'service'), node('b', 'database')], [edge('a', 'b', {}, 'ab')]))

    expect(drawn(['sends'], true)).not.toContain('link__comments')

    useDiagram.getState().addComment('ab', 'Asha', 'Do we need a read replica before launch?')

    const said = drawn(['sends'], true)
    expect(said).toContain('link__comments')
    expect(said).toContain('1 comment. Open its properties to read them.')
  })
})

describe('fact states on a connection (#938)', () => {
  it('shows no mark for confirmed or plain connections, marks assumed and unknown, and hides marks while presenting', async () => {
    useUi.setState({ presenting: null, reviewMarks: true })
    useDiagram.setState(createInitialState(), true)
    await useDiagram.getState().open(
      model(
        [node('a', 'service'), node('b', 'database')],
        [{ ...edge('a', 'b', { timeoutMs: 2000 }, 'ab'), evidence: { timeoutMs: { origin: 'inferred', confirmedBy: 'Ada' } } }],
      ),
    )
    const confirmed = drawn(['sends'], true)
    expect(confirmed).not.toContain('link__fact-assumed')
    expect(confirmed).not.toContain('link__fact-unknown')
    expect(confirmed).toContain('data-fact-state="confirmed"')

    await useDiagram.getState().open(
      model(
        [node('a', 'service'), node('b', 'database')],
        [{ ...edge('a', 'b', { timeoutMs: 2000 }, 'ab'), evidence: { timeoutMs: { origin: 'generated', confidence: 0.4 } } }],
      ),
    )
    const assumed = drawn(['sends'], true)
    expect(assumed).toContain('is-assumed')
    expect(assumed).toContain('link__fact-underline')
    expect(assumed).toContain('>assumed</text>')
    expect(assumed).not.toContain('confidence 0.4')

    useUi.setState({ presenting: { flowId: 'f1', index: 0, away: null } })
    expect(drawn(['sends'], true)).not.toContain('link__fact-assumed')

    useUi.setState({ presenting: null, reviewMarks: true })
    await useDiagram.getState().open(
      model(
        [node('a', 'service'), node('b', 'database')],
        [{ ...edge('a', 'b', {}, 'ab'), evidence: { '': { origin: 'imported', tool: 'deployed file' } } }],
      ),
    )
    const unknown = drawn(['sends'], true)
    expect(unknown).toContain('link__fact-unknown')
    expect(unknown).toContain('>?</text>')
    expect(unknown).toContain('Unknown evidence. Open properties to add or confirm evidence.')
  })
})

describe('interactive edge controls', () => {
  it('renders draggable segment and endpoint grips only when selected and editable', () => {
    const route: Route = {
      d: 'M200 32L320 32',
      points: [
        { x: 200, y: 32 },
        { x: 320, y: 32 },
      ],
      label: null,
      lines: [],
      whole: true,
      badge: null,
    }
    const data: LinkFlowEdge['data'] = { call: 'sync', line: 'smooth', label: '', derived: true, route, questions: null }
    useUi.setState({ presenting: null, recording: false, viewOnly: false, renamingEdge: null })

    const selectedHtml = renderToStaticMarkup(<FlowEdge {...({ id: 'ab', data, selected: true } as unknown as EdgeProps<LinkFlowEdge>)} />)
    expect(selectedHtml).toContain('link__controls')
    expect(selectedHtml).toContain('link__segment-grip')
    expect(selectedHtml).toContain('link__end-grip')

    const unselectedHtml = renderToStaticMarkup(<FlowEdge {...({ id: 'ab', data, selected: false } as unknown as EdgeProps<LinkFlowEdge>)} />)
    expect(unselectedHtml).not.toContain('link__controls')

    useUi.setState({ viewOnly: true })
    const viewOnlyHtml = renderToStaticMarkup(<FlowEdge {...({ id: 'ab', data, selected: true } as unknown as EdgeProps<LinkFlowEdge>)} />)
    expect(viewOnlyHtml).not.toContain('link__controls')
    useUi.setState({ viewOnly: false })
  })
})

describe('quiet decision markers on a connection (#1125)', () => {
  const withMarker = (decisionMarker: NonNullable<LinkFlowEdge['data']>['decisionMarker']) => {
    const route: Route = {
      d: 'M200 32L320 32',
      points: [{ x: 200, y: 32 }, { x: 320, y: 32 }],
      label: { x: 230, y: 22, w: 60, h: 20 },
      lines: ['reads'],
      whole: true,
      badge: { x: 270, y: 48, w: 22, h: 22 },
    }
    const data: LinkFlowEdge['data'] = { call: 'sync', line: 'smooth', label: 'reads', derived: true, route, questions: null, decisionMarker }
    return renderToStaticMarkup(<FlowEdge {...({ id: 'ab', data, selected: false } as unknown as EdgeProps<LinkFlowEdge>)} />)
  }

  it('renders distinct icon shapes, text symbols, and accessible labels for violated, unknown, and allowed markers', () => {
    const violated = withMarker({ kind: 'violated', count: 1, place: decisionMarkerPoint, hitRadius: pairedMarkerHitRadius, render: (id, route, hasPairedBadge, badgeReach) => createElement(DecisionMarkerButton, { id, kind: 'violated', label: 'Violates a decision. Explain decision conflict.', route, hasPairedBadge, badgeReach }), label: 'Violates a decision. Explain decision conflict.' })
    expect(violated).toContain('link__decision-marker is-violated')
    expect(violated).toContain('role="button"')
    expect(violated).toContain('tabindex="0"')
    expect(violated).toContain('aria-label="Violates a decision. Explain decision conflict."')
    expect(violated).toContain('>!</text>')

    const unknown = withMarker({ kind: 'unknown', count: 1, place: decisionMarkerPoint, hitRadius: pairedMarkerHitRadius, render: (id, route, hasPairedBadge, badgeReach) => createElement(DecisionMarkerButton, { id, kind: 'unknown', label: 'Unknown · connection type not set. Explain decision check.', route, hasPairedBadge, badgeReach }), label: 'Unknown · connection type not set. Explain decision check.' })
    expect(unknown).toContain('link__decision-marker is-unknown')
    expect(unknown).toContain('>?</text>')

    const allowed = withMarker({ kind: 'allowed', count: 1, place: decisionMarkerPoint, hitRadius: pairedMarkerHitRadius, render: (id, route, hasPairedBadge, badgeReach) => createElement(DecisionMarkerButton, { id, kind: 'allowed', label: 'No conflict in this drawing · 1 decision checked · code unverified. Inspect decision check.', route, hasPairedBadge, badgeReach }), label: 'No conflict in this drawing · 1 decision checked · code unverified. Inspect decision check.' })
    expect(allowed).toContain('link__decision-marker is-allowed')
    expect(allowed).toContain('>✓</text>')
  })
})
