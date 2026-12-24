import { jsxDEV } from 'react/jsx-dev-runtime'
import { renderToStaticMarkup } from 'react-dom/server'
import type { HandleProps, NodeProps } from '@xyflow/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { createInitialState, useDiagram } from '../../state/store.ts'
import { useUi } from '../../state/ui.ts'
import { model, node } from '../../testing/fixtures.ts'
import type { BlockFlowNode } from '../toFlow.ts'
import { BlockNode } from './BlockNode.tsx'

vi.mock('react/jsx-dev-runtime', { spy: true })
vi.mock('zustand', async (original) => (await import('../../testing/drawnOnce.ts')).drawnOnce(original))

type Drag = { inProgress: boolean; fromNode?: { id: string }; toNode?: { id: string } }
let drag: Drag

vi.mock('@xyflow/react', () => ({
  Handle: ({ title, type, className, onClick, onDoubleClick }: HandleProps & React.HTMLAttributes<HTMLButtonElement>) =>
    <button title={title} aria-label={type === 'target' ? 'Connection target' : 'Add a connected block'} className={className} onClick={onClick} onDoubleClick={onDoubleClick} />,
  Position: { Left: 'left', Right: 'right' },
  NodeResizer: () => null,
  useConnection: (select: (connection: Drag) => unknown = (connection) => connection) => select(drag),
}))

beforeEach(async () => {
  drag = { inProgress: false }
  useUi.setState({ questionTip: null, renaming: null, viewOnly: false, linkFrom: null, quickAdd: null, panelOpen: false })
  useDiagram.setState(createInitialState(), true)
  await useDiagram.getState().open(model([node('api', 'service'), node('db', 'database')]))
})

function draw(id = 'api') {
  vi.mocked(jsxDEV).mockClear()
  const props = { id, selected: false, data: { questions: { count: 1, severity: 'warn' } } } as NodeProps<BlockFlowNode>
  return renderToStaticMarkup(<BlockNode {...props} />)
}

type BlockControl = {
  'aria-label'?: string
  onDoubleClick: () => void
  onClick: (event: { stopPropagation: () => void; detail?: number; currentTarget?: { getBoundingClientRect: () => { right: number; top: number } } }) => void
  onPointerEnter: (event: { pointerType: string; currentTarget: Element }) => void
  onFocus: (event: { currentTarget: Element }) => void
  onKeyDown: (event: { key: string; stopPropagation: () => void }) => void
}

function control(match: (tag: unknown, props: Partial<BlockControl>) => boolean): BlockControl {
  const found = vi.mocked(jsxDEV).mock.calls.find(([tag, props]) => match(tag, props as Partial<BlockControl>))
  if (!found) throw new Error('Expected the block control to be rendered')
  return found[1] as BlockControl
}

it('allows renaming on double-click when editing resumes', () => {
  useUi.setState({ viewOnly: true })
  draw()
  control((tag, props) => tag === 'div' && Boolean(props.onDoubleClick)).onDoubleClick()
  expect(useUi.getState().renaming).toBeNull()
  useUi.setState({ viewOnly: false })
  draw()
  control((tag, props) => tag === 'div' && Boolean(props.onDoubleClick)).onDoubleClick()
  expect(draw()).toContain('aria-label="Block name"')
  expect(draw('db')).not.toContain('aria-label="Block name"')
})

it('opens the connected-block picker beside the dot and restores it after a drag ends', () => {
  drag = { inProgress: true, fromNode: { id: 'api' }, toNode: { id: 'db' } }
  expect(draw()).not.toContain('aria-label="Connection target"')
  const receiving = draw('db')
  expect(receiving).toContain('aria-label="Connection target"')
  expect(receiving).not.toContain('aria-label="Add a connected block"')
  drag = { inProgress: false }
  draw()
  const dot = control((tag, props) => tag === 'button' && props['aria-label'] === 'Add a connected block')
  const stopPropagation = vi.fn()
  dot.onClick({ stopPropagation, currentTarget: { getBoundingClientRect: () => ({ right: 150, top: 30 }) } })
  expect(stopPropagation).toHaveBeenCalledOnce()
  expect(useUi.getState().quickAdd).toMatchObject({ x: 150, y: 30, connectFrom: 'api' })
})

it('ignores touch hover, dismisses keyboard previews, and opens Review for the block', () => {
  const anchor = {} as Element
  draw()
  const badge = control((tag, props) => tag === 'button' && String(props['aria-label']).startsWith('1 open question'))
  badge.onPointerEnter({ pointerType: 'touch', currentTarget: anchor })
  expect(useUi.getState().questionTip).toBeNull()
  badge.onFocus({ currentTarget: anchor })
  expect(draw()).toContain('aria-describedby="question-tip"')
  const stopPropagation = vi.fn()
  badge.onKeyDown({ key: 'Escape', stopPropagation })
  expect(draw()).not.toContain('aria-describedby')
  badge.onKeyDown({ key: ' ', stopPropagation })
  badge.onClick({ detail: 0, stopPropagation })
  expect(stopPropagation).toHaveBeenCalledTimes(2)
  expect(useUi.getState()).toMatchObject({
    panelOpen: true, tab: 'review', selected: { nodes: ['api'], edges: [] },
    reviewFocus: { target: 'api', byKeys: true },
  })
})

it('shows ownership, operational links, notes, and comments when a saved block carries them', () => {
  const api = {
    ...node('api', 'service'), locked: true, notes: 'Deploy during the maintenance window',
    about: { owner: 'Payments', docs: 'https://example.com/docs', api: 'https://example.com/api',
      dashboard: 'https://example.com/metrics', runbook: 'https://example.com/runbook', repository: 'https://example.com/repo' },
  }
  useDiagram.setState({ model: {
    ...model([api]), comments: [{ id: 'c1', target: 'api', author: 'Reader', at: '2026-12-20T00:00:00Z', text: 'Check the rollout.' }],
  } })
  const html = draw()
  expect(html).toContain('Locked. It stays put')
  expect(html).toContain(api.notes)
  expect(html).toContain('1 comment. Open its properties')
  expect(html).toContain('Payments')
  for (const href of [api.about.docs, api.about.api, api.about.dashboard, api.about.runbook, api.about.repository]) {
    expect(html).toContain(`href="${href}"`)
  }
  expect(draw('deleted')).toBe('')
})
