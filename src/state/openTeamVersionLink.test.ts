import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { firebaseAuthIs, type AuthApi } from '../io/firebaseAuth.ts'
import { shareFetchIs, shareServiceIs } from '../io/share.ts'
import { followPageLinks } from '../io/startup.ts'
import type { StorageLike } from '../io/storage.ts'
import { model, node } from '../testing/fixtures.ts'
import { createDiagramsState, useDiagrams, useDiagramStorage } from './diagrams.ts'
import { createInitialState, useDiagram } from './store.ts'
import { teamOriginOf } from './teamOrigin.ts'
import { useUi } from './ui.ts'
import { useUndoStorage } from './undoKeeper.ts'

const LINK = 'teamver000000001'
const V1 = {
  version: 2,
  systems: [],
  diagrams: [{
    id: 'd-main',
    name: 'Checkout',
    model: model([{ ...node('svc1', 'service'), name: 'Orders v1' }]),
  }],
}
const V2 = {
  version: 2,
  systems: [],
  diagrams: [{
    id: 'd-main',
    name: 'Checkout',
    model: model([{ ...node('svc1', 'service'), name: 'Orders v2' }]),
  }],
}

function fakeStorage(): StorageLike {
  const entries = new Map<string, string>()
  return {
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => void entries.set(key, value),
    removeItem: (key) => void entries.delete(key),
  }
}

function auth(over: Partial<AuthApi> = {}): AuthApi {
  return {
    available: true,
    async signInWithGoogle() {
      return { uid: 'reviewer-1', email: 'rev@acme.example', hd: 'acme.example' }
    },
    async signOut() {},
    current: () => ({ uid: 'reviewer-1', email: 'rev@acme.example', hd: 'acme.example' }),
    async idToken() {
      return 'tok-reviewer'
    },
    whenChanged: () => () => {},
    ...over,
  }
}

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

describe('opening an exact version team link', () => {
  beforeEach(() => {
    const storage = fakeStorage()
    vi.stubGlobal('localStorage', storage)
    shareServiceIs('https://share.example')
    firebaseAuthIs(auth())
    useDiagramStorage(storage)
    useUndoStorage(fakeStorage())
    useDiagrams.setState(createDiagramsState(), true)
    useDiagram.setState(createInitialState(), true)
    useUi.setState({ toasts: [] })
  })

  afterEach(() => {
    shareFetchIs(fetch)
    shareServiceIs(null)
    vi.unstubAllGlobals()
  })

  it('opens version 1 after version 2 is published without fetching the latest version', async () => {
    const requested: string[] = []
    shareFetchIs(async (input) => {
      const url = String(input)
      requested.push(url)
      if (url.endsWith(`/s/${LINK}/versions/1`)) {
        return jsonResponse({ diagram: V1, version: 1, note: '', publishedAt: '2026-12-20T10:00:00.000Z', publishedBy: 'pub@acme.example', summary: '' })
      }
      if (url.endsWith(`/s/${LINK}`)) {
        return jsonResponse({ diagram: V2, version: 2, expiresAt: '2027-03-01T00:00:00.000Z', title: 'Checkout' })
      }
      return jsonResponse({ error: 'none' }, 404)
    })

    const takeOut = vi.fn()
    const result = await followPageLinks({ hash: `#s=${LINK}&v=1`, search: '' }, takeOut)

    expect(result).toEqual({ talk: false, opened: true })
    expect(requested).toEqual([`https://share.example/s/${LINK}/versions/1`])
    expect(useDiagrams.getState().name).toBe('Checkout (version 1)')
    expect(useDiagram.getState().model.nodes.map((one) => one.name)).toEqual(['Orders v1'])
    expect(teamOriginOf(useDiagrams.getState().id)).toEqual({ share: LINK, version: 1 })
    expect(takeOut).toHaveBeenCalledWith('', false)
  })

  it('never substitutes the latest version when the requested version is missing or the link has expired', async () => {
    const requested: string[] = []
    shareFetchIs(async (input) => {
      const url = String(input)
      requested.push(url)
      if (url.endsWith(`/s/${LINK}/versions/1`)) return jsonResponse({ error: 'none' }, 404)
      if (url.endsWith(`/s/${LINK}`)) {
        return jsonResponse({ diagram: V2, version: 2, expiresAt: '2027-03-01T00:00:00.000Z', title: 'Checkout' })
      }
      return jsonResponse({ error: 'none' }, 404)
    })

    const beforeId = useDiagrams.getState().id
    const takeOut = vi.fn()
    const result = await followPageLinks({ hash: `#s=${LINK}&v=1`, search: '' }, takeOut)

    expect(result).toEqual({ talk: false, opened: false })
    expect(requested).toEqual([`https://share.example/s/${LINK}/versions/1`])
    expect(useDiagrams.getState().id).toBe(beforeId)
    expect(takeOut).not.toHaveBeenCalled()
    expect(useUi.getState().toasts.map((one) => one.message).join(' ')).toContain('expired or been stopped')
  })

  it('keeps the exact version link in the address when access is denied or sign-in is missing', async () => {
    const beforeId = useDiagrams.getState().id
    const takeOut = vi.fn()

    shareFetchIs(async () => jsonResponse({ error: 'restricted' }, 403))
    await followPageLinks({ hash: `#s=${LINK}&v=1`, search: '' }, takeOut)
    expect(useDiagrams.getState().id).toBe(beforeId)
    expect(takeOut).not.toHaveBeenCalled()
    expect(useUi.getState().toasts.map((one) => one.message).join(' ')).toContain('add you as a reader')

    useUi.setState({ toasts: [] })
    firebaseAuthIs(auth({ current: () => null, idToken: async () => null }))
    await followPageLinks({ hash: `#s=${LINK}&v=1`, search: '' }, takeOut)
    expect(takeOut).not.toHaveBeenCalled()
    expect(useUi.getState().toasts.map((one) => one.message).join(' ')).toContain('Sign in to open this team link')
  })
})
