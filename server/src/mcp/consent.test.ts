import { describe, expect, it, vi } from 'vitest'
import { VERSION_HEADER } from '../../../src/io/shareProtocol.ts'
import type { Who } from '../http.ts'
import { digest, ownerGrant } from './oauth.ts'
import { diagram, link, redeem, signed, start, world } from '../../test/mcpWorld.ts'

/* Consent to a personal diagram, and the checks made again before each read and proposal. */

const bob = { ...signed, Authorization: 'Bearer bob' }
const admin = { ...signed, Authorization: 'Bearer admin' }
const day = 86_400_000

/** A confirmed GitHub account with a verified address, which is what a personal diagram takes. */
const personal = (uid: string): Who => ({ uid, personalGithub: true, signInProvider: 'github.com', authTime: start / 1000, email: uid + '@example.org', emailVerified: true })
const selected = { link, version: 1, createdAt: start, diagram: '1' }

function personalWorld(signIn = personal) {
  const w = world(signIn)
  const put = (version: number | undefined, extra: object = {}) => w.call('/s/' + link, { title: 'Shop', days: 30, diagram, ...extra },
    { ...signed, ...(version ? { [VERSION_HEADER]: String(version) } : {}) }, 'PUT')
  // A personal account must ask for its named-only audience on the first publish; an update sends none.
  return { ...w, publish: async () => (await put(undefined, { audience: 'personal' })).status, replace: () => put(1) }
}

const change = { title: 'Receipts', proposal: 'Queue delivery', addBlocks: [{ id: 'events', name: 'Receipts', type: 'queue' }],
  addConnections: [{ id: 'send', from: 'a', to: 'events', interaction: 'sends' }], removeConnections: ['ab'], sources: ['checkout.ts:12'] }

async function consented(w: Pick<ReturnType<typeof world>, 'begin' | 'call' | 'read'>, drafts = true, related?: object[]) {
  const { request, approve } = await w.begin()
  const token = (await redeem(w, request, (await approve({ drafts, ...(related && { related }) })).body.redirect)).body.access_token as string
  const graph = JSON.parse((await w.read(token)).body.result.content[0].text)
  return { token, propose: () => w.read(token, 'tools/call', { name: 'propose_change', arguments: { ...change, baseRevision: graph.baseRevision } }) }
}

