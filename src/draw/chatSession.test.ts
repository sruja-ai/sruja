import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { example } from '../mcp/example.ts'
import { refusePageStorage } from '../testing/pageStorage.ts'
import { chatKey, chatWriter, restoreChat, saveChat } from './chatSession.ts'
import { rememberPanel, resumePanel } from '../io/drawingResume.ts'

const key = chatKey('orders', 'alice')
const turn = { message: 'Draw receipts', draft: example }
const saved = { message: 'Add a worker', turns: [turn], undone: [turn] }
const empty = { message: '', turns: [], undone: [] }

beforeEach(() => {
  const items = new Map<string, string>()
  vi.stubGlobal('sessionStorage', {
    getItem: (name: string) => items.get(name) ?? null,
    setItem: (name: string, value: string) => items.set(name, value),
    removeItem: (name: string) => items.delete(name),
  })
})
afterEach(() => vi.unstubAllGlobals())

it('separates guest, account and diagram history and clears just the ended chat', () => {
  expect(saveChat(key, saved)).toBe(true)
  expect(restoreChat(key)).toEqual(saved)
  for (const other of [chatKey('orders', null), chatKey('orders', 'bob'), chatKey('billing', 'alice')]) {
    expect(restoreChat(other)).toEqual(empty)
  }
  const other = chatKey('orders', null)
  saveChat(other, saved)
  saveChat(key)
  expect(restoreChat(key)).toEqual(empty)
  expect(restoreChat(other)).toEqual(saved)
})

it('ignores broken, excessive or invalid drafts', () => {
  for (const raw of ['{', 'null', JSON.stringify({ ...saved, turns: Array(6).fill(turn) }),
    JSON.stringify({ ...saved, undone: [{ ...turn, draft: { ...example, connections: [{ from: 'bad', to: 'worker' }] } }] })]) {
    sessionStorage.setItem(key, raw)
    expect(restoreChat(key)).toEqual(empty)
  }
})

it('does not resurrect stale content after storage fills or throw when blocked', () => {
  saveChat(key, saved)
  sessionStorage.setItem = () => { throw new Error('full') }
  expect(saveChat(key, saved)).toBe(false)
  expect(restoreChat(key)).toEqual(empty)
  const restore = refusePageStorage()
  try {
    expect(saveChat(key, saved)).toBe(false)
    expect(restoreChat(key)).toEqual(empty)
  } finally { restore() }
})

it('resumes on the same editor address even when a browser reloads by navigating', () => {
  rememberPanel('orders', 'visible')
  expect(resumePanel('billing', '')).toBeUndefined()
  expect(resumePanel('orders', '?diagram=billing')).toBeUndefined()
  expect(resumePanel('orders', '?diagram=orders&overview=home')).toBeUndefined()
  expect(resumePanel('orders', '?system=shop&diagram=orders')).toBe('visible')
  expect(resumePanel('orders', '')).toBe('visible')
  rememberPanel('orders', 'minimized')
  expect(resumePanel('orders', '')).toBe('minimized')
  rememberPanel('orders')
  expect(resumePanel('orders', '')).toBeUndefined()
})

it('flushes only the last pending edit to its original conversation', () => {
  const writer = chatWriter(key)
  writer.stage(saved)
  writer.stage({ ...saved, message: 'Newest edit' })
  expect(writer.flush()).toBe(true)
  expect(writer.flush()).toBeUndefined()
  expect(restoreChat(key).message).toBe('Newest edit')
  expect(restoreChat(chatKey('billing', 'alice'))).toEqual(empty)
})

it('cannot restore an ended chat from a pending write or late cleanup', () => {
  saveChat(key, saved)
  const writer = chatWriter(key)
  writer.stage({ ...saved, message: 'Pending' })
  expect(writer.end()).toBe(true)
  writer.flush()
  expect(restoreChat(key)).toEqual(empty)
  writer.stage(saved)
  writer.flush()
  expect(restoreChat(key)).toEqual(empty)
})
