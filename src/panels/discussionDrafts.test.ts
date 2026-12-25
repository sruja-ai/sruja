import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { firebaseAuth, firebaseAuthIs } from '../io/firebaseAuth.ts'
import { discussionDraft, keepDiscussionDraft } from './discussionDrafts.ts'

const ORIGINAL = firebaseAuth()
const signIn = (uid: string | null) => firebaseAuthIs({ ...ORIGINAL, current: () => uid === null ? null : { uid, email: null, hd: null } })
let kept: Map<string, string>

beforeEach(() => {
  kept = new Map()
  vi.stubGlobal('sessionStorage', { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => void kept.set(key, value) })
  signIn('ana')
})
afterEach(() => {
  vi.unstubAllGlobals()
  firebaseAuthIs(ORIGINAL)
})

it('keeps each draft in its place until it is emptied', () => {
  keepDiscussionDraft('link:one', 'First')
  keepDiscussionDraft('link:two', 'Second')
  keepDiscussionDraft('link:one', '')
  expect([discussionDraft('link:one'), discussionDraft('link:two')]).toEqual(['', 'Second'])
})

it('shows a draft to the account that wrote it only, and drops it when another account writes', () => {
  keepDiscussionDraft('link:one', 'For Ana')
  signIn('ben')
  expect(discussionDraft('link:one')).toBe('')
  keepDiscussionDraft('link:two', 'For Ben')
  expect([...kept.values()].join()).not.toContain('For Ana')
  signIn(null)
  keepDiscussionDraft('link:two', 'Nobody')
  expect(discussionDraft('link:two')).toBe('')
  signIn('ben')
  expect(discussionDraft('link:two')).toBe('For Ben')
})

it('has no draft where the storage is damaged, full or closed', () => {
  kept.set('sruja:discussionDrafts', '{')
  expect(discussionDraft('link:one')).toBe('')
  vi.stubGlobal('sessionStorage', { getItem: () => null, setItem: () => { throw new Error('full') } })
  expect(() => keepDiscussionDraft('link:one', 'Text')).not.toThrow()
})
