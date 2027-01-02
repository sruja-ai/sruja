import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { WaitingReview } from '../io/linkReview.ts'
import type { Notice } from '../io/linkNotices.ts'
import { useNotices } from '../state/notices.ts'
import { useUi } from '../state/ui.ts'
import { panelReactHooks, panelTest } from '../testing/panelTest.ts'

const refresh = vi.hoisted(() => vi.fn())
const reviews = vi.hoisted(() => ({ state: null as unknown }))
const openInboxReview = vi.hoisted(() => vi.fn(async () => {}))
const refreshNotices = vi.hoisted(() => vi.fn())
vi.mock('react/jsx-dev-runtime', { spy: true })
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))
vi.mock('react', async (original) => ({ ...(await original<typeof import('react')>()), ...panelReactHooks(() => panel.slots()) }))
vi.mock('./Dialog.tsx', () => ({ Dialog: ({ title, children }: { title: string; children: ReactNode }) => <div role="dialog" aria-label={title}>{children}</div> }))
vi.mock('./useLinkReview.ts', () => {
  const inbox = () => ({ ...(reviews.state as Record<string, unknown>), refresh })
  return { useWaitingReviews: inbox, useInboxReviews: inbox }
})
vi.mock('./versionReviewOpen.ts', () => ({ openInboxReview }))
vi.mock('./followNotices.ts', () => ({ refreshNotices }))

import { InboxSheet } from './InboxSheet.tsx'

const AT = (day: number, hour: number) => `2026-12-${String(day).padStart(2, '0')}T${String(hour).padStart(2, '0')}:00:00.000Z`
const NEWEST = AT(21, 8)
const LATE = AT(20, 15)
const OLD = AT(19, 9)
const LINK = 'abcdefghijklmnop'

const panel = panelTest(() => renderToStaticMarkup(<InboxSheet />))
const words = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')

const reviewRow = (id: string, version: number, askedAt: string, more: Partial<WaitingReview> = {}): WaitingReview => ({
  id, title: 'Orders', version, latestVersion: version, askedBy: 'ana@acme.example', askedAt, note: '', ...more,
})
const noticeRow = (thread: string, at: string, more: Partial<Notice> = {}): Notice => ({
  link: LINK, title: 'Orders', thread, kind: 'question', words: 'Checkout', by: 'ben@acme.example', at, messages: 1, ...more,
})
const hear = (status: string, waiting: WaitingReview[] | null, refusal: string | null = null) => {
  reviews.state = { status, heard: waiting && { waiting, more: false }, refusal }
}

beforeEach(() => {
  panel.reset()
  refresh.mockReset()
  openInboxReview.mockReset()
  refreshNotices.mockReset()
  useNotices.getState().clear()
  useUi.setState({ inbox: true, discussion: false, discussionThread: null })
})

afterEach(() => {
  panel.dispose()
  useNotices.getState().clear()
  useUi.setState({ inbox: false, discussion: false, discussionThread: null })
})

it('merges both queues newest first, marking unread news apart from questions still owed an answer', () => {
  hear('ready', [reviewRow(LINK, 2, NEWEST)])
  useNotices.getState().show([
    noticeRow('t2', OLD, { title: 'Payments' }),
    noticeRow('t1', LATE, { kind: 'reply', messages: 3 }),
  ])
  useNotices.setState({ read: new Map([['t2', 1]]) })
  const drawn = panel.draw()
  const at = (said: string) => words(drawn).indexOf(said)
  expect(at('version 2')).toBeGreaterThan(-1)
  expect(at('replied')).toBeGreaterThan(at('version 2'))
  expect(at('asked a question')).toBeGreaterThan(at('replied'))
  expect((drawn.match(/aria-label="Unread"/g) ?? []).length).toBe(1)
  expect(words(drawn)).toContain('Waiting for your answer')
  expect(words(drawn)).toContain('Review')
})

it('keeps one row per thread when the same thread arrives twice', () => {
  useNotices.getState().show([noticeRow('t1', OLD), noticeRow('t1', LATE, { messages: 2, kind: 'reply' })])
  hear('ready', [])
  expect((panel.draw().match(/inbox__row/g) ?? []).length).toBe(1)
})

it('opens the thread of a notice and closes the inbox', () => {
  useNotices.getState().show([noticeRow('t1', LATE, { title: 'Payments' })])
  hear('ready', [])
  panel.draw()
  panel.button(/Payments/).onClick()
  expect(useUi.getState()).toMatchObject({ inbox: false, discussion: true, discussionThread: { share: LINK, title: 'Payments', thread: 't1' } })
})

it('hands the review record to its opener once, which closes the inbox itself', () => {
  const one = reviewRow(LINK, 2, NEWEST)
  hear('ready', [one])
  panel.draw()
  panel.button(/version 2/).onClick()
  expect(openInboxReview).toHaveBeenCalledExactlyOnceWith(one)
  expect(useUi.getState().inbox).toBe(true)
})

it('says what could not be read, with a try for each queue', () => {
  hear('refused', null, 'often')
  useNotices.setState({ refusal: 'often' })
  const drawn = panel.draw()
  expect(drawn).toContain('What waits for your review could not be read just now.')
  expect(drawn).toContain('The discussions could not be read just now.')
  expect(drawn).not.toContain('Nothing waits')
  panel.button('Try reviews again').onClick()
  expect(refresh).toHaveBeenCalledOnce()
  panel.button('Try discussions again').onClick()
  expect(refreshNotices).toHaveBeenCalledOnce()
})

it('says there is nothing only after both queues answered', () => {
  hear('ready', [])
  expect(panel.draw()).toContain('Nothing waits for you.')
  hear('loading', null)
  expect(panel.draw()).toContain('Looking')
  expect(panel.draw()).not.toContain('Nothing waits for you.')
})

it('draws an account that was switched out as empty', () => {
  useNotices.getState().show([noticeRow('t1', LATE)])
  hear('ready', [])
  panel.draw()
  useNotices.getState().clear()
  expect(panel.draw()).toContain('Nothing waits for you.')
})