import { describe, expect, it } from 'vitest'
import { alreadyNotified, generationOf, readGrantedScopes, readSlack, readSlackConnect, readSlackNotice, readSlackPending, SLACK_SCOPES, slackCanNotify, slackRecipientOf, slackWorkspaceOf } from './slackRules.ts'
import type { StoredReview } from './reviewDocs.ts'

const BEN = { id: 'U123', team_id: 'T-ACME', profile: { email: 'ben@example.org' }, is_restricted: false, is_ultra_restricted: false, is_bot: false, deleted: false }
const GRANTED = ['chat:write', 'users:read', 'users:read.email']
const installation = { teamId: 'T-ACME', teamName: 'Acme', token: 'xoxb-fake', scopes: GRANTED, by: 'ana', at: '2026-12-24T00:00:00.000Z' }
/** A review document with only what a test names. */
const stored = (over: Partial<StoredReview>): StoredReview => ({ version: 1, fingerprint: '', asked: { uid: 'ana', by: 'ana@example.org', at: 'x' }, publishedBy: 'ana@example.org', note: '', reviewers: [], decisions: [], ...over })

describe('the Slack rules of a link', () => {
  it('reads an installation only when whole, and refuses one that cannot be read', () => {
    expect(readSlack(installation)).toEqual(installation)
    expect(readSlack({ ...installation, revoked: true })).toEqual({ ...installation, revoked: true })
    expect(readSlack({ ...installation, revoked: 'yes' })).toEqual(installation)
    for (const broken of [null, 'text', [], { ...installation, token: '' }, { ...installation, scopes: 'chat:write' }, { ...installation, at: 'yesterday' }, { ...installation, teamName: 3 }]) {
      expect(readSlack(broken)).toBeNull()
    }
  })

  it('tells a sender the workspace and never the token', () => {
    const said = JSON.stringify(slackWorkspaceOf(installation))
    expect(said).not.toContain('xoxb-fake')
    expect(slackWorkspaceOf(installation)).toEqual({ id: 'T-ACME', name: 'Acme', at: installation.at })
  })

  it('asks for the two scopes a notice needs and the one Slack insists on beside them, and for nothing else', () => {
    // users:read.email must be requested at the same time as users:read (Slack's own page for the scope).
    expect([...SLACK_SCOPES]).toEqual(['chat:write', 'users:read', 'users:read.email'])
    expect(readGrantedScopes('chat:write,users:read,users:read.email')).toEqual([...SLACK_SCOPES])
    expect(readGrantedScopes('chat:write, users:read , users:read.email')).toEqual([...SLACK_SCOPES])
    expect(readGrantedScopes('chat:write users:read users:read.email')).toEqual([...SLACK_SCOPES])
    expect(readGrantedScopes('')).toEqual([])
    for (const none of [undefined, null, 3, ['chat:write']]) expect(readGrantedScopes(none)).toEqual([])
  })

  it('needs every scope to tell anyone, the companion scope included, and nothing from a revoked installation', () => {
    expect(slackCanNotify(readSlack(installation)!)).toBe(true)
    expect(slackCanNotify({ ...installation, scopes: [...SLACK_SCOPES, 'chat:write.public'] })).toBe(true)
    expect(slackCanNotify({ ...installation, scopes: ['chat:write'] })).toBe(false)
    // The pair without users:read is what an app holds that asked for users:read.email alone: Slack withholds the address.
    expect(slackCanNotify({ ...installation, scopes: ['chat:write', 'users:read.email'] })).toBe(false)
    expect(slackCanNotify({ ...installation, scopes: ['chat:write', 'users:read'] })).toBe(false)
    expect(slackCanNotify({ ...installation, scopes: ['users:read.email', 'chat:write.public'] })).toBe(false)
    expect(slackCanNotify({ ...installation, revoked: true })).toBe(false)
  })

  it('reads a connect and a notice, and refuses what is not shaped as one', () => {
    expect(readSlackConnect({ action: 'connect' })).toEqual({ action: 'connect' })
    for (const broken of [null, {}, { action: 'notify' }, 'connect']) expect(readSlackConnect(broken)).toBe('word')

    expect(readSlackNotice({ action: 'notify', linkMadeAt: '2026-12-24T00:00:00.000Z', version: 2, reviewer: ' Ben@Example.org ' })).toEqual({ action: 'notify', linkMadeAt: '2026-12-24T00:00:00.000Z', version: 2, reviewer: 'ben@example.org' })
    expect(readSlackNotice({ action: 'notify', linkMadeAt: 'x', version: 0, reviewer: 'ben@example.org' })).toBe('word')
    expect(readSlackNotice({ action: 'notify', linkMadeAt: 'x', version: 1.5, reviewer: 'ben@example.org' })).toBe('word')
    expect(readSlackNotice({ action: 'notify', linkMadeAt: 'x', version: 1, reviewer: '   ' })).toBe('reviewers')
    expect(readSlackNotice({ action: 'notify', linkMadeAt: 'x', version: 1, reviewer: 'U123' })).toEqual({ action: 'notify', linkMadeAt: 'x', version: 1, reviewer: 'u123' })
    expect(readSlackNotice({ action: 'connect' })).toBe('word')
  })

  it('reads a pending connect only when whole', () => {
    const pending = { state: 'abc', by: 'ana', at: '2026-12-24T00:00:00.000Z', redirect: 'https://share.example/s/x/slack/callback' }
    expect(readSlackPending(pending)).toEqual(pending)
    for (const broken of [null, {}, { ...pending, state: '' }, { ...pending, at: 'soon' }, { ...pending, redirect: 1 }]) expect(readSlackPending(broken)).toBeNull()
  })

  it('stands a Slack user for a reviewer only by the address the review named, in the installation workspace, as a full member', () => {
    expect(slackRecipientOf('T-ACME', 'ben@example.org', BEN)).toEqual({ id: 'U123' })
    expect(slackRecipientOf('T-ACME', 'Ben@Example.org ', BEN)).toEqual({ id: 'U123' })
    // A user object without team_id is of the workspace the token belongs to.
    expect(slackRecipientOf('T-ACME', 'ben@example.org', { id: 'U9', email: 'ben@example.org' })).toEqual({ id: 'U9' })
  })

  it('refuses a guest, a bot, a deactivated account, another workspace, a mismatched address and anything without a user id', () => {
    expect(slackRecipientOf('T-ACME', 'ben@example.org', { ...BEN, is_restricted: true })).toBe('slack-guest')
    expect(slackRecipientOf('T-ACME', 'ben@example.org', { ...BEN, is_ultra_restricted: true })).toBe('slack-guest')
    expect(slackRecipientOf('T-ACME', 'ben@example.org', { ...BEN, is_bot: true })).toBe('slack-guest')
    expect(slackRecipientOf('T-ACME', 'ben@example.org', { ...BEN, is_app_user: true })).toBe('slack-guest')
    expect(slackRecipientOf('T-ACME', 'ben@example.org', { ...BEN, deleted: true })).toBe('slack-guest')
    expect(slackRecipientOf('T-ACME', 'ben@example.org', { ...BEN, team_id: 'T-OTHER' })).toBe('slack-team')
    expect(slackRecipientOf('T-ACME', 'ben@example.org', { ...BEN, profile: { email: 'zed@example.org' } })).toBe('slack-unmapped')
    expect(slackRecipientOf('T-ACME', 'ben@example.org', { ...BEN, profile: {} })).toBe('slack-unmapped')
    for (const nobody of [undefined, null, {}, { id: 'B123' }, { id: 'C123' }, { id: '' }, { id: 'U1', profile: { email: 7 } }]) {
      expect(slackRecipientOf('T-ACME', 'ben@example.org', nobody)).toBe('slack-unmapped')
    }
    // A display name is never looked at.
    expect(slackRecipientOf('T-ACME', 'ben@example.org', { id: 'U1', real_name: 'ben@example.org' })).toBe('slack-unmapped')
  })

  it('counts the assignment generation by the replacements that put this address in its place', () => {
    const review = stored({ replaced: [{ uid: 'ana', by: 'ana', at: 'x', from: 'ben@example.org', to: 'cy@example.org' }, { uid: 'ana', by: 'ana', at: 'x', from: 'cy@example.org', to: 'ben@example.org' }] })
    expect(generationOf(review, 'ben@example.org')).toBe(1)
    expect(generationOf(review, 'cy@example.org')).toBe(1)
    expect(generationOf(review, 'dee@example.org')).toBe(0)
    expect(generationOf({ ...review, replaced: undefined }, 'ben@example.org')).toBe(0)
  })

  it('finds a notice already claimed for this assignment in this workspace, and only that', () => {
    const review = stored({
      notified: { 'ben@example.org': { teamId: 'T-ACME', generation: 0, state: 'sent', at: 'x', by: 'ana' }, 'cy@example.org': { teamId: 'T-ACME', generation: 0, state: 'failed', at: 'x', by: 'ana' } },
    })
    expect(alreadyNotified(review, 'T-ACME', 'ben@example.org', 0)).toBe('sent')
    expect(alreadyNotified(review, 'T-ACME', 'ben@example.org', 1)).toBeNull()
    expect(alreadyNotified(review, 'T-OTHER', 'ben@example.org', 0)).toBeNull()
    expect(alreadyNotified(review, 'T-ACME', 'cy@example.org', 0)).toBeNull()
    const claim = (state: 'pending' | 'uncertain') => stored({ notified: { 'ben@example.org': { teamId: 'T-ACME', generation: 0, state, at: 'x', by: 'ana' } } })
    expect(alreadyNotified(claim('pending'), 'T-ACME', 'Ben@Example.org', 0)).toBe('sending')
    expect(alreadyNotified(claim('uncertain'), 'T-ACME', 'ben@example.org', 0)).toBe('uncertain')
  })
})
