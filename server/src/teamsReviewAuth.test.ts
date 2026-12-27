import { expect, it } from 'vitest'
import { BOT, TENANT } from '../test/teamsWorld.ts'
import {
  readStoredTeamsBinding,
  readTeamsInstallation,
  readTeamsPendingBind,
  readTeamsPendingConnect,
  teamsConnectionSummary,
  teamsInstallationActiveFor,
} from './teamsReviewAuth.ts'

const AT = '2026-12-27T00:00:00.000Z'
const OID = '55555555-5555-4555-8555-555555555555'
const pendingConnect = { state: 's', by: 'ana', tenantId: TENANT, expectedTenantId: TENANT, redirect: 'r', nonce: 'n', codeVerifier: 'v', at: AT, finishId: 'f' }
const pendingBind = { state: 's', srujaUid: 'ben', tenantId: TENANT, installationId: 'i', installationGeneration: 1, redirect: 'r', nonce: 'n', codeVerifier: 'v', at: AT, finishId: 'f' }
const binding = {
  srujaEmail: 'ben@example.org', srujaUid: 'ben', tenantId: TENANT, entraObjectId: OID, installationId: 'i', installationGeneration: 1, verified: true,
  verificationSource: 'oidc-signed-binding', boundAt: AT, teamsUserId: '29:user-identifier', serviceUrl: 'https://smba.trafficmanager.net/amer/',
}
const installation = {
  installationId: 'i', installationGeneration: 1, tenantId: TENANT, botAppId: BOT, botId: `28:${BOT}`, serviceUrl: 'https://smba.trafficmanager.net/amer/',
  ownerUid: 'ana', installedByUid: 'ana', ownershipEpoch: 0, state: 'active', installedAt: AT,
  installerBinding: { verified: true, verifiedBy: 'owner-session-and-entra-oid', tenantId: TENANT, entraObjectId: OID, boundAt: AT },
}

it.each([
  ['a pending connect', readTeamsPendingConnect, pendingConnect],
  ['a pending bind', readTeamsPendingBind, pendingBind],
  ['a binding', readStoredTeamsBinding, binding],
  ['an installation', readTeamsInstallation, installation],
])('reads %s whole, and refuses it when any field is damaged', (_name, read, stored) => {
  expect(read(stored)).toMatchObject({ tenantId: TENANT })
  for (const damaged of [null, [], 'text']) expect(read(damaged)).toBeNull()
  const kept = Object.keys(stored).filter((field) => read({ ...stored, [field]: { damaged: true } }) !== null)
  // A Teams user ID is only a hint, and an installation without its installer is read but never active.
  expect(kept.filter((field) => field !== 'teamsUserId' && field !== 'installerBinding')).toEqual([])
})

it('trusts an installation only for the owner and the ownership it was made under', () => {
  const read = readTeamsInstallation(installation)!
  const isActive = (change: Partial<typeof read>, owner = 'ana', epoch = 0) => {
    const changed = { ...read, ...change }
    const active = teamsInstallationActiveFor(changed, owner, epoch)
    expect(teamsConnectionSummary(changed, owner, epoch).connected).toBe(active)
    return active
  }
  expect(isActive({})).toBe(true)
  expect(isActive({}, 'cat')).toBe(false)
  expect(isActive({}, 'ana', 1)).toBe(false)
  expect(isActive({ installedByUid: 'cat' })).toBe(false)
  expect(isActive({ installerBinding: null })).toBe(false)
  expect(isActive({ state: 'revoked' })).toBe(false)
  expect(isActive({ revokedAt: AT })).toBe(false)
  expect(isActive({ disconnectedAt: AT })).toBe(false)
  expect(teamsInstallationActiveFor(null, 'ana', 0)).toBe(false)
})
