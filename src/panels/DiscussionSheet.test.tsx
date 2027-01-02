import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { panelReactHooks, panelTest } from '../testing/panelTest.ts'
import { firebaseAuth, firebaseAuthIs } from '../io/firebaseAuth.ts'
import type { FeedbackThread, LinkFeedback } from '../io/linkFeedback.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { forgetOrigin, setOrigin } from '../state/teamLinks.ts'
import { useUi } from '../state/ui.ts'
import type { LinkFeedbackState } from './followLinkFeedback.ts'
import { keepDiscussionDraft, replyPlace } from './discussionDrafts.ts'
import { translatorFor } from '../i18n/catalog.ts'
import { carryOut, moreItems } from './more.ts'

const refresh = vi.hoisted(() => vi.fn())
const heard = vi.hoisted((): { state: unknown } => ({ state: null }))
vi.mock('react/jsx-dev-runtime', { spy: true })
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))
vi.mock('react', async (original) => ({ ...(await original<typeof import('react')>()), ...panelReactHooks(() => panel.slots()) }))
vi.mock('./Dialog.tsx', () => ({ Dialog: ({ title, children }: { title: string; children: ReactNode }) => <div role="dialog" aria-label={title}>{children}</div> }))
vi.mock('./useLinkFeedback.ts', () => ({ useLinkFeedback: () => ({ ...(heard.state as LinkFeedbackState), refresh }) }))

const openThreadPlace = vi.hoisted(() => vi.fn(async () => {}))
vi.mock('./discussionOpen.ts', () => ({ openThreadPlace }))

import { DiscussionSheet } from './DiscussionSheet.tsx'

const ORIGINAL = firebaseAuth()
const LINK = 'abcdefghijklmnop'
const AT = '2026-12-20T10:00:00.000Z'
const panel = panelTest(() => renderToStaticMarkup(<DiscussionSheet />), { nameOf: (props) => renderToStaticMarkup(<>{props.children}</>).split(/<[^>]+>/).join('').trim() })
const words = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')

const thread = (id: string, more: Partial<FeedbackThread> = {}): FeedbackThread => ({
  id, version: 2, anchor: { kind: 'block', diagram: null, id: 'orders' }, words: `About ${id}`, messages: [{ by: 'Ana', at: AT, text: `Asked in ${id}` }],
  resolved: false, canResolve: false, current: true, inHistory: true, ...more,
})
const hear = (status: LinkFeedbackState['status'], threads: FeedbackThread[] | null, trouble: string | null = null) => {
  const feedback: LinkFeedback | null = threads && { linkMadeAt: AT, threads }
  heard.state = { status, feedback, trouble } satisfies LinkFeedbackState
}

beforeEach(() => {
  panel.reset()
  refresh.mockReset()
  const kept = new Map<string, string>()
  vi.stubGlobal('localStorage', { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => kept.set(key, value) })
  setOrigin(useDiagrams.getState().id, { share: LINK, version: 1 })
})
afterEach(() => {
  vi.unstubAllGlobals()
  firebaseAuthIs(ORIGINAL)
})

