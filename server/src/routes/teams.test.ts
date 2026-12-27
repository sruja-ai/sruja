import { describe, expect, it } from 'vitest'
import { DAY, readyToNotify, TENANT, teamsWorld } from '../../test/teamsWorld.ts'

const refused = (status: number, error: string) => ({ status, body: { error } })
const OTHER_TENANT = '22222222-2222-4222-8222-222222222222'

describe('connecting Teams', () => {
  it('lets the owner connect, tells readers only that it is connected, and disconnects', async () => {
    const w = await readyToNotify()
    expect((await w.call('ana', 'GET', '/teams')).body).toMatchObject({ connected: true, installation: { tenantId: TENANT }, myBinding: { bound: true } })
    const reader = (await w.call('ben', 'GET', '/teams')).body
    expect(reader).toMatchObject({ connected: true, myBinding: { bound: true } })
    expect(JSON.stringify(reader)).not.toContain(TENANT)
    expect(await w.call('ben', 'DELETE', '/teams')).toEqual(refused(403, 'word'))
    expect((await w.call('ana', 'DELETE', '/teams')).status).toBe(204)
    expect(await w.storedBinding('ben')).toBeUndefined()
    expect(await w.notify('ben')).toEqual(refused(409, 'installation-inactive'))
    expect(await w.teams('ben', { action: 'bind-start' })).toEqual(refused(409, 'installation-inactive'))
  })

  it('refuses a reader, a used or late state, and a malformed request', async () => {
    const w = await teamsWorld('named')
    await w.addReader('ben')
    expect(await w.teams('ben', { action: 'connect', tenantId: TENANT })).toEqual(refused(403, 'word'))
    const state = await w.start('ana', 'connect')
    expect(await w.teams('ben', { action: 'finish', code: 'ben', state })).toEqual(refused(403, 'word'))
    expect((await w.teams('ana', { action: 'finish', code: 'ana', state })).status).toBe(200)
    expect(await w.teams('ana', { action: 'finish', code: 'ana', state })).toEqual(refused(409, 'none'))
    const late = await w.start('ana', 'connect')
    w.wait(11 * 60_000)
    expect(await w.teams('ana', { action: 'finish', code: 'ana', state: late })).toEqual(refused(409, 'none'))
    for (const body of ['{', '[]', { action: 'connect', tenantId: 'x' }, { action: 'finish', code: '', state }, { action: 'bind-finish', code: 'a', state }, { action: 'unbind', uid: 5 }]) {
      expect((await w.teams('ana', body)).status).toBe(400)
    }
    expect(await w.teams('ana', { action: 'notify', linkMadeAt: w.made, version: 1, reviewer: ' ' })).toEqual(refused(400, 'reviewers'))
    expect(await w.teams('ana', { action: 'notify', linkMadeAt: w.made, version: 0, reviewer: 'ben@example.org' })).toEqual(refused(400, 'word'))
  })

  it('says `setup` without an app or a clean callback address, and hides the route with the flag off', async () => {
    const w = await readyToNotify()
    for (const origin of ['', 'not a url', 'http://share.example', 'https://share.example/path']) {
      w.env.TEAMS_CALLBACK_ORIGIN = origin
      expect(await w.teams('ana', { action: 'connect', tenantId: TENANT })).toEqual(refused(503, 'setup'))
      expect(await w.teams('ben', { action: 'bind-start' })).toEqual(refused(503, 'setup'))
    }
    w.env.TEAMS_CALLBACK_ORIGIN = 'https://share.example'
    const state = await w.start('ana', 'connect')
    const bindState = await w.start('ben', 'bind-start')
    w.env.TEAMS = undefined
    expect(await w.teams('ana', { action: 'finish', code: 'ana', state })).toEqual(refused(503, 'setup'))
    expect(await w.teams('ben', { action: 'bind-finish', code: 'ben', state: bindState })).toEqual(refused(503, 'setup'))
    expect(await w.notify('ben')).toEqual(refused(503, 'setup'))
    w.env.TEAMS_NOTIFY = false
    expect((await w.call('ana', 'GET', '/teams')).status).toBe(404)
    expect((await w.callback('code=a&state=b')).status).toBe(404)
  })

  it.each([
    ['invalid', 400, 'teams-refused'],
    ['limited', 429, 'teams-limited'],
    ['uncertain', 503, 'unknown'],
  ] as const)('reports a code exchange that is %s and lets the owner start again', async (reason, status, error) => {
    const w = await teamsWorld('named')
    const exchange = w.auth.exchangeCode
    w.auth.exchangeCode = async () => ({ ok: false, reason })
    expect(await w.teams('ana', { action: 'finish', code: 'ana', state: await w.start('ana', 'connect') })).toEqual(refused(status, error))
    w.auth.exchangeCode = exchange
    await w.connect()
  })

  it('refuses another tenant, a wrong nonce, and an account the directory does not vouch for', async () => {
    const w = await teamsWorld('named')
    const finish = async () => w.teams('ana', { action: 'finish', code: 'ana', state: await w.start('ana', 'connect') })
    const exchange = w.auth.exchangeCode
    const identity = { tenantId: TENANT, entraObjectId: w.entra.ana!, nonce: 'other' }
    w.auth.exchangeCode = async () => ({ ok: true, identity })
    expect(await finish()).toEqual(refused(409, 'teams-tenant-mismatch'))
    w.auth.exchangeCode = async ({ expectedNonce }) => ({ ok: true, identity: { ...identity, tenantId: OTHER_TENANT, nonce: expectedNonce } })
    expect(await finish()).toEqual(refused(409, 'teams-tenant-mismatch'))
    w.auth.exchangeCode = async () => { throw new Error('offline') }
    expect(await finish()).toEqual(refused(503, 'unknown'))
    w.auth.exchangeCode = exchange
    const lookup = w.transport.lookupUser
    w.transport.lookupUser = async () => { throw new Error('offline') }
    expect(await finish()).toEqual(refused(409, 'teams-unmapped'))
    w.transport.lookupUser = async () => ({ ok: false, reason: 'limited' })
    expect(await finish()).toEqual(refused(429, 'teams-limited'))
    w.transport.lookupUser = async (tenantId, id) => ({ ok: true, user: { id, tenantId, userType: 'Guest', accountEnabled: true } })
    expect(await finish()).toEqual(refused(409, 'teams-guest'))
    w.transport.lookupUser = lookup
    expect((await finish()).status).toBe(200)
  })

  it('answers 503 when a write fails, and 429 when asked too often', async () => {
    const w = await readyToNotify()
    const state = await w.start('ana', 'connect')
    const bindState = await w.start('ben', 'bind-start')
    const fail = async () => { throw new Error('contention') }
    Object.assign(w.records, { beginTeamsConnect: fail, claimTeamsPending: fail, beginTeamsBind: fail, claimTeamsBindPending: fail, clearTeamsBinding: fail, teamsNotifyContext: fail, disconnectTeams: fail })
    const answers = [
      await w.teams('ana', { action: 'connect', tenantId: TENANT }),
      await w.teams('ana', { action: 'finish', code: 'ana', state }),
      await w.teams('ben', { action: 'bind-start' }),
      await w.teams('ben', { action: 'bind-finish', code: 'ben', state: bindState }),
      await w.teams('ben', { action: 'unbind' }),
      await w.notify('ben'),
      await w.call('ana', 'DELETE', '/teams'),
    ]
    for (const one of answers) expect(one).toEqual(refused(503, 'unknown'))
    w.env.UPLOADS = { limit: async () => ({ success: false }) }
    expect(await w.teams('ana', { action: 'connect', tenantId: TENANT })).toEqual(refused(429, 'often'))
  })
})