describe('personal diagram consent', () => {
  it('lets only the owner consent, then reads and proposes against the version they saw', async () => {
    const w = personalWorld()
    expect(await w.publish()).toBe(201)
    expect((await w.choices()).body).toEqual({ links: [{ id: link, title: 'Shop' }], active: false })
    expect((await w.call('/mcp/policy', undefined, signed)).status).toBe(403)
    const view = (await w.call('/mcp/diagrams?link=' + link, undefined, signed)).body
    expect(view).toMatchObject({ version: 1, diagrams: [{ id: '0', name: 'Private' }, { id: '1', name: 'Checkout', blocks: 2 }] })
    expect(view.proposalsAllowed).toBeUndefined()
    const { request, approve } = await w.begin()
    expect((await approve({ delegated: true, drafts: true })).status).toBe(409)
    expect((await approve({ decisionKeys: ['injected'], drafts: true })).status).toBe(409)
    const issued = await redeem(w, request, (await approve({ drafts: true })).body.redirect)
    expect(issued.body.scope).toBe('diagram:read draft:create')
    const token = issued.body.access_token
    const graph = JSON.parse((await w.read(token)).body.result.content[0].text)
    expect(graph).toMatchObject({ version: 1, name: 'Checkout', baseRevision: expect.any(String) })
    expect(JSON.stringify(graph)).not.toContain('Secret')
    const created = await w.read(token, 'tools/call', { name: 'propose_change', arguments: { ...change, baseRevision: graph.baseRevision } })
    const id = created.body.result.content[0].text.split('#draft=')[1]
    expect((await w.call('/mcp/draft?id=' + id, undefined, bob)).status).toBe(404)
    expect((await w.call('/mcp/draft?id=' + id, undefined, signed)).body).toEqual({ base: diagram.diagrams[1]!.model, name: 'Checkout', version: 1, change: { ...change, baseRevision: graph.baseRevision } })
  })

  it('refuses consent from anyone but the owner, even one named as a reader', async () => {
    const w = personalWorld()
    expect(await w.publish()).toBe(201)
    const { request, approve } = await w.begin()
    const ask = (headers: Record<string, string>, extra: object = {}) => w.call('/mcp/approve', { request, ...selected, drafts: true, ...extra }, headers)
    expect((await w.call('/mcp/choices', undefined, bob)).body).toEqual({ links: [], active: false })
    expect((await w.call('/mcp/diagrams?link=' + link, undefined, bob)).status).toBe(404)
    for (const extra of [{}, { delegated: true }]) expect((await ask(bob, extra)).status).toBe(409)
    expect((await w.call('/s/' + link + '/access', { action: 'add-reader', email: 'bob@example.org' }, signed)).status).toBe(200)
    expect((await w.call('/mcp/diagrams?link=' + link, undefined, bob)).status).toBe(404)
    expect((await ask(bob, { delegated: true })).status).toBe(409)
    expect((await ask(bob)).status).toBe(409)
    expect((await approve({ drafts: true })).status).toBe(200)
  })

  it('ends the grant on every change to the personal diagram, its access or the connection', async () => {
    const actions = {
      publish: async (w: ReturnType<typeof personalWorld>) => { await w.replace() },
      reader: (w: ReturnType<typeof personalWorld>) => w.call('/s/' + link + '/access', { action: 'add-reader', email: 'bob@example.org' }, signed),
      delete: (w: ReturnType<typeof personalWorld>) => w.call('/s/' + link, undefined, signed, 'DELETE'),
      revoke: (w: ReturnType<typeof personalWorld>) => w.call('/mcp/revoke', {}, signed),
      replace: async (w: ReturnType<typeof personalWorld>) => { await (await w.begin()).approve({ drafts: true }) },
      expire: (w: ReturnType<typeof personalWorld>) => { w.advance(3600_000) },
    }
    for (const [name, act] of Object.entries(actions)) {
      const w = personalWorld()
      expect(await w.publish()).toBe(201)
      const { token, propose } = await consented(w)
      expect((await w.read(token)).status).toBe(200)
      await act(w)
      expect((await w.read(token)).status, name).toBe(401)
      expect((await propose()).status, name).toBe(401)
      expect((await w.db.collection('mcp/drafts/waiting').get()).docs, name).toHaveLength(0)
    }
  })

  it('refuses a sign-in older than the team session and caps a personal grant at one hour', async () => {
    const w = personalWorld()
    expect(await w.publish()).toBe(201)
    const { approve } = await w.begin()
    w.env.verifyFirebase = async uid => ({ ...personal(uid), authTime: start / 1000 - 8 * day })
    expect((await w.choices()).status).toBe(401)
    expect((await w.call('/mcp/diagrams?link=' + link, undefined, signed)).status).toBe(401)
    expect((await approve({ drafts: true })).status).toBe(401)
    expect((await ownerGrant(w.db, 'alice').get()).exists).toBe(false)
    w.env.verifyFirebase = async uid => personal(uid)
    expect((await approve({ drafts: true })).status).toBe(200)
    expect((await ownerGrant(w.db, 'alice').get()).data?.()).toMatchObject({ owner: 'alice', link, version: 1, until: start + 3600_000 })
  })
})

