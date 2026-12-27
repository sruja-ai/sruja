import { mayRead, type Person } from './accessRules.ts'
import type { LinkIdentity, OwnerWrite, ShareRecord } from './records.ts'
import { withReader } from './readerTransaction.ts'
import type { ShareDb } from './shareDb.ts'
import { belongsTo, fromData, isLive, isSameLink, isSameOwner, madeFor, readJson } from './shareDocs.ts'
import {
  ownershipEpochOf,
  readStoredTeamsBinding,
  readTeamsPendingBind,
  readTeamsPendingConnect,
  TEAMS_CONNECT_FOR,
  teamsInstallationActiveFor,
  teamsInstallSeqOf,
  type StoredTeamsBinding,
  type TeamsPendingBind,
  type TeamsPendingConnect,
} from './teamsReviewAuth.ts'
import { createTeamsDeliveryDeps, readTeamsDueInTx } from './teamsReviewClaims.ts'
import { normalizeTrustedTeamsServiceUrl, type TeamsInstallation } from './teamsReviewRules.ts'

/*
 * Firestore persistence for Microsoft Teams link installations, one-time PKCE connect/bind handshakes,
 * verified per-link account bindings, and disconnect cleanup (#1079).
 */

const connectPendingIn = (data: Record<string, unknown>) => readTeamsPendingConnect(readJson(data.teamsPending))
const ranOut = (pending: { at: string }, now: Date) => now.getTime() - Date.parse(pending.at) > TEAMS_CONNECT_FOR