describe('the callback page', () => {
  it('hands the code to the app for the right state only, and spends nothing itself', async () => {
    const w = await teamsWorld('named')
    const state = await w.start('ana', 'connect')
    const back = await w.callback(`code=abc&state=${state}`)
    expect(back.status).toBe(302)
    expect(back.headers.get('Location')).toContain('https://app.example/#teams-finish=1')
    for (const query of ['', 'code=abc', `state=${state}`, 'code=abc&state=nonsense', `code=${'x'.repeat(2049)}&state=${state}`, `code=abc&state=${state.slice(0, -1)}${state.endsWith('0') ? '1' : '0'}`]) {
      const page = await w.callback(query)
      expect(page.status).toBe(400)
      expect(await page.text()).toContain('was not connected')
    }
    w.env.APP_ORIGIN = 'ftp://app.example'
    expect(await (await w.callback(`code=abc&state=${state}`)).text()).not.toContain('Open Sruja')
    w.env.APP_ORIGIN = 'https://app.example'
    expect((await w.teams('ana', { action: 'finish', code: 'ana', state })).status).toBe(200)
    expect((await w.callback(`code=abc&state=${await w.start('ana', 'bind-start')}`)).headers.get('Location')).toContain('#teams-bind-finish=1')
  })
})

describe('linking a Teams account', () => {
  it('refuses a callback handed to another person, and one used twice', async () => {
    const w = await teamsWorld('named')
    await w.addReader('ben')
    await w.addReader('cat')
    await w.connect()
    const state = await w.start('ben', 'bind-start')
    expect(await w.teams('cat', { action: 'bind-finish', code: 'cat', state })).toEqual(refused(409, 'none'))
    expect((await w.teams('ben', { action: 'bind-finish', code: 'ben', state })).status).toBe(200)
    expect(await w.teams('ben', { action: 'bind-finish', code: 'ben', state })).toEqual(refused(409, 'none'))
    expect(await w.isBound('cat')).toBe(false)
  })

  it('drops a link started before Teams was connected again', async () => {
    const w = await readyToNotify()
    const state = await w.start('ben', 'bind-start')
    await w.connect()
    expect((await w.teams('ben', { action: 'bind-finish', code: 'ben', state })).status).toBe(409)
    expect(await w.isBound('ben')).toBe(false)
  })

  it('lets a person unlink themselves and the owner unlink anyone, but nobody else', async () => {
    const w = await readyToNotify()
    await w.addReader('cat')
    expect(await w.teams('cat', { action: 'unbind', uid: 'ben' })).toEqual(refused(403, 'word'))
    expect((await w.teams('ana', { action: 'unbind', uid: 'ben' })).status).toBe(204)
    expect(await w.isBound('ben')).toBe(false)
    await w.bind('ben')
    expect((await w.teams('ben', { action: 'unbind' })).status).toBe(204)
    expect(await w.storedBinding('ben')).toBeUndefined()
  })

  it('renews with a publish only while the person can still open the link', async () => {
    const w = await readyToNotify()
    await w.addReader('cat')
    await w.bind('cat')
    const [ben, cat] = [await w.storedBinding('ben'), await w.storedBinding('cat')]
    expect((await w.access('ana', { action: 'remove-reader', email: 'ben@example.org' })).status).toBe(200)
    w.wait(20 * DAY)
    expect((await w.publish('ana', 1)).status).toBe(200)
    expect((await w.storedBinding('ben'))?.expiresAt).toEqual(ben?.expiresAt)
    expect((await w.storedBinding('cat'))?.expiresAt).not.toEqual(cat?.expiresAt)
  })
})

