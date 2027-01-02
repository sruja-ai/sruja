import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Notice } from '../io/linkNotices.ts'
import { useNotices } from '../state/notices.ts'
import { useUi } from '../state/ui.ts'
import { panelReactHooks, panelTest } from '../testing/panelTest.ts'

vi.mock('react/jsx-dev-runtime', { spy: true })
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))
vi.mock('react', async (original) => ({ ...(await original<typeof import('react')>()), ...panelReactHooks(() => panel.slots()) }))

import { WaitingDiscussions } from './WaitingDiscussions.tsx'

const NOW = Date.parse('2026-12-20T10:05:00.000Z')
const words = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')
const panel = panelTest(() => renderToStaticMarkup(<WaitingDiscussions />), { nameOf: (props) => words(renderToStaticMarkup(<>{props.children}</>)).trim() })
const notice = (more: Partial<Notice>): Notice => ({ link: 'abcdefghijklmnop', title: 'Shop', thread: 't1', kind: 'reply', words: 'Orders database', by: 'ana@acme.example', at: '2026-12-20T10:00:00.000Z', messages: 2, ...more })

beforeEach(() => {
  vi.spyOn(Date, 'now').mockImplementation(() => NOW)
})

afterEach(() => {
  useNotices.getState().clear()
  useUi.setState({ library: false, discussion: false, discussionThread: null })
  vi.restoreAllMocks()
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

it('previews the message that triggered it, falling back to the place it was asked about', () => {
  panel.reset()
  useNotices.getState().show([
    notice({ thread: 't1', kind: 'question', preview: 'Does the retry double charge?' }),
    notice({ thread: 't2', kind: 'question', title: 'Payments', preview: undefined }),
  ])
  const drawn = words(panel.draw())
  expect(drawn).toContain('asked a question: Does the retry double charge?')
  expect(drawn).toContain('asked a question about Orders database')
  expect(drawn).not.toContain('about: ')
})

it('shows two questions asked about the same block as two rows, each with its own preview', () => {
  panel.reset()
  useNotices.getState().show([
    notice({ thread: 't1', kind: 'question', words: 'Ledger', preview: 'Who owns it?' }),
    notice({ thread: 't2', kind: 'question', words: 'Ledger', preview: 'Who is on call?' }),
  ])
  const drawn = panel.draw()
  expect(words(drawn)).toContain('Who owns it?')
  expect(words(drawn)).toContain('Who is on call?')
  expect((drawn.match(/waiting-discussions__row/g) ?? []).length).toBe(2)
})

it('replaces a stale preview when a reply changes the message that triggered it', () => {
  panel.reset()
  useNotices.getState().show([notice({ thread: 't1', preview: 'First words' })])
  panel.draw()
  useNotices.getState().show([notice({ thread: 't1', preview: 'Second words', kind: 'reply' })])
  const drawn = words(panel.draw())
  expect(drawn).toContain('Second words')
  expect(drawn).not.toContain('First words')
})

it('shows the preview as plain text, never as markup', () => {
  panel.reset()
  useNotices.getState().show([notice({ thread: 't1', preview: '<img src=x onerror=alert(1)>' })])
  const html = panel.draw()
  expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;')
  expect(html).not.toMatch(/<img|<b>|<i>/)
})

it('clamps a long preview to a few lines', () => {
  panel.reset()
  useNotices.getState().show([notice({ thread: 't1', preview: 'word '.repeat(80) })])
  expect(panel.draw()).toContain('waiting-discussions__preview')
})

it('says how long ago, with the exact stamp as its accessible name', () => {
  panel.reset()
  useNotices.getState().show([notice({ thread: 't1' })])
  const html = panel.draw()
  const exact = new Date('2026-12-20T10:00:00.000Z').toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
  expect(words(html)).toContain('5m ago')
  expect(html).toContain(`aria-label="${exact}"`)
})

it('leaves what it shows unread', () => {
  panel.reset()
  useNotices.getState().show([notice({ thread: 't1' })])
  panel.draw()
  expect(useNotices.getState().read.size).toBe(0)
})
