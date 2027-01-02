import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, expect, it, vi } from 'vitest'
import { panelReactHooks, panelTest } from '../testing/panelTest.ts'
import type { ReviewQueue, WaitingReview } from '../io/linkReview.ts'
import type { Followed } from './followForAccount.ts'

const refresh = vi.hoisted(() => vi.fn())
const told = vi.hoisted((): { state: unknown } => ({ state: null }))
vi.mock('react/jsx-dev-runtime', { spy: true })
vi.mock('react', async (original) => ({ ...(await original<typeof import('react')>()), ...panelReactHooks(() => panel.slots()) }))
vi.mock('./useLinkReview.ts', () => ({ useWaitingReviews: () => ({ ...(told.state as Followed<ReviewQueue>), refresh }) }))
const openWaitingReview = vi.hoisted(() => vi.fn(async () => {}))
vi.mock('./versionReviewOpen.ts', () => ({ openWaitingReview }))

import { WaitingReviews } from './WaitingReviews.tsx'

const panel = panelTest(() => renderToStaticMarkup(<WaitingReviews />), { nameOf: (props) => renderToStaticMarkup(<>{props.children}</>).split(/<[^>]+>/).join('').trim() })
const words = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')
const waiting = (version: number, more: Partial<WaitingReview> = {}): WaitingReview => ({
  id: 'abcdefghijklmnop', title: 'Orders', version, latestVersion: version, askedBy: 'ana@acme.example', askedAt: '2026-12-20T10:00:00.000Z', note: '', ...more,
})
const show = (state: Followed<ReviewQueue>) => {
  told.state = state
  return panel.draw().replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')
}

beforeEach(() => {
  panel.reset()
  refresh.mockClear()
  openWaitingReview.mockClear()
})

it('lists what waits, says when a newer version is out, and opens one at a time', () => {
  const html = show({ status: 'ready', refusal: null, at: Date.parse('2026-12-20T10:05:00.000Z'), heard: { waiting: [waiting(1, { latestVersion: 3, note: 'Before Friday' }), waiting(2)], more: false } })
  expect(html).toContain('Version 3 is newer')
  expect(html).toContain('Before Friday')
  expect(words(html)).toContain('5m ago')
  const raw = panel.draw()
  const exact = new Date('2026-12-20T10:00:00.000Z').toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
  expect(raw).toContain(`aria-label="${exact}"`)
  expect(panel.click('Review version 1 of Orders')).toContain('Opening version 1…')
  panel.click('Review version 2 of Orders')
  expect(openWaitingReview).toHaveBeenCalledOnce()
})

it('never says that nothing waits when the list could not be read', () => {
  const html = show({ status: 'refused', refusal: 'unknown', heard: null })
  expect(html).toContain('could not be read just now')
  expect(html).not.toContain('Nothing waits')
  panel.click('Try again')
  expect(refresh).toHaveBeenCalledOnce()
})

it('is left out for someone who is signed out, or has no Workspace', () => {
  expect(show({ status: 'signed-out', refusal: null, heard: null })).toBe('')
  expect(show({ status: 'refused', refusal: 'team', heard: null })).toBe('')
})
