import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { example } from '../mcp/example.ts'
import { refusePageStorage } from '../testing/pageStorage.ts'
import { chatKey, chatWriter, restoreChat, saveChat } from './chatSession.ts'
import { clearDrawingChats, noteDrawingAccount, onDrawingClearIncomplete, ownerOfChatKey, rememberPanel, resumePanel, takeDrawingClearIncomplete } from '../io/drawingResume.ts'

const key = chatKey('orders', 'alice')
const turn = { message: 'Draw receipts', draft: example }
const saved = { message: 'Add a worker', turns: [turn], undone: [turn] }
const empty = { message: '', turns: [], undone: [] }

let items: Map<string, string>

beforeEach(() => {
  items = new Map<string, string>()
  vi.stubGlobal('sessionStorage', {
    get length() { return items.size },
    key: (index: number) => [...items.keys()][index] ?? null,
    getItem: (name: string) => items.get(name) ?? null,
    setItem: (name: string, value: string) => items.set(name, value),
    removeItem: (name: string) => items.delete(name),
  })
  noteDrawingAccount(null)
  takeDrawingClearIncomplete()
})
afterEach(() => {
  noteDrawingAccount(null)
  takeDrawingClearIncomplete()
  vi.unstubAllGlobals()
})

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

it('retries a blocked pagehide write when the same tab returns and opens a sample', () => {
  const writer = chatWriter(key)
  const store = sessionStorage.setItem
  sessionStorage.setItem = () => { throw new Error('full') }
  writer.stage(saved)
  expect(writer.flush()).toBe(false)
  expect(writer.flush()).toBe(false)
  expect(restoreChat(key)).toEqual(empty)
  sessionStorage.setItem = store
  expect(writer.flush()).toBe(true)
  expect(restoreChat(key)).toEqual(saved)
  expect(writer.flush()).toBeUndefined()
  writer.end()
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

it('parses chat key owners safely including guest and diagram ids matching an owner string', () => {
  expect(ownerOfChatKey(chatKey('orders', 'alice example.org'))).toBe('alice example.org')
  expect(ownerOfChatKey(chatKey('alice example.org', null))).toBeNull()
  expect(ownerOfChatKey('sruja.drawing.v1.{')).toBeUndefined()
  expect(ownerOfChatKey('unrelated')).toBeUndefined()
})

it('clears all diagrams and pending writes for a departing account while preserving guest, other accounts and unrelated storage', () => {
  const aliceA = chatKey('orders', 'alice example.org')
  const aliceB = chatKey('billing', 'alice example.org')
  const aliceGithub = chatKey('orders', 'alice null github')
  const bob = chatKey('orders', 'bob example.org')
  const guest = chatKey('orders', null)
  const trickyGuest = chatKey('alice example.org', null)

  saveChat(aliceA, saved)
  saveChat(aliceB, { ...saved, message: 'Unsent B' })
  saveChat(aliceGithub, { ...saved, message: 'GitHub turn' })
  saveChat(bob, { ...saved, message: 'Bob turn' })
  saveChat(guest, { ...saved, message: 'Guest turn' })
  saveChat(trickyGuest, { ...saved, message: 'Tricky guest turn' })
  sessionStorage.setItem('unrelated-key', 'keep-me')

  noteDrawingAccount('alice example.org')
  const writer = chatWriter(aliceA)
  writer.stage({ ...saved, message: 'Pending Alice write' })

  // Ordinary sign-in from null preserves guest and other accounts.
  expect(restoreChat(guest).message).toBe('Guest turn')

  // Switching to Bob clears Alice across all diagrams and invalidates Alice's pending writer.
  noteDrawingAccount('bob example.org')
  writer.flush()
  writer.stage({ ...saved, message: 'Late Alice write' })
  writer.flush()

  expect(restoreChat(aliceA)).toEqual(empty)
  expect(restoreChat(aliceB)).toEqual(empty)
  expect(restoreChat(aliceGithub).message).toBe('GitHub turn')
  expect(restoreChat(bob).message).toBe('Bob turn')
  expect(restoreChat(guest).message).toBe('Guest turn')
  expect(restoreChat(trickyGuest).message).toBe('Tricky guest turn')
  expect(sessionStorage.getItem('unrelated-key')).toBe('keep-me')
  expect(writer.isEnded()).toBe(true)

  // Signing out clears Bob without affecting guest or Alice's GitHub chats.
  noteDrawingAccount(null)
  expect(restoreChat(bob)).toEqual(empty)
  expect(restoreChat(guest).message).toBe('Guest turn')
  expect(restoreChat(aliceGithub).message).toBe('GitHub turn')
})

it('reports clearing failure when storage throws during removal', () => {
  const aliceA = chatKey('orders', 'alice example.org')
  saveChat(aliceA, saved)
  sessionStorage.removeItem = () => { throw new Error('blocked') }
  expect(clearDrawingChats('alice example.org')).toBe(false)
  noteDrawingAccount('alice example.org')
  noteDrawingAccount(null)
  expect(takeDrawingClearIncomplete()).toBe(true)
  expect(takeDrawingClearIncomplete()).toBe(false)
})

it('notifies subscribers immediately and replays pending incomplete cleanup notices', () => {
  const aliceA = chatKey('orders', 'alice example.org')
  saveChat(aliceA, saved)
  sessionStorage.removeItem = () => { throw new Error('blocked') }

  // Pending notice queued before a listener subscribes is replayed once on subscribe.
  noteDrawingAccount('alice example.org')
  noteDrawingAccount(null)
  const replayed = vi.fn()
  const stop = onDrawingClearIncomplete(replayed)
  expect(replayed).toHaveBeenCalledOnce()

  // Live notice fires immediately while subscribed even when DrawingChat is unmounted.
  noteDrawingAccount('alice example.org')
  noteDrawingAccount(null)
  expect(replayed).toHaveBeenCalledTimes(2)
  stop()
})

it('reports incomplete cleanup when the sessionStorage getter is blocked', () => {
  const notified = vi.fn()
  const stop = onDrawingClearIncomplete(notified)
  const restore = refusePageStorage()
  try {
    expect(clearDrawingChats('alice example.org')).toBe(false)
    noteDrawingAccount('alice example.org')
    noteDrawingAccount(null)
    expect(notified).toHaveBeenCalledOnce()
  } finally {
    restore()
    stop()
  }
})

it('preserves a tracked writer across release and normal diagram switch flush', () => {
  const aliceA = chatKey('orders', 'alice example.org')
  noteDrawingAccount('alice example.org')
  const writer = chatWriter(aliceA)
  const release = writer.track()
  writer.stage({ ...saved, message: 'Switch save' })
  expect(writer.flush()).toBe(true)
  release()
  expect(restoreChat(aliceA).message).toBe('Switch save')
})