describe('the discussion of a team link', () => {
  it('shows the open threads first, with what each is about and its version, and the resolved ones when asked', () => {
    hear('ready', [
      thread('orders'),
      thread('billing', { version: 1, current: false }),
      thread('old', { version: 1, current: false, inHistory: false }),
      thread('done', { resolved: true, changed: { by: 'Ben', at: AT } }),
    ])
    const open = words(panel.draw())
    expect(open).toContain('Open (3)')
    expect(open).toMatch(/About orders Block · Version 2, the latest Show in version 2 Ana .*Asked in orders/)
    expect(open).toContain('Version 1, an earlier one')
    expect(open).toContain('Version 1, no longer in the history')
    expect(open).not.toContain('About done')

    const resolved = words(panel.click('Resolved (1)'))
    expect(resolved).toMatch(/About done .*Resolved by Ben/)
    expect(resolved).not.toContain('About orders')
  })

  it('offers to open a version only while the link still has it', () => {
    hear('ready', [thread('orders'), thread('whole', { version: 1, anchor: { kind: 'link' }, current: false }), thread('old', { version: 1, inHistory: false })])
    panel.draw()
    expect(panel.button('Show in version 2: About orders')).toBeDefined()
    expect(panel.button('Open version 1: About whole')).toBeDefined()
    expect(() => panel.button(/version.*About old/)).toThrow()
  })

  it('says that a version is being opened, and opens one at a time', () => {
    hear('ready', [thread('orders'), thread('billing')])
    panel.draw()
    const html = panel.click('Show in version 2: About orders')
    expect(html).toContain('>Opening version 2…</button>')
    panel.click('Show in version 2: About billing')
    expect(openThreadPlace).toHaveBeenCalledOnce()
  })

  it('shows what people wrote as text, never as markup', () => {
    hear('ready', [thread('orders', { words: '<b>Orders</b>', messages: [{ by: '<i>Ana</i>', at: AT, text: '<img src=x onerror=alert(1)>' }] })])
    const html = panel.draw()
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;')
    expect(html).not.toMatch(/<img|<b>|<i>/)
  })

  it('keeps a reply being written in view when someone else resolves the thread', () => {
    const kept = new Map<string, string>()
    vi.stubGlobal('sessionStorage', { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => kept.set(key, value) })
    firebaseAuthIs({ ...ORIGINAL, current: () => ({ uid: 'ben', email: null, hd: null }) })
    keepDiscussionDraft(replyPlace(LINK, 'done'), 'Half a thought')
    hear('ready', [thread('done', { resolved: true }), thread('other', { resolved: true })])
    const html = panel.draw()
    expect(html).toContain('>Half a thought</textarea>')
    expect(html).toContain('This thread has been resolved. You can still send your reply.')
    expect(panel.button('Send reply')).toBeDefined()
    expect(html).not.toContain('About other')
    expect(panel.click('Cancel')).toContain('No open threads.')
  })

  it('offers a new sign-in, and not another try, when the sign-in is too old', () => {
    hear('refused', null, 'Your sign-in is too old for this team link.')
    heard.state = { ...(heard.state as LinkFeedbackState), needsSignIn: true }
    const html = panel.draw()
    expect(html).toContain('Sign in with Google')
    expect(html).not.toContain('Try again')
  })

  it('says there is nothing only after an answer', () => {
    hear('loading', null)
    expect(words(panel.draw())).toContain('Reading the discussion…')
    expect(panel.draw()).not.toContain('No open threads.')
    hear('ready', [])
    expect(panel.draw()).toContain('No open threads.')
  })

  it('keeps what was read beside the reason a later ask was refused, and asks again', () => {
    hear('refused', [thread('orders')], 'The share service did not answer.')
    const html = panel.draw()
    expect(html).toContain('The share service did not answer.')
    expect(html).toContain('About orders')
    panel.click('Try again')
    expect(refresh).toHaveBeenCalledOnce()
  })

  it('shows no thread and no empty list to someone who was refused', () => {
    hear('refused', null, 'You cannot open this link.')
    const html = panel.draw()
    expect(html).toContain('You cannot open this link.')
    expect(html).not.toMatch(/No open threads|Resolved/)
  })

  it('asks someone signed out to sign in', () => {
    hear('signed-out', null)
    expect(panel.draw()).toContain('Sign in with Google')
  })

  it('says so when the open diagram has no team link', () => {
    forgetOrigin(useDiagrams.getState().id)
    hear('ready', [thread('orders')])
    expect(panel.draw()).not.toContain('About orders')
  })
})

describe('the way to the discussion', () => {
  const VIEW = { hasLayers: false, layersShown: false, paletteOpen: true, panelOpen: true, theme: 'light', miniMapShown: false, file: null, hasDriveProvider: false, phone: false, viewOnly: false, overviewOpen: false } as Parameters<typeof moreItems>[0]
  const labels = (view: typeof VIEW) => moreItems(view, translatorFor('en')).flatMap((section) => section.items.map((item) => item.label))

  it('is in More only where there is a discussion to open', () => {
    expect(labels(VIEW)).not.toContain('Team discussion')
    expect(labels({ ...VIEW, discussion: true })).toContain('Team discussion')
  })

  it('opens the sheet and closes More', () => {
    useUi.setState({ discussion: false, morePage: 'main' })
    carryOut('discussion')
    expect(useUi.getState()).toMatchObject({ discussion: true, morePage: null })
  })
})

describe('a thread opened from the Library', () => {
  const openAt = (threadId: string) => useUi.getState().setDiscussion(true, { share: 'ponmlkjihgfedcba', title: 'Payments', thread: threadId })
  afterEach(() => useUi.getState().setDiscussion(false))

  it('opens at that thread, resolved or not, and names its link', () => {
    hear('ready', [thread('orders'), thread('done', { resolved: true, changed: { by: 'Ben', at: AT } })])
    openAt('done')
    expect(words(panel.draw())).toContain('About the team link Payments')
    expect(words(panel.draw())).toContain('Asked in done')
    expect(words(panel.draw())).not.toContain('Asked in orders')
  })

  it('stays on the list it opened at when the thread is resolved there', () => {
    hear('ready', [thread('orders'), thread('billing')])
    openAt('orders')
    expect(words(panel.draw())).toContain('Asked in orders')
    hear('ready', [thread('orders', { resolved: true, changed: { by: 'Ben', at: AT } }), thread('billing')])
    expect(words(panel.draw())).toContain('Asked in billing')
    expect(words(panel.draw())).not.toContain('Asked in orders')
  })

  it('offers no new question, which would be about the diagram on screen', () => {
    hear('ready', [thread('orders')])
    openAt('orders')
    expect(words(panel.draw())).not.toContain('Ask a question')
  })

  it('says so when the thread is gone', () => {
    hear('ready', [thread('orders')])
    openAt('gone')
    expect(words(panel.draw())).toContain('The thread you chose is no longer in this discussion.')
  })
})

it('lets viewers read the conversation without offering discussion writes', () => {
  heard.state = { status: 'ready', trouble: null, feedback: { linkMadeAt: AT, canComment: false, threads: [thread('orders')] } } satisfies LinkFeedbackState
  const view = words(panel.draw())
  expect(view).toContain('Asked in orders')
  expect(view).toContain('Commenter access')
  expect(view).not.toMatch(/Ask a question|Reply|Add follow-up/)
})
