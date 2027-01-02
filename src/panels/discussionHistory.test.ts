import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { firebaseAuth, firebaseAuthIs, type SignedIn } from '../io/firebaseAuth.ts'
import { readHistory, recordReadThreads, type HistoryEntry } from './discussionHistory.ts'

const ORIGINAL = firebaseAuth()
const DAY = 86_400_000
const AT = '2026-12-20T10:00:00.000Z'
const NOW = Date.parse(AT)

const ana: SignedIn = { uid: 'ana', email: 'ana@acme.example', hd: 'acme.example' }
const ben: SignedIn = { uid: 'ben', email: 'ben@acme.example', hd: 'acme.example' }

const entry = (more: Partial<HistoryEntry> = {}): HistoryEntry => ({ link: 'abcdefghijklmnop', thread: 't1', title: 'Orders', words: 'Ledger', at: AT, messages: 2, ...more })

const authIs = (who: SignedIn) =>
  firebaseAuthIs({ ...ORIGINAL, available: true, current: () => who, idToken: async () => who.uid, signInWithGithub: async () => null, signInWithGoogle: async () => null, signOut: async () => {}, whenChanged: () => () => {} })

beforeEach(() => {
  vi.spyOn(Date, 'now').mockImplementation(() => NOW)
  const kept = new Map<string, string>()
  vi.stubGlobal('sessionStorage', { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => kept.set(key, value), removeItem: (key: string) => kept.delete(key) })
  authIs(ana)
})

afterEach(() => {
  firebaseAuthIs(ORIGINAL)
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

it('records and reads back, the newest activity first', () => {
  recordReadThreads([entry({ thread: 't1', at: '2026-12-19T09:00:00.000Z' }), entry({ thread: 't2', at: '2026-12-20T08:00:00.000Z' })])
  expect(readHistory().map((one) => one.thread)).toEqual(['t2', 't1'])
})

it('keeps one row per thread, with the newest activity', () => {
  recordReadThreads([entry({ thread: 't1', at: '2026-12-19T09:00:00.000Z' })])
  recordReadThreads([entry({ messages: 4 })])
  const read = readHistory()
  expect(read).toHaveLength(1)
  expect(read[0]).toMatchObject({ at: AT, messages: 4 })
})

it('keeps at most 20 threads and 30 days', () => {
  recordReadThreads(Array.from({ length: 25 }, (_, n) => entry({ thread: `t${n}`, at: new Date(NOW - n * DAY).toISOString() })))
  expect(readHistory()).toHaveLength(20)
  recordReadThreads([entry({ thread: 'old', at: new Date(NOW - 31 * DAY).toISOString() })])
  recordReadThreads([entry({ thread: 'fresh' })])
  const read = readHistory()
  expect(read.some((one) => one.thread === 'old')).toBe(false)
  expect(read.some((one) => one.thread === 'fresh')).toBe(true)
})

it('shows one account nothing of another', () => {
  recordReadThreads([entry({})])
  authIs(ben)
  expect(readHistory()).toEqual([])
  recordReadThreads([entry({ thread: 't9' })])
  expect(readHistory().map((one) => one.thread)).toEqual(['t9'])
})

it('keeps an account\'s history when another account reads in the same tab', () => {
  recordReadThreads([entry({ thread: 't1' })])
  authIs(ben)
  recordReadThreads([entry({ thread: 't2' })])
  authIs(ana)
  expect(readHistory().map((one) => one.thread)).toEqual(['t1'])
  authIs(ben)
  expect(readHistory().map((one) => one.thread)).toEqual(['t2'])
})

it('keeps the two sign-ins of the same person apart, the way drafts are kept', () => {
  const github: SignedIn = { ...ana, hd: null, provider: 'github', personalGithub: true }
  recordReadThreads([entry({ thread: 't1' })])
  authIs(github)
  recordReadThreads([entry({ thread: 't2' })])
  authIs(ana)
  expect(readHistory().map((one) => one.thread)).toEqual(['t1'])
  authIs(github)
  expect(readHistory().map((one) => one.thread)).toEqual(['t2'])
})

it('reads nothing from storage that cannot be trusted', () => {
  sessionStorage.setItem('sruja:discussionHistory', 'not json')
  expect(readHistory()).toEqual([])
})

it('keeps working when the storage is full', () => {
  vi.stubGlobal('sessionStorage', { getItem: () => null, setItem: () => { throw new Error('full') } })
  expect(() => recordReadThreads([entry({})])).not.toThrow()
})

it('drops rows that hold no ids, and none of them a message text', () => {
  recordReadThreads([{ ...entry({}), words: 9 }, entry({ thread: 't2' }), { ...entry({}), text: 'private words' }] as unknown as HistoryEntry[])
  const read = readHistory()
  expect(read.map((one) => one.thread)).toEqual(['t2', 't1'])
  for (const one of read) expect(Object.keys(one).sort()).toEqual(['at', 'link', 'messages', 'thread', 'title', 'words'])
})