describe('accounts joined by Google and GitHub', () => {
  it('keeps one Teams link for either sign-in, and sends one card', async () => {
    const w = await readyToNotify('personal')
    w.signIns.ben = 'github'
    expect(await w.isBound('ben')).toBe(true)
    w.signIns.ana = 'github'
    expect(await w.notify('ben')).toMatchObject({ status: 200, body: { state: 'sent' } })
    expect(await w.notify('ben')).toMatchObject({ body: { duplicate: true } })
    expect(w.posts).toHaveLength(1)
    expect((await w.teams('ben', { action: 'unbind' })).status).toBe(204)
    w.signIns.ben = 'google'
    expect(await w.isBound('ben')).toBe(false)
  })

  it('never tells another reader whose GitHub address becomes the address of the reviewer', async () => {
    const w = await teamsWorld('personal')
    await w.addReader('ben')
    await w.addReader('cat')
    await w.askReview(['ben'])
    await w.connect()
    w.signIns.cat = 'github'
    w.emails.cat = 'ben@example.org'
    await w.bind('cat')
    expect(await w.notify('ben')).toEqual(refused(409, 'teams-unmapped'))
    await w.bind('ben')
    expect(await w.notify('ben')).toEqual(refused(409, 'teams-unmapped'))
    expect(w.posts).toEqual([])
  })

  it('refuses GitHub on a Workspace link, and a GitHub account with no confirmed address', async () => {
    const workspace = await readyToNotify('workspace')
    workspace.signIns.ben = 'github'
    expect(await workspace.teams('ben', { action: 'bind-start' })).toEqual(refused(403, 'team'))
    const personal = await readyToNotify('personal')
    personal.signIns.ben = 'github-unconfirmed'
    expect(await personal.teams('ben', { action: 'bind-start' })).toEqual(refused(401, 'word'))
  })
})
