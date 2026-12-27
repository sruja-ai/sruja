import { describe, expect, it } from 'vitest'
import { alreadyNotified, generationOf, linkInState, noticeHistoryKey, readGrantedScopes, readSlack, readSlackConnect, readSlackFinish, readSlackNotice, readSlackPending, slackCanNotify, slackInstalledBy, slackRecipientOf, slackWorkspaceOf, SLACK_SCOPES, stateOf } from './slackRules.ts'
import type { StoredReview } from './reviewDocs.ts'

const BEN = { id: 'U123', team_id: 'T-ACME', profile: { email: 'ben@example.org' }, is_restricted: false, is_ultra_restricted: false, is_bot: false, deleted: false }
const GRANTED = ['chat:write', 'users:read', 'users:read.email']
const installation = { id: '11111111-1111-4111-8111-111111111111', teamId: 'T-ACME', teamName: 'Acme', token: 'xoxb-fake', scopes: GRANTED, by: 'ana', at: '2026-12-24T00:00:00.000Z' }
const NONCE = '7f3a2b1c-9d4e-4f5a-8b6c-1d2e3f4a5b6c'
/** A review document with only what a test names. */
const stored = (over: Partial<StoredReview>): StoredReview => ({ version: 1, fingerprint: '', asked: { uid: 'ana', by: 'ana@example.org', at: 'x' }, publishedBy: 'ana@example.org', note: '', reviewers: [], decisions: [], ...over })

