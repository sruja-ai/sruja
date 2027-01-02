import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { firebaseAuth, firebaseAuthIs } from '../io/firebaseAuth.ts'
import type { SignedIn } from '../io/firebaseAuth.ts'
import type { WaitingReview } from '../io/linkReview.ts'
import type { Notice } from '../io/linkNotices.ts'
import { useNotices } from '../state/notices.ts'
import { useUi } from '../state/ui.ts'
import { panelReactHooks, panelTest } from '../testing/panelTest.ts'
import type { HistoryEntry } from './discussionHistory.ts'

const refresh = vi.hoisted(() => vi.fn())
const reviews = vi.hoisted(() => ({ state: null as unknown }))
const openInboxReview = vi.hoisted(() => vi.fn(async () => {}))
const refreshNotices = vi.hoisted(() => vi.fn())
const closeDialog = vi.hoisted(() => ({ onClose: null as null | (() => void) }))
const readHistory = vi.hoisted(() => vi.fn((): HistoryEntry[] => []))
vi.mock('react/jsx-dev-runtime', { spy: true })
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))
vi.mock('react', async (original) => ({ ...(await original<typeof import('react')>()), ...panelReactHooks(() => panel.slots()) }))
vi.mock('./Dialog.tsx', () => ({ Dialog: ({ title, onClose, children }: { title: string; onClose?: () => void; children: ReactNode }) => {
  closeDialog.onClose = onClose ?? null
  return <div role="dialog" aria-label={title}>{children}</div>
} }))
vi.mock('./useLinkReview.ts', () => {
  const inbox = () => ({ ...(reviews.state as Record<string, unknown>), refresh })
  return { useWaitingReviews: inbox, useInboxReviews: inbox }
})
vi.mock('./versionReviewOpen.ts', () => ({ openInboxReview }))
vi.mock('./followNotices.ts', () => ({ refreshNotices }))
vi.mock('./discussionHistory.ts', () => ({ recordReadThreads: vi.fn(), readHistory }))

import { InboxSheet } from './InboxSheet.tsx'

const AT = (day: number, hour: number) => `2026-12-${String(day).padStart(2, '0')}T${String(hour).padStart(2, '0')}:00:00.000Z`
const NEWEST = AT(21, 8)
const LATE = AT(20, 15)
const OLD = AT(19, 9)
const NOW = Date.parse(LATE) + 5 * 60_000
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
  reviews.state = { status, heard: waiting && { waiting, more: false }, refusal, at: NOW }
}

beforeEach(() => {
  panel.reset()
  refresh.mockReset()
  openInboxReview.mockReset()
  refreshNotices.mockReset()
  readHistory.mockReset()
  readHistory.mockReturnValue([])
  useNotices.getState().clear()
  useUi.setState({ inbox: true, discussion: false, discussionThread: null })
  vi.spyOn(Date, 'now').mockImplementation(() => NOW)
})

afterEach(() => {
  panel.dispose()
  useNotices.getState().clear()
  useUi.setState({ inbox: false, discussion: false, discussionThread: null })
  vi.restoreAllMocks()
})

it('merges both queues newest first, marking unseen news apart from questions still owed an answer', () => {
  hear('ready', [reviewRow(LINK, 2, NEWEST)])
  useNotices.getState().show([
    noticeRow('t2', OLD, { title: 'Payments' }),
    noticeRow('t1', LATE, { kind: 'reply', messages: 3 }),
  ])
  const drawn = panel.draw()
  const at = (said: string) => words(drawn).indexOf(said)
  expect(at('version 2')).toBeGreaterThan(-1)
  expect(at('replied')).toBeGreaterThan(at('version 2'))
  expect(at('asked a question')).toBeGreaterThan(at('replied'))
  // What the list holds was not read yet, so every row carries the unread mark; only a question says an answer is owed.
  expect((drawn.match(/aria-label="Unread"/g) ?? []).length).toBe(2)
  expect(words(drawn)).toContain('Waiting for your answer')
  expect(words(drawn)).toContain('Review')
})

it('keeps one row per thread when the same thread arrives twice', () => {
  useNotices.getState().show([noticeRow('t1', OLD), noticeRow('t1', LATE, { messages: 2, kind: 'reply' })])
  hear('ready', [])
  expect((panel.draw().match(/waiting-discussions__row/g) ?? []).length).toBe(1)
})

it('opens the thread of a notice and closes the inbox', () => {
  useNotices.getState().show([noticeRow('t1', LATE, { title: 'Payments' })])
  hear('ready', [])
  panel.draw()
  panel.button(/Payments/).onClick()
  expect(useUi.getState()).toMatchObject({ inbox: false, discussion: true, discussionThread: { share: LINK, title: 'Payments', thread: 't1' } })
})

it('says how long ago on every row of the merged list, with the exact stamp for ears', () => {
  const one = reviewRow(LINK, 2, LATE)
  hear('ready', [one])
  useNotices.getState().show([noticeRow('t1', LATE)])
  const drawn = panel.draw()
  expect(words(drawn)).toContain('5m ago')
  const exact = new Date(LATE).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
  expect((drawn.match(new RegExp(`aria-label="${exact}"`, 'g')) ?? []).length).toBe(2)
})

