import { jsxDEV } from 'react/jsx-dev-runtime'
import { renderToStaticMarkup } from 'react-dom/server'
import { Position, type EdgeProps } from '@xyflow/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { createInitialState, useDiagram } from '../../state/store.ts'
import { useUi } from '../../state/ui.ts'
import type { Route } from '../routing.ts'
import type { LinkFlowEdge } from '../toFlow.ts'
import { FlowEdge } from './FlowEdge.tsx'

vi.mock('react/jsx-dev-runtime', { spy: true })
vi.mock('zustand', async (original) => (await import('../../testing/drawnOnce.ts')).drawnOnce(original))
vi.mock('@xyflow/react', async (original) => ({
  ...await original<typeof import('@xyflow/react')>(),
  BaseEdge: ({ path }: { path: string }) => <path d={path} />,
  useReactFlow: () => ({ screenToFlowPosition: (point: { x: number; y: number }) => point }),
  useViewportStore: (selector: (state: { transform: number[] }) => unknown) => selector({ transform: [0, 0, 1] }),
}))

const route: Route = {
  d: 'M0 0L100 0', points: [{ x: 0, y: 0 }, { x: 100, y: 0 }],
  label: { x: 20, y: -10, w: 60, h: 20 }, lines: ['reads'], whole: true,
  badge: { x: 75, y: 10, w: 20, h: 20 },
}

type EdgeData = NonNullable<LinkFlowEdge['data']>
const data: EdgeData = { call: 'sync', line: 'smooth', label: 'reads', derived: false, route, questions: { count: 2, severity: 'warn' } }

beforeEach(() => {
  useDiagram.setState(createInitialState(), true)
  useUi.setState({ panelOpen: false, questionTip: null, reviewFocus: null })
})

function draw(changes: Partial<EdgeData> = {}) {
  vi.mocked(jsxDEV).mockClear()
  const props: EdgeProps<LinkFlowEdge> = {
    id: 'reads', source: 'api', target: 'db', sourceX: 0, sourceY: 0, targetX: 100, targetY: 0,
    sourcePosition: Position.Right, targetPosition: Position.Left, data: { ...data, ...changes },
  }
  return renderToStaticMarkup(<FlowEdge {...props} />)
}

type BadgeControl = {
  role?: string
  onPointerEnter: (event: { pointerType: string; currentTarget: Element }) => void
  onFocus: (event: { currentTarget: Element }) => void
  onBlur: () => void
  onKeyDown: (event: { key: string; preventDefault: () => void; stopPropagation: () => void }) => void
  onClick: (event: { detail: number; stopPropagation: () => void }) => void
}

function badge(): BadgeControl {
  const button = vi.mocked(jsxDEV).mock.calls.find(([tag, props]) => tag === 'g' && (props as Partial<BadgeControl>).role === 'button')
  if (!button) throw new Error('Expected a question badge')
  return button[1] as BadgeControl
}

it('recovers its line when a route becomes available and offers Review once the badge has room', () => {
  expect(draw({ route: null })).toBe('')
  const withoutBadge = draw({ route: { ...route, badge: null } })
  expect(withoutBadge).toContain('reads</text>')
  expect(withoutBadge).not.toContain('role="button"')
  expect(draw()).toContain('2 open questions. Show them in the review.')
})

it.each(['Enter', ' '])('opens Review with %j after an Escape dismissal', (key) => {
  draw()
  const button = badge()
  const anchor = {} as Element
  button.onPointerEnter({ pointerType: 'touch', currentTarget: anchor })
  expect(useUi.getState().questionTip).toBeNull()
  button.onPointerEnter({ pointerType: 'mouse', currentTarget: anchor })
  expect(draw()).toContain('aria-describedby="question-tip"')
  const event = { preventDefault: vi.fn(), stopPropagation: vi.fn() }
  button.onKeyDown({ ...event, key: 'Escape' })
  expect(useUi.getState().questionTip).toBeNull()
  expect(event.preventDefault).not.toHaveBeenCalled()
  expect(useUi.getState().panelOpen).toBe(false)
  button.onKeyDown({ ...event, key })
  expect(event.preventDefault).toHaveBeenCalledOnce()
  expect(event.stopPropagation).toHaveBeenCalledOnce()
  expect(useUi.getState()).toMatchObject({
    panelOpen: true, tab: 'review', selected: { nodes: [], edges: ['reads'] },
    reviewFocus: { target: 'reads', byKeys: true },
  })
})

it.each([{ detail: 1, byKeys: false }, { detail: 0, byKeys: true }])('opens Review on activation with click detail $detail', ({ detail, byKeys }) => {
  draw()
  const button = badge()
  button.onFocus({ currentTarget: {} as Element })
  button.onBlur()
  expect(useUi.getState().questionTip).toBeNull()
  const stopPropagation = vi.fn()
  button.onClick({ detail, stopPropagation })
  expect(stopPropagation).toHaveBeenCalledOnce()
  expect(useUi.getState().reviewFocus).toMatchObject({ target: 'reads', byKeys })
})

it('stops the dot on a timeout and resumes repeating motion on a retry', () => {
  expect(draw({ going: 'timeout' })).toMatch(/<animateMotion[^>]*repeatCount="1"[^>]*fill="freeze"/)
  const retry = draw({ going: 'retry' })
  expect(retry).toMatch(/<animateMotion[^>]*repeatCount="indefinite"/)
  expect(retry).toContain('>again</text>')
  expect(draw()).not.toContain('<animateMotion')
})

it('sends the dot back along the line for a return step', () => {
  expect(draw({ going: 'back' })).toMatch(/<animateMotion[^>]*keyPoints="1;0"/)
})

it('keeps the comment count attached to a routed connection', () => {
  const current = useDiagram.getState().model
  const comment = { id: 'c1', target: 'reads', author: 'Reviewer', at: '2026-12-20T00:00:00Z', text: 'Check read volume.' }
  useDiagram.setState({ model: { ...current, comments: [comment, { ...comment, id: 'c2' }] } })
  expect(draw()).toContain('aria-label="2 comments. Open its properties to read them."')
  useDiagram.setState({ model: { ...current, comments: [{ ...comment, target: 'another-link' }] } })
  expect(draw()).not.toContain('Open its properties to read them.')
})