export function teamsReviewRecords(db: ShareDb, clock: () => Date = () => new Date()) {
  const at = (id: string) => db.collection('shares').doc(id)
  const bindingsAt = (id: string) => db.collection(`shares/${id}/teamsBindings`)
  const bindPendingAt = (id: string) => db.collection(`shares/${id}/teamsBindPending`)

  const clearCollection = async (id: string, sub: string) => {
    const snap = await db.collection(`shares/${id}/${sub}`).get()
    for (const one of snap.docs) await db.collection(`shares/${id}/${sub}`).doc(one.id).delete()
  }

  return {
    async pendingTeamsCallback(id: string, state: string, purpose: 'connect' | 'bind', now: Date): Promise<{ by: string; redirect: string } | null> {
      const data = (await at(id).get()).data?.()
      if (!data || !isLive(data, now)) return null
      if (purpose === 'connect') {
        const pending = connectPendingIn(data)
        if (!pending || pending.finishId !== undefined || pending.state !== state || pending.by !== data.ownerUid || ranOut(pending, now)) return null
        return { by: pending.by, redirect: pending.redirect }
      }
      const snap = await bindPendingAt(id).get()
      for (const one of snap.docs) {
        const row = one.data()
        const pending = readTeamsPendingBind(readJson(row.pending))
        if (pending && pending.finishId === undefined && pending.state === state && !ranOut(pending, now)) {
          return { by: pending.srujaUid, redirect: pending.redirect }
        }
      }
      return null
    },

    async beginTeamsConnect(id: string, link: LinkIdentity, pending: TeamsPendingConnect): Promise<OwnerWrite> {
      return db.runTransaction(async (tx) => {
        const kept = await tx.get(at(id))
        const data = kept.data?.() ?? {}
        if (!kept.exists || !isSameLink(data, link) || !isLive(data, clock())) return 'gone'
        if (!isSameOwner(data, link)) return 'refused'
        await tx.update(at(id), { teamsPending: JSON.stringify(pending) })
        return 'ok'
      })
    },

    async claimTeamsPending(
      id: string,
      link: LinkIdentity,
      state: string,
      by: string,
      now: Date,
    ): Promise<{ redirect: string; finishId: string; tenantId: string; nonce: string; codeVerifier: string; expectedTenantId?: string } | 'gone' | 'refused'> {
      return db.runTransaction(async (tx) => {
        const kept = await tx.get(at(id))
        const data = kept.data?.() ?? {}
        if (!kept.exists || !isSameLink(data, link) || !isLive(data, now)) return 'gone'
        if (!isSameOwner(data, link) || data.ownerUid !== by) return 'refused'
        const pending = connectPendingIn(data)
        if (!pending || pending.finishId !== undefined || pending.state !== state || pending.by !== by || ranOut(pending, now)) return 'refused'
        const finishId = crypto.randomUUID()
        await tx.update(at(id), { teamsPending: JSON.stringify({ ...pending, finishId }) })
        return {
          redirect: pending.redirect,
          finishId,
          tenantId: pending.tenantId,
          nonce: pending.nonce,
          codeVerifier: pending.codeVerifier,
          ...(pending.expectedTenantId === undefined ? {} : { expectedTenantId: pending.expectedTenantId }),
        }
      })
    },

    async clearTeamsPending(id: string, link: LinkIdentity, finishId: string): Promise<void> {
      await db.runTransaction(async (tx) => {
        const kept = await tx.get(at(id))
        const data = kept.data?.() ?? {}
        if (!kept.exists || !isSameLink(data, link)) return
        const pending = connectPendingIn(data)
        if (!pending || pending.finishId !== finishId) return
        await tx.update(at(id), { teamsPending: db.deleteField })
      })
    },

    async finishTeamsConnect(
      id: string,
      link: LinkIdentity,
      state: string,
      finishId: string,
      install: {
        tenantId: string
        botAppId: string
        botId: string
        serviceUrl: string
        ownerEntraObjectId: string
        teamsUserId?: string
      },
      by: string,
      now: Date,
    ): Promise<OwnerWrite | 'refused' | { installation: TeamsInstallation }> {
      return db.runTransaction(async (tx) => {
        const kept = await tx.get(at(id))
        const data = kept.data?.() ?? {}
        if (!kept.exists || !isSameLink(data, link) || !isLive(data, now)) return 'gone'
        if (!isSameOwner(data, link) || data.ownerUid !== by) return 'refused'
        const pending = connectPendingIn(data)
        if (!pending || pending.finishId !== finishId || pending.state !== state || pending.by !== by || ranOut(pending, now)) return 'refused'
        if (pending.tenantId.toLowerCase() !== install.tenantId.toLowerCase()) return 'refused'
        if (pending.expectedTenantId !== undefined && install.tenantId.toLowerCase() !== pending.expectedTenantId.toLowerCase()) return 'refused'
        const nextGen = teamsInstallSeqOf(data) + 1
        const installation: TeamsInstallation = {
          installationId: crypto.randomUUID(),
          installationGeneration: nextGen,
          tenantId: install.tenantId.toLowerCase(),
          botAppId: install.botAppId.toLowerCase(),
          botId: install.botId,
          serviceUrl: normalizeTrustedTeamsServiceUrl(install.serviceUrl) ?? install.serviceUrl,
          ownerUid: by,
          installedByUid: by,
          installerBinding: {
            verified: true,
            verifiedBy: 'owner-session-and-entra-oid',
            tenantId: install.tenantId.toLowerCase(),
            entraObjectId: install.ownerEntraObjectId.toLowerCase(),
            boundAt: now.toISOString(),
          },
          ownershipEpoch: ownershipEpochOf(data),
          state: 'active',
          installedAt: now.toISOString(),
        }
        const ownerBinding: StoredTeamsBinding = {
          srujaUid: by,
          tenantId: installation.tenantId,
          entraObjectId: install.ownerEntraObjectId.toLowerCase(),
          installationId: installation.installationId,
          installationGeneration: installation.installationGeneration,
          verified: true,
          verificationSource: 'oidc-signed-binding',
          boundAt: now.toISOString(),
          ...(install.teamsUserId === undefined ? {} : { teamsUserId: install.teamsUserId }),
        }
        const record = fromData(id, data)
        await tx.update(at(id), {
          teams: JSON.stringify(installation),
          teamsInstallSeq: nextGen,
          teamsPending: db.deleteField,
        })
        await tx.set(bindingsAt(id).doc(by), madeFor(record, { binding: JSON.stringify(ownerBinding), boundAt: now, expiresAt: record.expiresAt }))
        return { installation }
      })
    },

    async disconnectTeams(id: string, link: LinkIdentity): Promise<OwnerWrite> {
      const outcome = await db.runTransaction<OwnerWrite>(async (tx) => {
        const kept = await tx.get(at(id))
        const data = kept.data?.() ?? {}
        if (!kept.exists || !isSameLink(data, link)) return 'gone'
        if (!isSameOwner(data, link)) return 'refused'
        // Preserve `teamsInstallSeq` so any future reinstall strictly advances `installationGeneration`.
        await tx.update(at(id), { teams: db.deleteField, teamsPending: db.deleteField })
        return 'ok'
      })
      if (outcome === 'ok') {
        await clearCollection(id, 'teamsBindings')
        await clearCollection(id, 'teamsBindPending')
      }
      return outcome
    },

    async beginTeamsBind(link: ShareRecord, person: Person, pending: TeamsPendingBind): Promise<'ok' | 'gone' | 'refused' | 'inactive'> {
      return withReader(db, clock, link.id, link, person.uid, async (tx, current, data, now) => {
        if (!mayRead(current, person.uid)) return 'refused'
        if (!teamsInstallationActiveFor(current.teams, current.ownerUid, ownershipEpochOf(data))) return 'inactive'
        if (current.teams.installationId !== pending.installationId || current.teams.installationGeneration !== pending.installationGeneration) return 'inactive'
        if (current.teams.tenantId.toLowerCase() !== pending.tenantId.toLowerCase()) return 'inactive'
        await tx.set(bindPendingAt(link.id).doc(person.uid), madeFor(current, { pending: JSON.stringify(pending), at: now, expiresAt: current.expiresAt }))
        return 'ok'
      }).then((result) => (result === false ? 'refused' : result))
    },

    async claimTeamsBindPending(
      link: ShareRecord,
      person: Person,
      state: string,
      now: Date,
    ): Promise<{ redirect: string; finishId: string; tenantId: string; nonce: string; codeVerifier: string; installationId: string; installationGeneration: number } | 'gone' | 'refused'> {
      return withReader(db, clock, link.id, link, person.uid, async (tx, current, data) => {
        const doc = bindPendingAt(link.id).doc(person.uid)
        const row = (await tx.get(doc)).data?.()
        if (!row || !belongsTo(current, row.linkMadeAt, row.at)) return 'refused'
        const pending = readTeamsPendingBind(readJson(row.pending))
        if (!pending || pending.finishId !== undefined || pending.state !== state || pending.srujaUid !== person.uid || ranOut(pending, now)) return 'refused'
        if (!teamsInstallationActiveFor(current.teams, current.ownerUid, ownershipEpochOf(data))) return 'refused'
        if (current.teams.installationId !== pending.installationId || current.teams.installationGeneration !== pending.installationGeneration) return 'refused'
        const finishId = crypto.randomUUID()
        await tx.update(doc, { pending: JSON.stringify({ ...pending, finishId }) })
        return {
          redirect: pending.redirect,
          finishId,
          tenantId: pending.tenantId,
          nonce: pending.nonce,
          codeVerifier: pending.codeVerifier,
          installationId: pending.installationId,
          installationGeneration: pending.installationGeneration,
        }
      }).then((result) => (result === false ? 'refused' : result))
    },

    async clearTeamsBindPending(id: string, link: LinkIdentity, uid: string, finishId: string): Promise<void> {
      await db.runTransaction(async (tx) => {
        const doc = bindPendingAt(id).doc(uid)
        const row = (await tx.get(doc)).data?.()
        if (!row || !belongsTo(link, row.linkMadeAt, row.at)) return
        const pending = readTeamsPendingBind(readJson(row.pending))
        if (!pending || pending.finishId !== finishId) return
        await tx.delete(doc)
      })
    },

    async finishTeamsBind(
      link: ShareRecord,
      person: Person,
      state: string,
      finishId: string,
      verified: { tenantId: string; entraObjectId: string; teamsUserId?: string },
      now: Date,
    ): Promise<'ok' | 'refused'> {
      return withReader(db, clock, link.id, link, person.uid, async (tx, current, data) => {
        const pendingDoc = bindPendingAt(link.id).doc(person.uid)
        const row = (await tx.get(pendingDoc)).data?.()
        if (!row || !belongsTo(current, row.linkMadeAt, row.at)) return 'refused'
        const pending = readTeamsPendingBind(readJson(row.pending))
        if (!pending || pending.finishId !== finishId || pending.state !== state || pending.srujaUid !== person.uid || ranOut(pending, now)) return 'refused'
        if (!teamsInstallationActiveFor(current.teams, current.ownerUid, ownershipEpochOf(data))) return 'refused'
        if (current.teams.installationId !== pending.installationId || current.teams.installationGeneration !== pending.installationGeneration) return 'refused'
        if (current.teams.tenantId.toLowerCase() !== verified.tenantId.toLowerCase()) return 'refused'
        const binding: StoredTeamsBinding = {
          srujaUid: person.uid,
          tenantId: current.teams.tenantId.toLowerCase(),
          entraObjectId: verified.entraObjectId.toLowerCase(),
          installationId: current.teams.installationId,
          installationGeneration: current.teams.installationGeneration,
          verified: true,
          verificationSource: 'oidc-signed-binding',
          boundAt: now.toISOString(),
          ...(verified.teamsUserId === undefined ? {} : { teamsUserId: verified.teamsUserId }),
        }
        await tx.set(bindingsAt(link.id).doc(person.uid), madeFor(current, { binding: JSON.stringify(binding), boundAt: now, expiresAt: current.expiresAt }))
        await tx.delete(pendingDoc)
        return 'ok'
      }).then((result) => (result === false ? 'refused' : result))
    },

    async clearTeamsBinding(id: string, link: LinkIdentity, callerUid: string, targetUid: string): Promise<'ok' | 'gone' | 'refused'> {
      return db.runTransaction(async (tx) => {
        const kept = await tx.get(at(id))
        const data = kept.data?.() ?? {}
        if (!kept.exists || !isSameLink(data, link)) return 'gone'
        if (callerUid !== targetUid && data.ownerUid !== callerUid) return 'refused'
        await tx.delete(bindingsAt(id).doc(targetUid))
        await tx.delete(bindPendingAt(id).doc(targetUid))
        return 'ok'
      })
    },

    async teamsBindingFor(link: ShareRecord, uid: string): Promise<StoredTeamsBinding | null> {
      const data = (await at(link.id).get()).data?.()
      if (!data || !isSameLink(data, link) || !isLive(data, clock())) return null
      const current = fromData(link.id, data)
      if (!teamsInstallationActiveFor(current.teams, current.ownerUid, ownershipEpochOf(data))) return null
      const row = (await bindingsAt(link.id).doc(uid).get()).data?.()
      if (!row || !belongsTo(current, row.linkMadeAt, row.boundAt)) return null
      const binding = readStoredTeamsBinding(readJson(row.binding))
      if (!binding || binding.revokedAt !== undefined) return null
      if (binding.installationId !== current.teams.installationId || binding.installationGeneration !== current.teams.installationGeneration) return null
      if (binding.tenantId.toLowerCase() !== current.teams.tenantId.toLowerCase()) return null
      return binding
    },

    async teamsNotifyContext(
      link: ShareRecord,
      sender: Person,
      asked: { linkMadeAt: string; version: number; reviewer: string },
    ): Promise<{ installation: TeamsInstallation; ownershipEpoch: number; recipientUid: string; binding: StoredTeamsBinding; assignmentGeneration: number } | { error: string } | false> {
      return withReader(db, clock, link.id, link, sender.uid, async (tx, current, data, now) => {
        const due = await readTeamsDueInTx(tx, db, current, data, sender.uid, asked, now)
        if ('error' in due) return due
        return {
          installation: due.installation,
          ownershipEpoch: due.ownershipEpoch,
          recipientUid: due.recipientUid,
          binding: due.binding,
          assignmentGeneration: due.assignmentGeneration,
        }
      })
    },

    teamsDeliveryDeps: (link: LinkIdentity, asked: { linkMadeAt: string; version: number; reviewer: string }) =>
      createTeamsDeliveryDeps(db, clock, link, asked),
  }
}
