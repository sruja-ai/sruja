import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { firebaseAuthIs, type AuthApi } from '../io/firebaseAuth.ts'
import { shareFetchIs, shareServiceIs } from '../io/share.ts'
import { encryptShare } from '../io/shareCrypto.ts'
import { followPageLinks } from '../io/startup.ts'
import type { StorageLike } from '../io/storage.ts'
import { mergeFindings, presentationKey, runRules } from '../rules/engine.ts'
import { edge, model, node } from '../testing/fixtures.ts'
import { createDiagramsState, useDiagrams, useDiagramStorage } from './diagrams.ts'
import { createInitialState, useDiagram } from './store.ts'
import { originMadeAtOf } from './teamLinks.ts'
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
    useUi.getState().setVersionReview(false)
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })

  it.each([
    ['1', '&review=chat', MADE_A, true],
    ['0', '&review=chat', MADE_A, false],
    ['1', '', MADE_A, false],
    ['1', '&review=chat&review=chat', MADE_A, false],
    ['1', '&review=chat', MADE_B, false],
    ['1', '&review=chat', null, false],
  ] as const)('shows the requested review only after authorized import (%s, %s, %s)', async (flag, suffix, made, shown) => {
    vi.stubEnv('VITE_VERSION_REVIEW', flag)
    shareFetchIs(async () => made ? jsonResponse({ diagram: V1, version: 1, linkMadeAt: made, note: '', publishedAt: made, publishedBy: 'pub@acme.example', summary: '' }) : jsonResponse({ error: 'none' }, 404))
    await followPageLinks({ hash: `#s=${LINK}&v=1&m=${MADE_A_ENC}${suffix}`, search: '' }, vi.fn())
    expect(useUi.getState().versionReview).toBe(shown)
    expect(useUi.getState().reviewTarget).toEqual(shown ? { share: LINK, version: 1, linkMadeAt: MADE_A, id: useDiagrams.getState().id } : null)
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
      if (url.endsWith(`/s/${LINK}?view=portfolio`)) {
        return jsonResponse({ diagram: V2, version: 2, linkMadeAt: MADE_A, expiresAt: '2027-03-01T00:00:00.000Z', title: 'Checkout' })
      }
      return jsonResponse({ error: 'none' }, 404)
    })

    const takeOut = vi.fn()
    const teamResult = await followPageLinks({ hash: `#s=${LINK}`, search: '' }, takeOut)
    expect(originMadeAtOf(useDiagrams.getState().id)).toBe(MADE_A)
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

  /** A link to one finding of a version: `&r=<rule>&t=<target>` after the pin, with `&d=` naming the diagram in the file. */
  describe('a link to one finding of an exact version', () => {
    const ORDERS = model([{ ...node('svc1', 'service'), name: 'Orders' }, { ...node('db1', 'database'), name: 'Ledger' }], [edge('svc1', 'db1', {}, 'svc1->db1')])
    const VERSION = {
      version: 2,
      systems: [],
      diagrams: [
        { id: 'd-main', name: 'Checkout', model: ORDERS },
        { id: 'd-leaf', name: 'Leaf', model: model([{ ...node('leaf1', 'service'), name: 'Leaf' }, node('db2', 'database')], [edge('leaf1', 'db2', {}, 'leaf1->db2')]) },
      ],
    }
    /** The card on screen asking `rule` about `target` in the open diagram, by its key. */
    const cardAsking = (rule: string, target: string) =>
      presentationKey(mergeFindings(runRules(useDiagram.getState().model, useDiagram.getState().packs, { includeDismissed: true })).find((card) => card.findings.some((f) => f.ruleId === rule && f.targetId === target))!)
    const versionAt = (diagram: unknown, n = 1) => jsonResponse({ diagram, version: n, linkMadeAt: MADE_A, note: '', publishedAt: MADE_A, publishedBy: 'pub@acme.example', summary: '' })
    const finding = (rule: string, target: string, diagram = 'd-main') => `#s=${LINK}&v=1&m=${MADE_A_ENC}&d=${diagram}&r=${rule}&t=${target}`

    beforeEach(() => {
      shareFetchIs(async (input) => (String(input).endsWith(`/s/${LINK}/versions/1`) ? versionAt(VERSION) : jsonResponse({ error: 'none' }, 404)))
      useUi.setState({ reviewReturn: null, reviewFocus: null, reviewOpen: [], reviewScope: 'system', reviewDeploymentOpen: false, panelOpen: false, selected: { nodes: [], edges: [] } })
    })

    it('opens the version with its target selected, the review open, and the review landing on the card that asks it', async () => {
      const takeOut = vi.fn()
      expect(await followPageLinks({ hash: finding('core-single-instance-service', 'svc1'), search: '' }, takeOut)).toEqual({ talk: false, opened: true })
      expect(takeOut).toHaveBeenCalledWith('', false)
      expect(useDiagrams.getState().name).toBe('Checkout (version 1)')
      const key = cardAsking('core-single-instance-service', 'svc1')
      expect(useUi.getState()).toMatchObject({
        tab: 'review',
        panelOpen: true,
        reviewScope: 'diagram',
        selected: { nodes: ['svc1'], edges: [] },
        reviewOpen: [key],
        reviewReturn: { key, followed: { key: 'core-single-instance-service:svc1', about: 'Orders' }, order: [] },
        reviewFocus: { target: 'svc1', keys: [key], byKeys: false },
      })
      expect(useUi.getState().toasts.filter((one) => one.tone !== 'success')).toEqual([])
    })

    it('selects a connection the finding is about the same way', async () => {
      await followPageLinks({ hash: finding('core-no-timeout', 'svc1->db1'), search: '' }, vi.fn())
      expect(useUi.getState().selected).toEqual({ nodes: [], edges: ['svc1->db1'] })
      expect(useUi.getState().reviewReturn?.followed.about).toBe('Orders → Ledger')
      expect(cardAsking('core-no-timeout', 'svc1->db1')).toBe(useUi.getState().reviewReturn?.key)
    })

    it('lands in the diagram the finding is in, by the id it has in the file, which is not the one the copy was given', async () => {
      await followPageLinks({ hash: finding('core-single-instance-service', 'leaf1', 'd-leaf'), search: '' }, vi.fn())
      expect(useDiagrams.getState().name).toBe('Leaf')
      expect(useDiagrams.getState().id).not.toBe('d-leaf')
      expect(useUi.getState().selected).toEqual({ nodes: ['leaf1'], edges: [] })
      expect(useUi.getState().reviewReturn?.followed.key).toBe('core-single-instance-service:leaf1')
    })

    it('says so and selects the target where the version does not ask that question, and opens the review on nothing else', async () => {
      await followPageLinks({ hash: finding('core-no-timeout', 'svc1'), search: '' }, vi.fn())
      expect(useUi.getState()).toMatchObject({ tab: 'review', panelOpen: true, selected: { nodes: ['svc1'], edges: [] }, reviewReturn: null })
      expect(useUi.getState().toasts.filter((one) => one.tone !== 'success').map((one) => one.message)).toEqual(['Version 1 does not ask that question. The block it was about is selected.'])
    })

    it('says so where neither the question nor what it was about is in the version', async () => {
      await followPageLinks({ hash: finding('core-single-instance-service', 'gone'), search: '' }, vi.fn())
      expect(useUi.getState()).toMatchObject({ tab: 'review', panelOpen: true, selected: { nodes: [], edges: [] }, reviewReturn: null })
      expect(useUi.getState().toasts.filter((one) => one.tone !== 'success').map((one) => one.message)).toEqual(['Version 1 does not ask that question, and the block or connection it was about is not in it either.'])
    })

    it('lands on a question the version put aside, where its card stands', async () => {
      shareFetchIs(async () => versionAt({ ...VERSION, diagrams: [{ ...VERSION.diagrams[0]!, model: { ...ORDERS, dismissed: ['core-single-instance-service:svc1'] } }, VERSION.diagrams[1]!] }))
      await followPageLinks({ hash: finding('core-single-instance-service', 'svc1'), search: '' }, vi.fn())
      expect(useUi.getState().reviewReturn?.followed.key).toBe('core-single-instance-service:svc1')
      expect(useUi.getState().reviewReturn?.key).toBe(cardAsking('core-single-instance-service', 'svc1'))
      expect(useUi.getState().toasts.filter((one) => one.tone !== 'success')).toEqual([])
    })

    it('opens the version and says the diagram is not in it, landing on nothing', async () => {
      await followPageLinks({ hash: finding('core-single-instance-service', 'svc1', 'd-missing'), search: '' }, vi.fn())
      expect(useDiagrams.getState().name).toBe('Checkout (version 1)')
      expect(useUi.getState().reviewReturn).toBeNull()
      expect(useUi.getState().selected).toEqual({ nodes: [], edges: [] })
      expect(useUi.getState().toasts.filter((one) => one.tone !== 'success').map((one) => one.message)).toEqual(['That diagram is not in the version the link opened, so its question cannot be shown.'])
    })

    it('opens the version, and says so, where the finding the link names cannot be read', async () => {
      for (const hash of [`#s=${LINK}&v=1&m=${MADE_A_ENC}&r=core-single-instance-service`, `#s=${LINK}&v=1&m=${MADE_A_ENC}&d=d-main&t=svc1&t=db1`]) {
        useUi.setState({ toasts: [] })
        expect(await followPageLinks({ hash, search: '' }, vi.fn())).toEqual({ talk: false, opened: true })
        expect(useDiagrams.getState().name).toMatch(/^Checkout \(version 1\)/)
        expect(useUi.getState().reviewReturn).toBeNull()
        expect(useUi.getState().toasts.filter((one) => one.tone !== 'success').map((one) => one.message)).toEqual(['The link names a question that could not be read, so the version is shown without it.'])
      }
    })

    it('lands on nothing, and says nothing of a finding, for an old link: a version alone, or one naming a diagram and a block', async () => {
      await followPageLinks({ hash: `#s=${LINK}&v=1&m=${MADE_A_ENC}`, search: '' }, vi.fn())
      expect(useUi.getState().reviewReturn).toBeNull()
      expect(useUi.getState().toasts.filter((one) => one.tone !== 'success')).toEqual([])
      await followPageLinks({ hash: `#s=${LINK}&v=1&m=${MADE_A_ENC}&d=d-leaf&b=db2`, search: '' }, vi.fn())
      expect(useDiagrams.getState().name).toMatch(/^Leaf/)
      expect(useUi.getState().selected).toEqual({ nodes: ['db2'], edges: [] })
      expect(useUi.getState().reviewReturn).toBeNull()
      expect(useUi.getState().toasts.filter((one) => one.tone !== 'success')).toEqual([])
    })

    it('never reaches a diagram this browser kept before, though the link names its id and it asks the same question', async () => {
      // A diagram of this browser's own, with the block and the question the link names: its id is not one the version has.
      await useDiagrams.getState().importModel(ORDERS, 'Mine')
      const mine = useDiagrams.getState().id
      expect(mine).not.toBe('d-main')
      expect(cardAsking('core-single-instance-service', 'svc1')).toBeTruthy()
      expect(await followPageLinks({ hash: finding('core-single-instance-service', 'svc1', mine), search: '' }, vi.fn())).toEqual({ talk: false, opened: true })
      // The version opened, as itself, and only its own diagrams are where the link may land.
      expect(useDiagrams.getState().name).toMatch(/^Checkout \(version 1\)/)
      expect(useDiagrams.getState().id).not.toBe(mine)
      expect(useUi.getState().reviewReturn).toBeNull()
      expect(useUi.getState().selected).toEqual({ nodes: [], edges: [] })
      expect(useUi.getState().toasts.filter((one) => one.tone !== 'success').map((one) => one.message)).toEqual(['That diagram is not in the version the link opened, so its question cannot be shown.'])
    })

    it('never reaches a copy of an earlier opening, though the link names a diagram that an earlier version had', async () => {
      await followPageLinks({ hash: `#s=${LINK}&v=1&m=${MADE_A_ENC}`, search: '' }, vi.fn())
      const kept = useDiagrams.getState().listing.length
      // Version 2 holds one diagram; the leaf left it. A link to version 2 naming the leaf reaches nothing, though version 1's copy is still here.
      shareFetchIs(async (input) => (String(input).endsWith(`/s/${LINK}/versions/2`) ? versionAt({ ...VERSION, diagrams: [VERSION.diagrams[0]!] }, 2) : jsonResponse({ error: 'none' }, 404)))
      expect(await followPageLinks({ hash: `#s=${LINK}&v=2&m=${MADE_A_ENC}&d=d-leaf&r=core-single-instance-service&t=leaf1`, search: '' }, vi.fn())).toEqual({ talk: false, opened: true })
      expect(useDiagrams.getState().name).toMatch(/^Checkout \(version 2\)/)
      expect(useDiagrams.getState().listing.length).toBe(kept + 1)
      expect(useUi.getState().reviewReturn).toBeNull()
      expect(useUi.getState().selected).toEqual({ nodes: [], edges: [] })
      expect(useUi.getState().toasts.filter((one) => one.tone !== 'success').map((one) => one.message)).toEqual(['That diagram is not in the version the link opened, so its question cannot be shown.'])
    })

    const GOOGLE = { uid: 'reviewer-1', email: 'rev@acme.example', hd: 'acme.example' }
    const GITHUB = { ...GOOGLE, provider: 'github' as const }
    /** Nobody signed in, whose sign-in with Google `signIn` completes as: a person, or null where the window was closed. */
    const signedOut = (signIn: () => Promise<typeof GOOGLE | null>) =>
      auth({ current: () => null, idToken: async () => null, signInWithGoogle: signIn })
    /** The toast that asks for a sign-in, and its action, where one stands. */
    const signInToast = () => {
      const toast = useUi.getState().toasts.find((one) => one.action !== undefined && /^Sign in/.test(one.action.label))
      if (!toast?.action) throw new Error(`No toast asks for a sign-in: ${JSON.stringify(useUi.getState().toasts.map((one) => one.message))}`)
      return toast
    }

    it('lands on the finding once the sign-in its toast asked for completes, among the diagrams that opening made', async () => {
      firebaseAuthIs(signedOut(async () => {
        firebaseAuthIs(auth())
        return GOOGLE
      }))
      const takeOut = vi.fn()
      expect(await followPageLinks({ hash: finding('core-single-instance-service', 'svc1'), search: '' }, takeOut)).toEqual({ talk: false, opened: false })
      expect(takeOut).not.toHaveBeenCalled()
      expect(useUi.getState().toasts.map((one) => one.message)).toEqual(['Sign in to open this team link.'])

      signInToast().action!.run()
      await vi.waitFor(() => expect(useUi.getState().reviewReturn?.followed.key).toBe('core-single-instance-service:svc1'))

      expect(useDiagrams.getState().name).toBe('Checkout (version 1)')
      expect(takeOut).toHaveBeenCalledWith('', false)
      expect(useUi.getState()).toMatchObject({ tab: 'review', panelOpen: true, reviewScope: 'diagram', selected: { nodes: ['svc1'], edges: [] } })
      expect(useUi.getState().reviewReturn?.key).toBe(cardAsking('core-single-instance-service', 'svc1'))
      expect(originMadeAtOf(useDiagrams.getState().id)).toBe(MADE_A)
    })

    it('lands on nothing, and the link stays, where the sign-in is given up', async () => {
      firebaseAuthIs(signedOut(async () => null))
      const takeOut = vi.fn()
      await followPageLinks({ hash: finding('core-single-instance-service', 'svc1'), search: '' }, takeOut)
      signInToast().action!.run()
      for (let turn = 0; turn < 10; turn++) await Promise.resolve()

      // The toast stands again, so the sign-in can be tried again; nothing opened and nothing landed.
      expect(useUi.getState().toasts.map((one) => one.message)).toEqual(['Sign in to open this team link.'])
      expect(useDiagrams.getState().name).not.toBe('Checkout (version 1)')
      expect(takeOut).not.toHaveBeenCalled()
      expect(useUi.getState().reviewReturn).toBeNull()
    })

    it('lands on nothing where the service refuses once the person is signed in', async () => {
      shareFetchIs(async () => jsonResponse({ error: 'restricted' }, 403))
      firebaseAuthIs(signedOut(async () => {
        firebaseAuthIs(auth())
        return GOOGLE
      }))
      const takeOut = vi.fn()
      await followPageLinks({ hash: finding('core-single-instance-service', 'svc1'), search: '' }, takeOut)
      signInToast().action!.run()
      await vi.waitFor(() => expect(useUi.getState().toasts.map((one) => one.message)).toContain('Ask the owner to add you as a reader of this team link.'))

      expect(useDiagrams.getState().name).not.toBe('Checkout (version 1)')
      expect(takeOut).not.toHaveBeenCalled()
      expect(useUi.getState().reviewReturn).toBeNull()
    })

    it('lands on the finding after a GitHub account is asked to sign in with Google instead', async () => {
      shareFetchIs(async (_input, init) => (init?.headers instanceof Headers ? init.headers.get('Authorization') : (init?.headers as Record<string, string> | undefined)?.Authorization) === 'Bearer tok-github' ? jsonResponse({ error: 'team' }, 403) : versionAt(VERSION))
      firebaseAuthIs(auth({ ...auth(), current: () => GITHUB, idToken: async () => 'tok-github', signInWithGoogle: async () => {
        firebaseAuthIs(auth())
        return GOOGLE
      } }))
      const takeOut = vi.fn()
      expect(await followPageLinks({ hash: finding('core-single-instance-service', 'svc1'), search: '' }, takeOut)).toEqual({ talk: false, opened: false })
      expect(useUi.getState().toasts.map((one) => one.message)).toEqual([expect.stringContaining('Sign in with Google instead')])

      signInToast().action!.run()
      await vi.waitFor(() => expect(useUi.getState().reviewReturn?.followed.key).toBe('core-single-instance-service:svc1'))

      expect(useDiagrams.getState().name).toBe('Checkout (version 1)')
      expect(takeOut).toHaveBeenCalledWith('', false)
      expect(useUi.getState().selected).toEqual({ nodes: ['svc1'], edges: [] })
    })

    it('lands on nothing where the version did not open', async () => {
      shareFetchIs(async () => jsonResponse({ error: 'restricted' }, 403))
      await followPageLinks({ hash: finding('core-single-instance-service', 'svc1'), search: '' }, vi.fn())
      expect(useUi.getState().reviewReturn).toBeNull()
      expect(useUi.getState().reviewFocus).toBeNull()
      expect(useUi.getState().toasts.filter((one) => one.tone !== 'success').map((one) => one.message)).toEqual(['Ask the owner to add you as a reader of this team link.'])
    })
  })
})
