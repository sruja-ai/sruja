import { describe, expect, it } from 'vitest'
import { BOT, DAY, readyToNotify, TENANT, teamsWorld } from '../../test/teamsWorld.ts'
import { createBotConnectorTransport } from '../teamsReviewTransport.ts'

const refused = (status: number, error: string) => ({ status, body: { error } })
type World = Awaited<ReturnType<typeof readyToNotify>>

/** Runs `change` after the notice is claimed and before the card is sent. */
const whileSending = (w: World, change: () => Promise<unknown>) => {
  const open = w.transport.createPersonalConversation
  w.transport.createPersonalConversation = async () => {
    w.transport.createPersonalConversation = open
    await change()
    return { ok: true, conversationId: 'conversation' }
  }
}

describe('who can be told', () => {
  it.each(['named', 'workspace', 'personal'] as const)('tells a linked reviewer of a %s link once', async (audience) => {
    const w = await readyToNotify(audience)
    expect(await w.notify('ben')).toEqual({ status: 200, body: { state: 'sent' } })
    expect(await w.notify('ben')).toEqual({ status: 200, body: { state: 'sent', duplicate: true } })
    expect(w.posts).toHaveLength(1)
  })

  it('tells the owner about a version someone else published', async () => {
    const w = await readyToNotify()
    await w.access('ana', { action: 'invite', email: 'ben@example.org' })
    await w.access('ben', { action: 'accept-invitation' })
    expect((await w.publish('ben', 1)).status).toBe(200)
    await w.askReview(['ana'], 2, 'ben')
    expect(await w.notify('ana', 2, 'ben')).toMatchObject({ status: 200, body: { state: 'sent' } })
  })

  it('refuses a sender who may not publish, a stranger, an old version and an unlinked reviewer', async () => {
    const w = await readyToNotify()
    await w.addReader('cat')
    expect(await w.notify('ben', 1, 'cat')).toEqual(refused(403, 'word'))
    expect(await w.notify('cat')).toEqual(refused(409, 'assignment-stale'))
    expect(await w.notify('ben', 7)).toEqual(refused(409, 'none'))
    expect((await w.teams('ana', { action: 'notify', linkMadeAt: '2020-01-01T00:00:00.000Z', version: 1, reviewer: 'ben@example.org' })).status).toBe(409)
    await w.teams('ben', { action: 'unbind' })
    expect(await w.notify('ben')).toEqual(refused(409, 'teams-unmapped'))
    expect(w.posts).toEqual([])
  })

  it('sends nothing while two accounts claim the address', async () => {
    const w = await readyToNotify('workspace')
    w.emails.dan = 'ben@example.org'
    await w.bind('dan')
    expect(await w.notify('ben')).toEqual(refused(409, 'teams-unmapped'))
    await w.teams('dan', { action: 'unbind' })
    expect(await w.notify('ben')).toMatchObject({ body: { state: 'sent' } })
    expect(w.posts).toHaveLength(1)
  })
})

describe('changes while a card is on its way', () => {
  it('refuses a binding after its verified Sruja address changes', async () => {
    const w = await readyToNotify('workspace')
    w.emails.ben = 'renamed@example.org'
    expect(await w.notify('ben')).toEqual(refused(409, 'teams-unmapped'))
    expect(w.posts).toEqual([])
  })

  it('rechecks the verified Sruja address after claiming the notice', async () => {
    const w = await readyToNotify('workspace')
    whileSending(w, async () => { w.emails.ben = 'renamed@example.org' })
    expect(await w.notify('ben')).toEqual(refused(409, 'teams-unmapped'))
    expect(w.posts).toEqual([])
  })

  it('refuses teams-unmapped when Entra stops mapping the reviewer during conversation setup, and sends once restored', async () => {
    const w = await readyToNotify()
    const lookup = w.transport.lookupUser
    whileSending(w, async () => {
      w.transport.lookupUser = async () => ({ ok: false, reason: 'unmapped' })
    })
    expect(await w.notify('ben')).toEqual(refused(409, 'teams-unmapped'))
    expect(w.posts).toEqual([])
    w.transport.lookupUser = lookup
    expect(await w.notify('ben')).toEqual({ status: 200, body: { state: 'sent' } })
    expect(w.posts).toHaveLength(1)
  })

  it('refuses a card if Entra disables the reviewer during conversation creation', async () => {
    const w = await readyToNotify()
    const lookup = w.transport.lookupUser
    whileSending(w, async () => {
      w.transport.lookupUser = async (...args) => {
        const result = await lookup(...args)
        return result.ok ? { ...result, user: { ...result.user, accountEnabled: false } } : result
      }
    })
    expect(await w.notify('ben')).toEqual(refused(409, 'teams-disabled'))
    expect(w.posts).toEqual([])
  })

  it.each([
    ['the reviewer is removed', (w: World) => w.access('ana', { action: 'remove-reader', email: 'ben@example.org' })],
    ['the link is stopped', (w: World) => w.call('ana', 'DELETE')],
    ['Teams is disconnected', (w: World) => w.call('ana', 'DELETE', '/teams')],
    ['Teams is connected again', (w: World) => w.connect()],
    ['the reviewer unlinks', (w: World) => w.teams('ben', { action: 'unbind' })],
    ['the reviewer links another Microsoft account', async (w: World) => { w.entra.ben = '88888888-8888-4888-8888-888888888888'; await w.bind('ben') }],
    ['the link gets a new owner', async (w: World) => {
      await w.addReader('cat')
      await w.access('ana', { action: 'offer', email: 'cat@example.org' })
      expect((await w.access('cat', { action: 'accept-ownership' })).status).toBe(200)
    }],
  ])('sends nothing when %s', async (_name, change) => {
    const w = await readyToNotify()
    whileSending(w, () => change(w))
    expect((await w.notify('ben')).status).toBeGreaterThanOrEqual(400)
    expect(w.posts).toEqual([])
  })

  it('answers a second sender that one is on its way, and stops a sender slower than five minutes', async () => {
    const w = await readyToNotify()
    whileSending(w, async () => {
      expect(await w.notify('ben')).toEqual({ status: 200, body: { state: 'sending', duplicate: true } })
      w.wait(301_000)
      expect(await w.notify('ben')).toEqual({ status: 200, body: { state: 'uncertain', duplicate: true } })
    })
    expect((await w.notify('ben')).status).toBe(409)
    expect(w.posts).toEqual([])
  })
})

