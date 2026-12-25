import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, expect, it, vi } from 'vitest'
import type { Notice } from '../io/linkNotices.ts'
import { useNotices } from '../state/notices.ts'
import { useUi } from '../state/ui.ts'
import { panelReactHooks, panelTest } from '../testing/panelTest.ts'

vi.mock('react/jsx-dev-runtime', { spy: true })
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))
vi.mock('react', async (original) => ({ ...(await original<typeof import('react')>()), ...panelReactHooks(() => panel.slots()) }))

import { WaitingDiscussions } from './WaitingDiscussions.tsx'

const words = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')
const panel = panelTest(() => renderToStaticMarkup(<WaitingDiscussions />), { nameOf: (props) => words(renderToStaticMarkup(<>{props.children}</>)).trim() })
const notice = (more: Partial<Notice>): Notice => ({ link: 'abcdefghijklmnop', title: 'Shop', thread: 't1', kind: 'reply', words: 'Orders database', by: 'ana@acme.example', at: '2026-12-20T10:00:00.000Z', messages: 2, ...more })

afterEach(() => {
  useNotices.getState().clear()
  useUi.setState({ library: false, discussion: false, discussionThread: null })
})

it('takes no room when nothing waits', () => {
  panel.reset()
  expect(panel.draw()).toBe('')
})

it('says who wrote, about what and where, and opens that thread', () => {
  panel.reset()
  useNotices.getState().show([notice({}), notice({ thread: 't2', kind: 'question', title: 'Payments' })])
  const drawn = words(panel.draw())
  expect(drawn).toContain('ana@acme.example replied about Orders database Shop ·')
  expect(drawn).toContain('ana@acme.example asked a question about Orders database Payments ·')
  panel.button(/Payments/).onClick()
  expect(useUi.getState()).toMatchObject({ discussion: true, discussionThread: { share: 'abcdefghijklmnop', title: 'Payments', thread: 't2' } })
})
