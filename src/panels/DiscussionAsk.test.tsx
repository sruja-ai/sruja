import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { firebaseAuth, firebaseAuthIs } from '../io/firebaseAuth.ts'
import { DiscussionAsk } from './DiscussionAsk.tsx'
import { keepDiscussionDraft } from './discussionDrafts.ts'

const ORIGINAL = firebaseAuth()
const FIRST = '2026-12-01T00:00:00.000Z'
const draw = (linkMadeAt: string) => renderToStaticMarkup(<DiscussionAsk origin={{ share: 'link', version: 2 }} linkMadeAt={linkMadeAt} onAnswer={() => {}} onSent={() => {}} />)

beforeEach(() => {
  const kept = new Map<string, string>()
  vi.stubGlobal('sessionStorage', { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => void kept.set(key, value) })
  firebaseAuthIs({ ...ORIGINAL, current: () => ({ uid: 'ana', email: null, hd: null }) })
})
afterEach(() => {
  vi.unstubAllGlobals()
  firebaseAuthIs(ORIGINAL)
})

it('opens a question already begun, and not for a link made again since, which can have other readers', () => {
  keepDiscussionDraft(`link:new:${FIRST}`, 'Who runs this?')
  expect(draw(FIRST)).toContain('Reading version 2')
  expect(draw('2026-12-02T00:00:00.000Z')).toContain('Ask a question')
})
