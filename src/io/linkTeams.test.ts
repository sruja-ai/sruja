import { afterEach, describe, expect, it } from 'vitest'
import { shareFetchIs, shareServiceIs } from './shareRequest.ts'
import { teamsFinishIn } from './teamsFinishAddress.ts'
import {
  disconnectTeams,
  fetchTeamsConnection,
  finishTeamsBind,
  finishTeamsConnect,
  notifyReviewerInTeams,
  startTeamsBind,
  startTeamsConnect,
  unbindTeamsAccount,
} from './linkTeams.ts'

const ID = 'AbCdEfGh12345678'
const TENANT = '11111111-1111-4111-8111-111111111111'
const NONCE = '22222222-2222-4222-8222-222222222222'
const LINK_MADE_AT = '2026-12-27T08:00:00.000Z'

afterEach(() => {
  shareServiceIs(null)
})

describe('teamsFinishIn', () => {
  it('parses connect and bind callback fragments matching link and purpose', () => {
    expect(teamsFinishIn(`#teams-finish=1&link=${ID}&code=abc&state=${ID}.c.${NONCE}`)).toEqual({
      purpose: 'connect',
      link: ID,
      code: 'abc',
      state: `${ID}.c.${NONCE}`,
    })
    expect(teamsFinishIn(`#teams-bind-finish=1&link=${ID}&code=xyz&state=${ID}.b.${NONCE}`)).toEqual({
      purpose: 'bind',
      link: ID,
      code: 'xyz',
      state: `${ID}.b.${NONCE}`,
    })
  })

  it('rejects mismatched purpose, foreign link id, or both flags set', () => {
    expect(teamsFinishIn(`#teams-finish=1&link=${ID}&code=abc&state=${ID}.b.${NONCE}`)).toBeNull()
    expect(teamsFinishIn(`#teams-finish=1&link=${ID}&code=abc&state=OtherLink1234567.c.${NONCE}`)).toBeNull()
    expect(teamsFinishIn(`#teams-finish=1&teams-bind-finish=1&link=${ID}&code=abc&state=${ID}.c.${NONCE}`)).toBeNull()
  })
})

describe('linkTeams API client', () => {
  it('accepts Microsoft login authorize URLs and rejects untrusted hosts', async () => {
    shareServiceIs('https://share.example')
    shareFetchIs(async () => new Response(JSON.stringify({ url: `https://login.microsoftonline.com/${TENANT}/oauth2/v2.0/authorize?state=1` }), { status: 200 }))
    expect(await startTeamsConnect(ID, TENANT, 'tok')).toMatchObject({ ok: true })
    expect(await startTeamsBind(ID, 'tok')).toMatchObject({ ok: true })

    shareFetchIs(async () => new Response(JSON.stringify({ url: 'https://evil.example/oauth2/authorize' }), { status: 200 }))
    expect(await startTeamsConnect(ID, TENANT, 'tok')).toEqual({ ok: false, reason: 'bad-answer' })
  })

  it('parses connection, binding, finish, disconnect, unbind, and notify answers', async () => {
    shareServiceIs('https://share.example')
    shareFetchIs(async (_url, init) => {
      if (init?.method === 'DELETE') return new Response(null, { status: 204 })
      const body = typeof init?.body === 'string' ? JSON.parse(init.body) as { action?: string } : null
      if (!body) {
        return new Response(JSON.stringify({ connected: true, installation: { id: 'i1', tenantId: TENANT, at: LINK_MADE_AT }, myBinding: { bound: true, boundAt: LINK_MADE_AT } }), { status: 200 })
      }
      if (body.action === 'finish') return new Response(JSON.stringify({ connected: true, installation: { id: 'i1', tenantId: TENANT, at: LINK_MADE_AT } }), { status: 200 })
      if (body.action === 'bind-finish') return new Response(JSON.stringify({ bound: true }), { status: 200 })
      if (body.action === 'unbind') return new Response(null, { status: 204 })
      return new Response(JSON.stringify({ state: 'uncertain' }), { status: 200 })
    })

    expect(await fetchTeamsConnection(ID, 'tok')).toMatchObject({ ok: true, value: { connected: true, myBinding: { bound: true } } })
    expect(await finishTeamsConnect(ID, 'c', `${ID}.c.${NONCE}`, 'tok')).toEqual({ ok: true, value: { tenantId: TENANT } })
    expect(await finishTeamsBind(ID, 'c', `${ID}.b.${NONCE}`, 'tok')).toEqual({ ok: true, value: { bound: true } })
    expect(await notifyReviewerInTeams(ID, { linkMadeAt: LINK_MADE_AT, version: 1, reviewer: 'ben@example.org' }, 'tok')).toEqual({
      ok: true,
      value: { state: 'uncertain' },
    })
    expect(await unbindTeamsAccount(ID, 'tok')).toEqual({ ok: true, value: undefined })
    expect(await disconnectTeams(ID, 'tok')).toEqual({ ok: true, value: undefined })
    shareFetchIs(async () => new Response(JSON.stringify({ connected: true, revoked: false, myBinding: { bound: false } }), { status: 200 }))
    expect(await fetchTeamsConnection(ID, 'tok')).toEqual({ ok: true, value: { connected: true, myBinding: { bound: false } } })
  })
})

describe('refusal reasons', () => {
  const refuseWith = (error: string) => {
    shareServiceIs('https://share.example')
    shareFetchIs(async () => new Response(JSON.stringify({ error }), { status: 409 }))
  }

  it('reads the Teams codes for every kind of request, and still reads the shared ones', async () => {
    refuseWith('teams-unmapped')
    const refused = { ok: false, reason: 'teams-unmapped', status: 409 }
    expect(await notifyReviewerInTeams(ID, { linkMadeAt: LINK_MADE_AT, version: 1, reviewer: 'ben@example.org' }, 'token')).toEqual(refused)
    expect(await disconnectTeams(ID, 'token')).toEqual(refused)
    expect(await unbindTeamsAccount(ID, 'token')).toEqual(refused)
    refuseWith('reviewer-decided')
    expect(await disconnectTeams(ID, 'token')).toMatchObject({ reason: 'reviewer-decided' })
  })

  it('does not trust a code it does not know', async () => {
    refuseWith('made-up')
    expect(await disconnectTeams(ID, 'token')).toMatchObject({ reason: 'bad-answer' })
  })
})
