import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { firebaseAuthIs, type AuthApi } from '../io/firebaseAuth.ts'
import { shareFetchIs, shareServiceIs } from '../io/share.ts'
import { encryptShare } from '../io/shareCrypto.ts'
import { followPageLinks } from '../io/startup.ts'
import type { StorageLike } from '../io/storage.ts'
import { model, node } from '../testing/fixtures.ts'
import { createDiagramsState, useDiagrams, useDiagramStorage } from './diagrams.ts'
import { createInitialState, useDiagram } from './store.ts'
import { teamOriginOf } from './teamOrigin.ts'
import { useUi } from './ui.ts'
import { useUndoStorage } from './undoKeeper.ts'

const LINK = 'teamver000000001'
const MADE_A = '2026-12-20T10:00:00.000Z'
const MADE_B = '2026-12-21T10:00:00.000Z'
const MADE_A_ENC = encodeURIComponent(MADE_A)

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
    signInWithGithub: async () => null,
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
        return jsonResponse({ diagram: V1, version: 1, linkMadeAt: MADE_A, note: '', publishedAt: MADE_A, publishedBy: 'pub@acme.example', summary: '' })
      }
      if (url.endsWith(`/s/${LINK}`)) {
        return jsonResponse({ diagram: V2, version: 2, expiresAt: '2027-03-01T00:00:00.000Z', title: 'Checkout' })
      }
      return jsonResponse({ error: 'none' }, 404)
    })

    const takeOut = vi.fn()
    const result = await followPageLinks({ hash: `#s=${LINK}&v=1&m=${MADE_A_ENC}`, search: '' }, takeOut)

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

    const before = { id: useDiagrams.getState().id, name: useDiagrams.getState().name, nodes: useDiagram.getState().model.nodes }
    const takeOut = vi.fn()
    const result = await followPageLinks({ hash: `#s=${LINK}&v=1&m=${MADE_A_ENC}`, search: '' }, takeOut)

    expect(result).toEqual({ talk: false, opened: false })
    expect(requested).toEqual([`https://share.example/s/${LINK}/versions/1`])
    expect({ id: useDiagrams.getState().id, name: useDiagrams.getState().name, nodes: useDiagram.getState().model.nodes }).toEqual(before)
    expect(takeOut).not.toHaveBeenCalled()
    expect(useUi.getState().toasts.map((one) => one.message).join(' ')).toContain('expired or been stopped')
  })

  it('refuses to import version 1 of a replacement link created later under the same id and leaves local work intact', async () => {
    shareFetchIs(async (input) => {
      const url = String(input)
      if (url.endsWith(`/s/${LINK}/versions/1`)) {
        return jsonResponse({ diagram: V2, version: 1, linkMadeAt: MADE_B, note: '', publishedAt: MADE_B, publishedBy: 'pub@acme.example', summary: '' })
      }
      return jsonResponse({ error: 'none' }, 404)
    })

    const before = { id: useDiagrams.getState().id, name: useDiagrams.getState().name, nodes: useDiagram.getState().model.nodes }
    const takeOut = vi.fn()
    const result = await followPageLinks({ hash: `#s=${LINK}&v=1&m=${MADE_A_ENC}`, search: '' }, takeOut)

    expect(result).toEqual({ talk: false, opened: false })
    expect({ id: useDiagrams.getState().id, name: useDiagrams.getState().name, nodes: useDiagram.getState().model.nodes }).toEqual(before)
    expect(takeOut).not.toHaveBeenCalled()
    expect(useUi.getState().toasts.map((one) => one.message).join(' ')).toContain('different shared diagram')
  })

  it('fails closed when the version response omits linkMadeAt or reports another version number', async () => {
    const before = { id: useDiagrams.getState().id, name: useDiagrams.getState().name, nodes: useDiagram.getState().model.nodes }
    const takeOut = vi.fn()

    shareFetchIs(async () => jsonResponse({ diagram: V1, version: 1, note: '', publishedAt: MADE_A, publishedBy: 'pub@acme.example', summary: '' }))
    expect(await followPageLinks({ hash: `#s=${LINK}&v=1&m=${MADE_A_ENC}`, search: '' }, takeOut)).toEqual({ talk: false, opened: false })
    expect(useUi.getState().toasts.map((one) => one.message).join(' ')).toContain('could not be confirmed')

    useUi.setState({ toasts: [] })
    shareFetchIs(async () => jsonResponse({ diagram: V2, version: 2, linkMadeAt: MADE_A, note: '', publishedAt: MADE_A, publishedBy: 'pub@acme.example', summary: '' }))
    expect(await followPageLinks({ hash: `#s=${LINK}&v=1&m=${MADE_A_ENC}`, search: '' }, takeOut)).toEqual({ talk: false, opened: false })

    expect({ id: useDiagrams.getState().id, name: useDiagrams.getState().name, nodes: useDiagram.getState().model.nodes }).toEqual(before)
    expect(takeOut).not.toHaveBeenCalled()
  })

  it('refuses unpinned or malformed version pins without fetching or changing local work', async () => {
    const requested: string[] = []
    shareFetchIs(async (input) => {
      requested.push(String(input))
      return jsonResponse({ diagram: V2, version: 2, expiresAt: '2027-03-01T00:00:00.000Z', title: 'Checkout' })
    })
    const before = { id: useDiagrams.getState().id, name: useDiagrams.getState().name, nodes: useDiagram.getState().model.nodes }
    const takeOut = vi.fn()

    expect(await followPageLinks({ hash: `#s=${LINK}&v=1`, search: '' }, takeOut)).toEqual({ talk: false, opened: false })
    expect(await followPageLinks({ hash: `#s=${LINK}&v=1&m=bad`, search: '' }, takeOut)).toEqual({ talk: false, opened: false })
    expect(await followPageLinks({ hash: `#s=${LINK}&m=${MADE_A_ENC}`, search: '' }, takeOut)).toEqual({ talk: false, opened: false })

    await useDiagrams.getState().openShared({ id: LINK, key: null, version: 1 }, takeOut)
    await useDiagrams.getState().openShared({ id: LINK, key: null, version: 1, linkMadeAt: 'not-iso' }, takeOut)

    expect(requested).toEqual([])
    expect({ id: useDiagrams.getState().id, name: useDiagrams.getState().name, nodes: useDiagram.getState().model.nodes }).toEqual(before)
    expect(takeOut).not.toHaveBeenCalled()
  })

  it('keeps ordinary unversioned team links and sealed links working', async () => {
    shareFetchIs(async (input) => {
      const url = String(input)
      if (url.endsWith(`/s/${LINK}`)) {
        return jsonResponse({ diagram: V2, version: 2, expiresAt: '2027-03-01T00:00:00.000Z', title: 'Checkout' })
      }
      return jsonResponse({ error: 'none' }, 404)
    })

    const takeOut = vi.fn()
    const teamResult = await followPageLinks({ hash: `#s=${LINK}`, search: '' }, takeOut)
    expect(teamResult).toEqual({ talk: false, opened: true })
    expect(useDiagram.getState().model.nodes.map((one) => one.name)).toEqual(['Orders v2'])
    expect(takeOut).toHaveBeenCalledWith('', false)

    const sealedId = 'sealedlink000001'
    const sealed = await encryptShare(new TextEncoder().encode(JSON.stringify(V1)))
    shareFetchIs(async (input) => {
      if (String(input).endsWith(`/s/${sealedId}`)) return new Response(sealed.bytes, { status: 200 })
      return jsonResponse({ error: 'none' }, 404)
    })

    const takeOutSealed = vi.fn()
    const sealedResult = await followPageLinks({ hash: `#s=${sealedId}&k=${sealed.key}`, search: '' }, takeOutSealed)
    expect(sealedResult).toEqual({ talk: false, opened: true })
    expect(useDiagram.getState().model.nodes.map((one) => one.name)).toEqual(['Orders v1'])
    expect(takeOutSealed).toHaveBeenCalledWith('', false)
  })

  it('keeps the exact version link in the address when access is denied or sign-in is missing', async () => {
    const beforeId = useDiagrams.getState().id
    const takeOut = vi.fn()

    shareFetchIs(async () => jsonResponse({ error: 'restricted' }, 403))
    await followPageLinks({ hash: `#s=${LINK}&v=1&m=${MADE_A_ENC}`, search: '' }, takeOut)
    expect(useDiagrams.getState().id).toBe(beforeId)
    expect(takeOut).not.toHaveBeenCalled()
    expect(useUi.getState().toasts.map((one) => one.message).join(' ')).toContain('add you as a reader')

    useUi.setState({ toasts: [] })
    firebaseAuthIs(auth({ current: () => null, idToken: async () => null }))
    await followPageLinks({ hash: `#s=${LINK}&v=1&m=${MADE_A_ENC}`, search: '' }, takeOut)
    expect(takeOut).not.toHaveBeenCalled()
    expect(useUi.getState().toasts.map((one) => one.message).join(' ')).toContain('Sign in to open this team link')
  })
})