it('hands the review record to its opener once, which closes the inbox itself', () => {
  const one = reviewRow(LINK, 2, NEWEST)
  hear('ready', [one])
  panel.draw()
  panel.button(/version 2/).onClick()
  expect(openInboxReview).toHaveBeenCalledExactlyOnceWith(one)
  expect(useUi.getState().inbox).toBe(true)
})

it('opens one version at a time, saying so while it is on its way', async () => {
  const one = reviewRow(LINK, 2, NEWEST)
  hear('ready', [one])
  let release: (() => void) | undefined
  openInboxReview.mockImplementationOnce(() => new Promise<void>((done) => { release = done }))
  panel.draw()
  panel.button(/version 2/).onClick()
  expect(panel.draw()).toContain('Opening version 2…')
  panel.button(/version 2/).onClick()
  expect(openInboxReview).toHaveBeenCalledTimes(1)
  release?.()
  await vi.waitFor(() => expect(panel.draw()).not.toContain('Opening version 2…'))
})

it('leaves out the reviews of someone with no Workspace, without a warning or a retry', () => {
  hear('refused', null, 'team')
  const drawn = panel.draw()
  expect(drawn).not.toContain('What waits for your review could not be read just now.')
  expect(drawn).not.toContain('Try reviews again')
  expect(drawn).toContain('Nothing waits for you.')
})

it('offers a sign-in, and not a retry, when the sign-in for the reviews is too old', () => {
  hear('refused', null, 'word')
  const drawn = panel.draw()
  expect(drawn).toContain('Sign in with Google')
  expect(drawn).not.toContain('Try reviews again')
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

it('closes when the dialog says so, the way Escape does', () => {
  useNotices.getState().show([noticeRow('t1', LATE)])
  hear('ready', [])
  panel.draw()
  expect(closeDialog.onClose).not.toBeNull()
  closeDialog.onClose?.()
  expect(useUi.getState().inbox).toBe(false)
})

it('lists what was recently read under the waiting rows, and reopens that thread', () => {
  hear('ready', [])
  readHistory.mockReturnValue([{ link: LINK, thread: 'read1', title: 'Payments', words: 'Ledger', at: OLD, messages: 2 }])
  const drawn = panel.draw()
  expect(words(drawn)).toContain('Recently read')
  expect(words(drawn)).toContain('Payments · Ledger')
  expect(drawn).not.toContain('aria-label="Unread"')
  panel.button(/Payments · Ledger/).onClick()
  expect(useUi.getState()).toMatchObject({ inbox: false, discussion: true, discussionThread: { share: LINK, title: 'Payments', thread: 'read1' } })
})

it('says nothing about recently read where there is none', () => {
  hear('ready', [])
  readHistory.mockReturnValue([])
  expect(panel.draw()).not.toContain('Recently read')
})

it('leaves out of recently read a thread that waits again', () => {
  useNotices.getState().show([noticeRow('t1', LATE, { title: 'Payments', words: 'Ledger' })])
  hear('ready', [])
  readHistory.mockReturnValue([{ link: LINK, thread: 't1', title: 'Payments', words: 'Ledger', at: OLD, messages: 2 }])
  const drawn = panel.draw()
  expect((drawn.match(/waiting-discussions__row/g) ?? []).length).toBe(1)
  expect(drawn).not.toContain('Recently read')
})

it("shows another account nothing of the first account's history, with the real store", async () => {
  const real = await vi.importActual<typeof import('./discussionHistory.ts')>('./discussionHistory.ts')
  const kept = new Map<string, string>()
  const original = firebaseAuth()
  let who: SignedIn | null = { uid: 'ana', hd: 'acme.example', email: 'ana@acme.example' }
  vi.stubGlobal('sessionStorage', { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => kept.set(key, value), removeItem: (key: string) => kept.delete(key) })
  firebaseAuthIs({ available: true, current: () => who, idToken: async () => who?.uid ?? null, signInWithGithub: async () => null, signInWithGoogle: async () => null, signOut: async () => {}, whenChanged: () => () => {} })
  readHistory.mockImplementation(real.readHistory)
  try {
    hear('ready', [])
    real.recordReadThreads([{ link: LINK, thread: 'read1', title: 'Payments', words: 'Ledger', at: OLD, messages: 2 }])
    expect(words(panel.draw())).toContain('Payments · Ledger')
    who = { uid: 'ben', hd: 'acme.example', email: 'ben@acme.example' }
    const asBen = panel.draw()
    expect(asBen).not.toContain('Recently read')
    expect(asBen).not.toContain('Payments')
    expect(asBen).toContain('Nothing waits for you.')
    who = null
    expect(panel.draw()).not.toContain('Recently read')
    who = { uid: 'ana', hd: 'acme.example', email: 'ana@acme.example' }
    expect(words(panel.draw())).toContain('Payments · Ledger')
  } finally {
    firebaseAuthIs(original)
    vi.unstubAllGlobals()
  }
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