describe('the Slack rules of a link', () => {
  it('reads an installation only when whole, and refuses one that cannot be read', () => {
    expect(readSlack(installation)).toEqual(installation)
    expect(readSlack({ ...installation, revoked: true })).toEqual({ ...installation, revoked: true })
    expect(readSlack({ ...installation, revoked: 'yes' })).toEqual(installation)
    for (const broken of [null, 'text', [], { ...installation, id: '' }, { ...installation, token: '' }, { ...installation, scopes: 'chat:write' }, { ...installation, at: 'yesterday' }, { ...installation, teamName: 3 }]) {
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

  it('puts the link in the state, so one fixed path answers every link, and reads the owner’s finish of it', () => {
    const state = stateOf('abcdefghijklmnop', NONCE)
    expect(linkInState(state)).toEqual({ id: 'abcdefghijklmnop', nonce: NONCE })
    for (const bad of ['', 'x', 'abcdefghijklmnop', `abcdefghijklmnop.${NONCE}x`, `abcdefghijklmnop. ${NONCE}`, `${NONCE}.abcdefghijklmnop`, 'abcdefghijklmnop.7F3A2B1C-9D4E-4F5A-8B6C-1D2E3F4A5B6C', null, 3]) {
      expect(linkInState(bad), String(bad)).toBeNull()
    }
    expect(readSlackFinish({ action: 'finish', code: '1.2.3', state })).toEqual({ action: 'finish', code: '1.2.3', state })
    expect(readSlackFinish({ action: 'finish', code: '', state })).toBe('word')
    expect(readSlackFinish({ action: 'finish', code: 'x'.repeat(513), state })).toBe('word')
    expect(readSlackFinish({ action: 'finish', code: '1.2.3', state: 'made-up' })).toBe('word')
    expect(readSlackFinish({ action: 'notify', code: '1.2.3', state })).toBe('word')
  })

  it('knows whose installation it is: one left by an earlier owner is not the owner’s to use', () => {
    expect(slackInstalledBy(installation, 'ana')).toBe(true)
    expect(slackInstalledBy(installation, 'ben')).toBe(false)
    expect(slackInstalledBy(undefined, 'ana')).toBe(false)
    expect(slackInstalledBy(null, 'ana')).toBe(false)
  })

  it('reads a connect and a notice, and refuses what is not shaped as one', () => {
    expect(readSlackConnect({ action: 'connect' })).toEqual({ action: 'connect' })
    expect(readSlackConnect({ action: 'connect', teamId: 'T012AB3C4' })).toEqual({ action: 'connect', teamId: 'T012AB3C4' })
    for (const broken of [null, {}, { action: 'notify' }, 'connect', { action: 'connect', teamId: '' }, { action: 'connect', teamId: 'bad team' }, { action: 'connect', teamId: 42 }]) expect(readSlackConnect(broken)).toBe('word')

    expect(readSlackNotice({ action: 'notify', linkMadeAt: '2026-12-24T00:00:00.000Z', version: 2, reviewer: ' Ben@Example.org ' })).toEqual({ action: 'notify', linkMadeAt: '2026-12-24T00:00:00.000Z', version: 2, reviewer: 'ben@example.org' })
    expect(readSlackNotice({ action: 'notify', linkMadeAt: 'x', version: 0, reviewer: 'ben@example.org' })).toBe('word')
    expect(readSlackNotice({ action: 'notify', linkMadeAt: 'x', version: 1.5, reviewer: 'ben@example.org' })).toBe('word')
    expect(readSlackNotice({ action: 'notify', linkMadeAt: 'x', version: 1, reviewer: '   ' })).toBe('reviewers')
    expect(readSlackNotice({ action: 'notify', linkMadeAt: 'x', version: 1, reviewer: 'U123' })).toEqual({ action: 'notify', linkMadeAt: 'x', version: 1, reviewer: 'u123' })
    expect(readSlackNotice({ action: 'connect' })).toBe('word')
  })

  it('reads a pending connect only when whole', () => {
    const pending = { state: 'abc', by: 'ana', at: '2026-12-24T00:00:00.000Z', redirect: 'https://share.example/slack/callback' }
    expect(readSlackPending(pending)).toEqual(pending)
    expect(readSlackPending({ ...pending, expectedTeamId: 'T-ACME', finishId: 'f1' })).toEqual({ ...pending, expectedTeamId: 'T-ACME', finishId: 'f1' })
    for (const broken of [null, {}, { ...pending, state: '' }, { ...pending, at: 'soon' }, { ...pending, redirect: 1 }, { ...pending, expectedTeamId: '' }, { ...pending, finishId: 3 }]) expect(readSlackPending(broken)).toBeNull()
  })

  it('stands a Slack user for a reviewer only by the address the review named, in the installation workspace, as a full member', () => {
    expect(slackRecipientOf('T-ACME', 'ben@example.org', BEN)).toEqual({ id: 'U123' })
    expect(slackRecipientOf('T-ACME', 'Ben@Example.org ', BEN)).toEqual({ id: 'U123' })
    // Slack's own example of a lookup writes an organisation's id with a W: it is stood for like a member's.
    expect(slackRecipientOf('T-ACME', 'ben@example.org', { ...BEN, id: 'W012A3CDE' })).toEqual({ id: 'W012A3CDE' })
  })

  it('refuses a guest, a bot, a deactivated account, another workspace, a mismatched address and anything without a user id', () => {
    expect(slackRecipientOf('T-ACME', 'ben@example.org', { ...BEN, is_restricted: true })).toBe('slack-guest')
    expect(slackRecipientOf('T-ACME', 'ben@example.org', { ...BEN, is_ultra_restricted: true })).toBe('slack-guest')
    expect(slackRecipientOf('T-ACME', 'ben@example.org', { ...BEN, is_bot: true })).toBe('slack-guest')
    expect(slackRecipientOf('T-ACME', 'ben@example.org', { ...BEN, is_app_user: true })).toBe('slack-guest')
    expect(slackRecipientOf('T-ACME', 'ben@example.org', { ...BEN, deleted: true })).toBe('slack-guest')
    expect(slackRecipientOf('T-ACME', 'ben@example.org', { ...BEN, team_id: 'T-OTHER' })).toBe('slack-team')
    // The workspace must be told of the user: an answer that does not say is not trusted, though the token bounds the lookup.
    const { team_id: _unsaid, ...unsaid } = BEN
    expect(slackRecipientOf('T-ACME', 'ben@example.org', unsaid)).toBe('slack-team')
    expect(slackRecipientOf('T-ACME', 'ben@example.org', { ...BEN, profile: { email: 'zed@example.org' } })).toBe('slack-unmapped')
    expect(slackRecipientOf('T-ACME', 'ben@example.org', { ...BEN, profile: {} })).toBe('slack-unmapped')
    for (const nobody of [undefined, null, {}, { id: 'B123' }, { id: 'C123' }, { id: '' }, { id: 'U1', team_id: 'T-ACME', profile: { email: 7 } }]) {
      expect(slackRecipientOf('T-ACME', 'ben@example.org', nobody)).toBe('slack-unmapped')
    }
    // A display name is never looked at.
    expect(slackRecipientOf('T-ACME', 'ben@example.org', { id: 'U1', team_id: 'T-ACME', real_name: 'ben@example.org' })).toBe('slack-unmapped')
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
      notified: { 'ben@example.org': { claimId: 'c1', slackId: 'i1', teamId: 'T-ACME', generation: 0, state: 'sent', at: 'x', by: 'ana' }, 'cy@example.org': { claimId: 'c2', slackId: 'i1', teamId: 'T-ACME', generation: 0, state: 'failed', at: 'x', by: 'ana' } },
    })
    expect(alreadyNotified(review, 'T-ACME', 'ben@example.org', 0)).toBe('sent')
    expect(alreadyNotified(review, 'T-ACME', 'ben@example.org', 1)).toBeNull()
    expect(alreadyNotified(review, 'T-OTHER', 'ben@example.org', 0)).toBeNull()
    expect(alreadyNotified(review, 'T-ACME', 'cy@example.org', 0)).toBeNull()
    const claim = (state: 'pending' | 'uncertain') => stored({ notified: { 'ben@example.org': { claimId: 'c1', slackId: 'i1', teamId: 'T-ACME', generation: 0, state, at: 'x', by: 'ana' } } })
    expect(alreadyNotified(claim('pending'), 'T-ACME', 'Ben@Example.org', 0)).toBe('sending')
    expect(alreadyNotified(claim('uncertain'), 'T-ACME', 'ben@example.org', 0)).toBe('uncertain')
    // Per-workspace history preserves deduplication even after a newer workspace overwrites the legacy single slot.
    const switched = stored({
      notified: { 'ben@example.org': { claimId: 'c2', slackId: 'i2', teamId: 'T-OTHER', generation: 0, state: 'sent', at: 'y', by: 'ana' } },
      notifiedByWorkspace: {
        [noticeHistoryKey('T-ACME', 0, 'ben@example.org')]: { claimId: 'c1', slackId: 'i1', teamId: 'T-ACME', generation: 0, state: 'sent', at: 'x', by: 'ana' },
        [noticeHistoryKey('T-OTHER', 0, 'ben@example.org')]: { claimId: 'c2', slackId: 'i2', teamId: 'T-OTHER', generation: 0, state: 'sent', at: 'y', by: 'ana' },
      },
    })
    expect(alreadyNotified(switched, 'T-ACME', 'ben@example.org', 0)).toBe('sent')
    expect(alreadyNotified(switched, 'T-OTHER', 'ben@example.org', 0)).toBe('sent')
    expect(alreadyNotified(switched, 'T-ACME', 'ben@example.org', 1)).toBeNull()
  })
})