describe('proposal commit rechecks', () => {
  const draftsOf = (w: ReturnType<typeof world>) => w.db.collection('mcp/drafts/waiting').get()

  /** Holds the proposal on its read of one document, changes that document behind the hold, and lets the proposal finish. */
  async function raced(w: ReturnType<typeof world>, path: string, change: () => Promise<unknown>, related?: object[]) {
    const { token, propose } = await consented(w, true, related)
    const gate = w.db.holdReadsOf(path)
    const pending = propose()
    try {
      await vi.waitFor(() => expect(gate.asked).toBe(1))
      await change()
    } finally { gate.release() }
    const reply = await pending
    return { token, reply }
  }

  it('refuses a proposal committed after its diagram was replaced, and writes no draft', async () => {
    const w = world()
    expect((await w.publish()).status).toBe(201)
    // The publish transaction commits what the proposal is still waiting to read.
    const replaced = async () => w.db.collection('shares').doc(link).set({ ...w.db.snapshotOf('shares/' + link)!.data!, version: 2 })
    const { token, reply } = await raced(w, 'shares/' + link, replaced)
    expect(reply.body.result.isError).toBe(true)
    expect(reply.body.result.content[0].text).toContain('Read the diagram again')
    expect((await draftsOf(w)).docs).toHaveLength(0)
    expect((await w.read(token)).status).toBe(401)
  })

  it('refuses a proposal committed after the Workspace withdrew proposals, and writes no draft', async () => {
    const w = world()
    expect((await w.publish()).status).toBe(201)
    const config = (await w.call('/mcp/policy', undefined, admin)).body
    const withdrawn = () => w.call('/mcp/policy', { access: 'delegated', decisions: true, proposals: false, revision: config.revision }, admin)
    const { reply } = await raced(w, 'mcpPolicies/example.org', withdrawn)
    expect(reply.body.result.isError).toBe(true)
    expect((await draftsOf(w)).docs).toHaveLength(0)
  })

  it('refuses a proposal committed after its grant was revoked, and writes no draft', async () => {
    const w = world()
    expect((await w.publish()).status).toBe(201)
    const { reply } = await raced(w, 'shares/' + link, () => w.call('/mcp/revoke', {}, signed))
    expect(reply.body.result.isError).toBe(true)
    expect((await draftsOf(w)).docs).toHaveLength(0)
  })

  // The recheck has passed here and only the commit is held, so this fails if the recheck reads outside the transaction.
  it.each([
    ['diagram was replaced', async (w: ReturnType<typeof world>) => w.db.collection('shares').doc(link).set({ ...w.db.snapshotOf('shares/' + link)!.data!, version: 2 })],
    ['Workspace turned access off', async (w: ReturnType<typeof world>) => w.db.collection('mcpPolicies').doc('example.org').set({ ...w.db.snapshotOf('mcpPolicies/example.org')!.data!, access: 'off' })],
  ])('writes no draft when the %s between the recheck and the commit', async (_case, change) => {
    const w = world()
    expect((await w.publish()).status).toBe(201)
    const { propose } = await consented(w)
    const gate = w.db.holdCommitsOf('mcp/draftCounts/waiting/' + digest('alice:' + Math.floor(start / 3600_000)))
    const pending = propose()
    try {
      await vi.waitFor(() => expect(gate.asked).toBe(1))
      await change(w)
    } finally { gate.release() }
    expect((await pending).body.result.isError).toBe(true)
    expect((await draftsOf(w)).docs).toHaveLength(0)
  })

  describe('with a related diagram', () => {
    const other = 'link000000000002'
    const path = 'shares/' + other
    const kept = (w: ReturnType<typeof world>) => w.db.snapshotOf(path)!.data!

    /** Alice's published diagram, and Bob's, which he lets her include. */
    async function withRelated() {
      const w = world()
      expect((await w.publish()).status).toBe(201)
      expect((await w.call('/s/' + other, { title: 'Billing', days: 30, diagram }, bob, 'PUT')).status).toBe(201)
      await w.call('/s/' + other + '/listing', {}, bob, 'PUT')
      const delegation = async (enabled: boolean) => {
        const { accessRevision } = (await w.call('/mcp/diagrams?link=' + other, undefined, bob)).body
        return async () => (await w.call('/mcp/delegation', { ...selected, link: other, enabled, accessRevision }, bob)).status
      }
      expect(await (await delegation(true))()).toBe(200)
      // Prepared now, because a test holds the reads that preparing it takes.
      return { w, withdraw: await delegation(false), related: [{ ...selected, link: other, delegated: true }] }
    }
    type Related = Awaited<ReturnType<typeof withRelated>>
    const changes: [string, (setup: Related) => Promise<unknown>][] = [
      ['replaced', ({ w }) => w.db.collection('shares').doc(other).set({ ...kept(w), version: 2 })],
      ['deleted', ({ w }) => w.db.collection('shares').doc(other).delete()],
      ['no longer shared with the proposer', async ({ withdraw }) => expect(await withdraw()).toBe(200)],
    ]

    it.each(changes)('writes no draft when it was %s while the proposal was made', async (_case, change) => {
      const setup = await withRelated()
      const { reply } = await raced(setup.w, path, () => change(setup), setup.related)
      expect(reply.body.result.isError).toBe(true)
      expect(reply.body.result.content[0].text).toContain('Read the diagram again')
      expect((await draftsOf(setup.w)).docs).toHaveLength(0)
    })

    it.each(changes)('writes no draft when it was %s between the recheck and the commit', async (_case, change) => {
      const setup = await withRelated()
      const { w } = setup
      const { propose } = await consented(w, true, setup.related)
      const gate = w.db.holdCommitsOf('mcp/draftCounts/waiting/' + digest('alice:' + Math.floor(start / 3600_000)))
      const pending = propose()
      try {
        await vi.waitFor(() => expect(gate.asked).toBe(1))
        await change(setup)
      } finally { gate.release() }
      expect((await pending).body.result.isError).toBe(true)
      expect((await draftsOf(w)).docs).toHaveLength(0)
    })

    it('keeps the proposal when nothing it was granted has changed', async () => {
      const { w, related } = await withRelated()
      const { reply } = await raced(w, path, () => w.db.collection('shares').doc(other).set({ ...kept(w), note: 'Unrelated' }), related)
      expect(reply.body.result.content[0].text).toContain('#draft=')
      expect((await draftsOf(w)).docs).toHaveLength(1)
    })
  })

  it('keeps a proposal made against the diagram that is still current', async () => {
    const w = world()
    expect((await w.publish()).status).toBe(201)
    const { reply } = await raced(w, 'shares/' + link, async () => w.db.collection('shares').doc(link).set({ ...w.db.snapshotOf('shares/' + link)!.data!, note: 'Unrelated' }))
    expect(reply.body.result.isError).toBeUndefined()
    expect(reply.body.result.content[0].text).toContain('#draft=')
    expect((await draftsOf(w)).docs).toHaveLength(1)
  })
})