describe('when Microsoft fails', () => {
  it.each(['acquireBotToken', 'createPersonalConversation'] as const)('can be tried again after %s throws', async (step) => {
    const w = await readyToNotify()
    const works = { ...w.transport }
    w.transport[step] = async () => { throw new Error('offline') }
    expect((await w.notify('ben')).status).toBeGreaterThanOrEqual(400)
    Object.assign(w.transport, works)
    expect(await w.notify('ben')).toEqual({ status: 200, body: { state: 'sent' } })
    expect(w.posts).toHaveLength(1)
  })

  it('never sends again after a send that may have arrived', async () => {
    const w = await readyToNotify()
    const works = w.transport.sendPersonalCard
    w.transport.sendPersonalCard = async () => { throw new Error('connection lost') }
    expect(await w.notify('ben')).toEqual({ status: 200, body: { state: 'uncertain' } })
    w.transport.sendPersonalCard = works
    w.wait(3 * DAY)
    expect(await w.notify('ben')).toEqual({ status: 200, body: { state: 'uncertain', duplicate: true } })
    expect(w.posts).toEqual([])
  })

  it('says to wait when limited, and sends on the next try', async () => {
    const w = await readyToNotify()
    const works = w.transport.sendPersonalCard
    w.transport.sendPersonalCard = async () => ({ ok: false, reason: 'limited', retryAfterMs: 2000 })
    expect(await w.notify('ben')).toEqual({ status: 429, body: { error: 'teams-limited', retryAfterMs: 2000 } })
    w.transport.sendPersonalCard = works
    expect(await w.notify('ben')).toMatchObject({ body: { state: 'sent' } })
  })

  it('stops the connection when Microsoft withdraws it, and only the same tenant can be connected again', async () => {
    const w = await readyToNotify()
    const works = w.transport.acquireBotToken
    w.transport.acquireBotToken = async () => ({ ok: false, reason: 'revoked' })
    expect(await w.notify('ben')).toEqual(refused(409, 'installation-revoked'))
    w.transport.acquireBotToken = works
    expect((await w.call('ana', 'GET', '/teams')).body).toMatchObject({ connected: false, revoked: true, tenantId: TENANT })
    expect(await w.teams('ana', { action: 'connect', tenantId: '22222222-2222-4222-8222-222222222222' })).toEqual(refused(409, 'teams-tenant-mismatch'))
    await w.connect()
    await w.bind('ben')
    expect(await w.notify('ben')).toMatchObject({ body: { state: 'sent' } })
  })

  it('keeps Teams for the other reviewers when one has blocked the app', async () => {
    const w = await teamsWorld('named')
    await w.addReader('ben')
    await w.addReader('cat')
    await w.askReview(['ben', 'cat'])
    await w.connect()
    await w.bind('ben')
    await w.bind('cat')
    const real = createBotConnectorTransport({
      tenantId: TENANT, botAppId: BOT, botClientSecret: 'synthetic',
      getGraphToken: async () => ({ ok: true, accessToken: 'synthetic', tenantId: TENANT }),
      fetchImpl: async () => new Response(JSON.stringify({ error: { code: 'MessageWritesBlocked' } }), { status: 403 }),
    })
    const works = w.transport.sendPersonalCard
    w.transport.sendPersonalCard = real.sendPersonalCard
    expect(await w.notify('ben')).toEqual(refused(409, 'teams-not-installed'))
    w.transport.sendPersonalCard = works
    expect(await w.notify('cat')).toEqual({ status: 200, body: { state: 'sent' } })
  })
})
