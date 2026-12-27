import { describe, expect, it } from 'vitest'
import type { Notice } from './linkNotices.ts'
import type { WaitingReview } from './linkReview.ts'
import { collaborationInbox } from './collaborationInbox.ts'

const AT = (day: number, hour: number) => `2026-12-${String(day).padStart(2, '0')}T${String(hour).padStart(2, '0')}:00:00.000Z`
const EARLY = AT(20, 9)
const LATE = AT(20, 15)
const NEWEST = AT(21, 8)

const LINK = 'abcdefghijklmnop'
const OTHER_LINK = 'qrstuvwxyz123456'

const review = (id: string, version: number, askedAt: string, extra: Partial<WaitingReview> = {}): WaitingReview => ({
  id,
  title: `Orders ${id}`,
  version,
  latestVersion: version,
  askedBy: 'ana@acme.example',
  askedAt,
  note: '',
  ...extra,
})

const notice = (link: string, thread: string, at: string, extra: Partial<Notice> = {}): Notice => ({
  link,
  title: 'Orders',
  thread,
  kind: 'question',
  words: 'Which database?',
  by: 'ana@acme.example',
  at,
  messages: 1,
  ...extra,
})

describe('collaborationInbox', () => {
  it('orders mixed queues newest activity first, with equal times broken by key, whatever the input order', () => {
    const waiting = [review(LINK, 1, EARLY), review(OTHER_LINK, 3, NEWEST)]
    const notices = [notice(LINK, 't1', LATE), notice(OTHER_LINK, 't2', LATE, { link: OTHER_LINK, title: 'Billing' })]
    const one = collaborationInbox(waiting, notices)
    expect(one.map((entry) => entry.key)).toEqual([`review:${OTHER_LINK}:3`, `notice:${LINK}:t1`, `notice:${OTHER_LINK}:t2`, `review:${LINK}:1`])
    // Same stamp on two entries: the key decides, so the order never depends on the order the queues were handed in.
    expect(one[1]!.key).toBe(`notice:${LINK}:t1`)
    expect(one[1]!.key < one[2]!.key).toBe(true)
    expect(collaborationInbox([...waiting].reverse(), [...notices].reverse())).toEqual(one)
  })

  it('keeps one review per link and version, retaining the newest activity', () => {
    const stale = review(LINK, 2, EARLY, { askedBy: 'ben@acme.example', latestVersion: 2, note: 'old copy' })
    const fresh = review(LINK, 2, NEWEST, { note: 'Before Friday' })
    const other = review(OTHER_LINK, 2, EARLY)
    const entries = collaborationInbox([stale, fresh, other], [])
    expect(entries).toHaveLength(2)
    expect(entries[0]).toMatchObject({ kind: 'review', key: `review:${LINK}:2`, at: NEWEST, review: fresh })
    expect(entries[1]).toMatchObject({ kind: 'review', key: `review:${OTHER_LINK}:2` })
    // Equal activity keeps the review of the newer latestVersion.
    const tied = collaborationInbox([review(LINK, 2, LATE, { latestVersion: 2 }), review(LINK, 2, LATE, { latestVersion: 4 })], [])
    expect(tied).toHaveLength(1)
    expect(tied[0]).toMatchObject({ review: { latestVersion: 4 } })
  })

  it('keeps one notice per link and thread, retaining the newest activity', () => {
    const question = notice(LINK, 't1', EARLY)
    const reply = notice(LINK, 't1', LATE, { kind: 'reply', messages: 2, by: 'ben@acme.example' })
    const entries = collaborationInbox([], [question, reply])
    expect(entries).toHaveLength(1)
    expect(entries[0]).toMatchObject({ kind: 'notice', key: `notice:${LINK}:t1`, at: LATE, notice: reply })
    // The same thread id under another link is another discussion, and dedupe never drops it.
    expect(collaborationInbox([], [reply, notice(OTHER_LINK, 't1', LATE)])).toHaveLength(2)
  })

  it('gives identical ids across kinds their own entries and keys', () => {
    const entries = collaborationInbox([review(LINK, 2, LATE)], [notice(LINK, LINK, LATE)])
    expect(entries.map((entry) => entry.key)).toEqual([`notice:${LINK}:${LINK}`, `review:${LINK}:2`])
    expect(entries).toHaveLength(2)
  })

  it('reports the newest activity of the entry it kept', () => {
    expect(collaborationInbox([review(LINK, 2, EARLY), review(LINK, 2, NEWEST)], [])[0]).toMatchObject({ at: NEWEST })
    expect(collaborationInbox([], [notice(LINK, 't1', EARLY), notice(LINK, 't1', LATE, { messages: 3 })])[0]).toMatchObject({ at: LATE })
  })

  it('keeps unread and actionable distinct, and invents no read status for reviews', () => {
    const read = new Map([[ 't1', 1 ]])
    const entries = collaborationInbox([review(LINK, 1, LATE)], [
      notice(LINK, 't1', LATE), // read: shown up to its only message, but the question still waits for an answer
      notice(OTHER_LINK, 't2', LATE, { messages: 2, kind: 'reply' }), // unread news, not a request
    ], read)
    expect(entries.map((entry) => entry.kind === 'notice' ? [entry.unread, entry.actionable] : entry.kind)).toEqual([
      [false, true], // read question, still actionable
      [true, false], // unread reply, only news
      'review',
    ])
    for (const entry of entries) if (entry.kind === 'review') expect('unread' in entry).toBe(false)
    // No read mark at all: every notice counts as unread, and a fully read one is only marked, never dropped.
    expect(collaborationInbox([], [notice(LINK, 't1', LATE)])[0]).toMatchObject({ unread: true, actionable: true })
    expect(collaborationInbox([], [notice(LINK, 't1', LATE)], new Map([[ 't1', 3 ]]))[0]).toMatchObject({ unread: false, actionable: true })
  })

  it('handles empty and partial queues', () => {
    expect(collaborationInbox([], [])).toEqual([])
    expect(collaborationInbox([review(LINK, 1, LATE)], [])).toHaveLength(1)
    expect(collaborationInbox([], [notice(LINK, 't1', LATE)])).toHaveLength(1)
  })

  it('treats its inputs as immutable and returns a fresh list each call', () => {
    const waiting = Object.freeze([Object.freeze(review(LINK, 2, LATE)), Object.freeze(review(OTHER_LINK, 1, EARLY))])
    const notices = Object.freeze([Object.freeze(notice(LINK, 't1', EARLY))])
    const first = collaborationInbox(waiting, notices)
    expect(waiting.map((one) => one.askedAt)).toEqual([LATE, EARLY])
    expect(notices.map((one) => one.messages)).toEqual([1])
    // The record is kept whole, not copied or trimmed.
    const kept = first.find((entry) => entry.key === `review:${LINK}:2`)
    expect(kept && kept.kind === 'review' ? kept.review : null).toMatchObject({ note: '', askedBy: 'ana@acme.example' })
    const original = collaborationInbox(waiting, notices)
    first.reverse()
    expect(collaborationInbox(waiting, notices)).toEqual(original)
  })

  it('keeps separate accounts independent, the caller passing only the current account', () => {
    const ana = { waiting: [review(LINK, 1, LATE)], notices: [notice(LINK, 't1', EARLY)] }
    const ben = { waiting: [review(OTHER_LINK, 2, NEWEST)], notices: [notice(OTHER_LINK, 't2', LATE, { messages: 2 })] }
    const anaInbox = collaborationInbox(ana.waiting, ana.notices)
    const benInbox = collaborationInbox(ben.waiting, ben.notices)
    expect(anaInbox.every((entry) => entry.key.startsWith('review:abcdefghijklmnop') || entry.key.startsWith('notice:abcdefghijklmnop'))).toBe(true)
    expect(benInbox.every((entry) => entry.key.includes(OTHER_LINK))).toBe(true)
    // Building another account changes nothing here, and the first account rebuilds identically.
    anaInbox.reverse()
    expect(collaborationInbox(ana.waiting, ana.notices)).toEqual(anaInbox.reverse())
    expect(ana.waiting).toHaveLength(1)
    expect(ana.notices).toHaveLength(1)
  })
})
