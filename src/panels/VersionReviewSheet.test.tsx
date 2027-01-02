import { reviewAudit } from './reviewAudit.ts'
import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { panelReactHooks, panelTest } from '../testing/panelTest.ts'
import type { LinkReview, ReviewDecision, ReviewView } from '../io/linkReview.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { useUi } from '../state/ui.ts'
import { setOrigin } from '../state/teamLinks.ts'
import type { Followed } from './followForAccount.ts'

const refresh = vi.hoisted(() => vi.fn())
const told = vi.hoisted((): { state: unknown } => ({ state: null }))
vi.mock('react/jsx-dev-runtime', { spy: true })
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))
vi.mock('react', async (original) => ({ ...(await original<typeof import('react')>()), ...panelReactHooks(() => panel.slots()) }))
vi.mock('./Dialog.tsx', () => ({ Dialog: ({ title, children }: { title: string; children: ReactNode }) => <div role="dialog" aria-label={title}>{children}</div> }))
vi.mock('./useLinkReview.ts', () => ({ useLinkReview: () => ({ ...(told.state as Followed<LinkReview>), refresh }) }))
const openReviewedVersion = vi.hoisted(() => vi.fn(async () => {}))
vi.mock('./versionReviewOpen.ts', () => ({ openReviewedVersion }))

import { VersionReviewSheet } from './VersionReviewSheet.tsx'

const LINK = 'abcdefghijklmnop'
const AT = '2026-12-20T10:00:00.000Z'
const BEN = 'ben@acme.example'
const CAT = 'cat@acme.example'
const panel = panelTest(() => renderToStaticMarkup(<VersionReviewSheet />), { nameOf: (props) => renderToStaticMarkup(<>{props.children}</>).split(/<[^>]+>/).join('').trim() })
const words = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')

const decision = (by: string, outcome: ReviewDecision['outcome'], reason = ''): ReviewDecision => ({ by, at: AT, outcome, reason })
const review = (version: number, more: Partial<ReviewView> = {}): ReviewView => ({
  version, askedBy: 'ana@acme.example', askedAt: AT, note: '', publishedBy: 'dan@acme.example', inHistory: true, outcome: 'waiting',
  reviewers: [{ by: BEN, decision: null }], decisions: [], replaced: [], mine: null, canDecide: false, canReplace: false, ...more,
})
const show = (version: number, reviews: ReviewView[], more: Partial<LinkReview> = {}) => {
  told.state = { status: 'ready', refusal: null, heard: { linkMadeAt: AT, version, canRequest: false, approved: null, reviews, ...more } } satisfies Followed<LinkReview>
  return words(panel.draw())
}

beforeEach(() => {
  panel.reset()
  openReviewedVersion.mockClear()
  const kept = new Map<string, string>()
  vi.stubGlobal('localStorage', { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => kept.set(key, value) })
  setOrigin(useDiagrams.getState().id, { share: LINK, version: 1 })
})
afterEach(() => vi.unstubAllGlobals())

describe('the version review of a team link', () => {
  it('limits a card to its original review and restores the full list on manual reopen', () => {
    useUi.setState({ versionReview: true, reviewTarget: { share: LINK, version: 1, linkMadeAt: AT, id: useDiagrams.getState().id } })
    const both = [review(2), review(1)]
    const opened = show(2, both)
    expect(opened).toContain('Open version 1')
    expect(opened).not.toContain('Open version 2')
    expect(opened).not.toContain('Download review history')
    expect(show(2, both, { linkMadeAt: '2026-12-21T10:00:00.000Z' })).toContain('unavailable')
    expect(show(2, [review(2)])).not.toContain('Open version 2')
    useUi.getState().setVersionReview(false)
    expect(show(2, both)).toContain('Open version 2')
  })

  it('offers a request only to someone who can ask, and only while the latest version has none', () => {
    show(2, [], { canRequest: true })
    expect(panel.button('Ask for a review of version 2')).toBeDefined()
    show(2, [review(2)], { canRequest: true })
    expect(() => panel.button(/^Ask for a review/)).toThrow()
    expect(show(2, [])).toContain('Nobody has asked for a review of a version yet.')
    expect(() => panel.button(/^Ask for a review/)).toThrow()
  })

  it('tells a reviewer that a newer version is out, and that the decision is for this one', () => {
    expect(show(3, [review(2, { canDecide: true })])).toContain('Version 3 is newer. What you decide here counts for version 2 only.')
    expect(panel.button('Decide on version 2')).toBeDefined()
  })

  it('offers no opening and no decision where the version is no longer kept, and still shows what was decided', () => {
    const asked = decision(BEN, 'changes', 'Orders needs a backup')
    const html = show(9, [review(1, { inHistory: false, outcome: 'changes', reviewers: [{ by: BEN, decision: asked }], decisions: [asked] })])
    expect(html).toContain('Version 1 is no longer kept')
    expect(html).toContain('Orders needs a backup')
    expect(() => panel.button(/^(Open version|Decide on)/)).toThrow()
  })

  it('shows a changed decision beside its reviewer, and all of them apart', () => {
    const first = decision(BEN, 'changes', 'Too small')
    const second = decision(BEN, 'approve', 'Better now')
    const html = show(1, [review(1, { outcome: 'approved', reviewers: [{ by: BEN, decision: second }], decisions: [first, second] })])
    expect(html).toMatch(/Better now.*All 2 decisions, oldest first.*Too small.*Better now/)
  })

  it('says that a reviewer lost access only where the service said so', () => {
    expect(show(1, [review(1)])).not.toContain('no longer open this link')
    expect(show(1, [review(1, { reviewers: [{ by: BEN, decision: null, canOpen: false }] })])).toContain('Can no longer open this link')
  })

  it('offers someone else only in the place of a reviewer who has not decided, to a person who can change it', () => {
    const reviewers = [{ by: BEN, decision: decision(BEN, 'approve') }, { by: CAT, decision: null }]
    show(1, [review(1, { reviewers, canReplace: true })])
    expect(panel.button(`Ask someone else instead of ${CAT}`)).toBeDefined()
    expect(() => panel.button(`Ask someone else instead of ${BEN}`)).toThrow()
    show(1, [review(1, { reviewers })])
    expect(() => panel.button(/^Ask someone else/)).toThrow()
  })

  it('tells every reader who was put in the place of whom, also where they can change nothing', () => {
    expect(show(1, [review(1, { replaced: [{ by: 'ana@acme.example', at: AT, from: CAT, to: BEN }] })])).toContain(`ana@acme.example asked ${BEN} instead of ${CAT}`)
  })

  it('offers discussion only for retained versions when team discussion is enabled', () => {
    try {
      vi.stubEnv('VITE_TEAM_DISCUSSION', '0')
      expect(show(3, [review(2)])).not.toContain('Discuss version')
      vi.stubEnv('VITE_TEAM_DISCUSSION', '1')
      expect(show(3, [review(2), review(1, { inHistory: false })])).not.toContain('Discuss version 1')
      panel.click('Discuss version 2')
      expect(openReviewedVersion).toHaveBeenCalledExactlyOnceWith(LINK, 2, 'discuss')
    } finally {
      vi.unstubAllEnvs()
    }
  })

  it('opens one version at a time', () => {
    show(2, [review(2), review(1)])
    expect(panel.click('Open version 2')).toContain('Opening version 2…')
    panel.click('Open version 1')
    expect(openReviewedVersion).toHaveBeenCalledExactlyOnceWith(LINK, 2, 'view')
  })
})

it('preserves original assignments, replacements and changed decisions in the audit trail', () => {
  const first = { ...decision(CAT, 'changes', 'No backup'), at: '2026-12-20T10:02:00Z' }
  const last = { ...decision(CAT, 'approve', 'Failover verified'), at: '2026-12-20T10:04:00Z' }
  const version = review(4, {
    outcome: 'approved', reviewers: [{ by: CAT, decision: last, canOpen: true }],
    replaced: [{ by: 'ana@acme.example', from: BEN, to: CAT, at: '2026-12-20T10:01:00Z' }],
    decisions: [first, last], comments: [
      { by: CAT, at: '2026-12-20T10:03:00Z', text: 'Testing' },
      { by: CAT, at: '2026-12-20T10:03:30Z', text: 'Verified', chat: true },
    ],
  })
  const audit = reviewAudit(version)
  expect(audit.events.map(event => event.action)).toEqual(['Requested review', 'Replaced reviewer', 'Requested changes', 'Commented via Slack', 'Commented via Google Chat', 'Approved'])
  expect(audit.events[0]).toMatchObject({ reviewers: [BEN] })
  expect(audit.reviewers).toEqual([{ by: CAT, decision: last }])
  expect(show(5, [version])).toContain('Review audit trail · Version 4')
  expect(panel.button('Download review history')).toBeDefined()
})
