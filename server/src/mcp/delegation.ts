import { policy, policyDoc, type Policy } from './policy.ts'
import { randomUUID } from 'node:crypto'
import { fieldsOf, modelsOf } from '../../../src/io/directoryEntry.ts'
import { SHARE_ID } from '../../../src/io/shareProtocol.ts'
import { mayRead } from '../accessRules.ts'
import type { Who } from '../http.ts'
import type { ShareRecord } from '../records.ts'
import { matchesTeam, signInIsFresh } from '../routes/reader.ts'
import { fromData, readerBinding, readJson } from '../shareDocs.ts'
import { digest, type Context } from './oauth.ts'

export const revision = (record: ShareRecord, rules: Policy) => JSON.stringify([rules.revision, record.ownershipEpoch ?? 0, record.access?.revision ?? ''])
export const listed = (record: ShareRecord) => !record.personalTeam && !!record.teamDomain && record.listedDomain === record.teamDomain
function permissions(record: ShareRecord, rules: Policy) {
  const data = fieldsOf(readJson(record.mcpReaders))
  return data.revision === rules.revision && data.binding === readerBinding(record) ? fieldsOf(data.diagrams) : {}
}
export const accessRevision = (record: ShareRecord, rules: Policy) => digest(JSON.stringify([revision(record, rules), record.listingId, record.mcpReaders ?? '']))

export function delegationFor(record: ShareRecord, diagram: string, rules: Policy) {
  if (!listed(record)) return undefined
  if (rules.access === 'readers') return record.listingId ?? 'listed'
  if (rules.access !== 'delegated') return undefined
  const value = permissions(record, rules)[diagram]
  return typeof value === 'string' && value.length === 36 ? value : undefined
}

// The owner enables only topology for a single listed version. Never bind a pending
// reader address here. The reader must already have access through the team link.
export async function delegate(body: Record<string, unknown>, who: Who, { db, at }: Context) {
  const { link, diagram, enabled } = body
  if (typeof link !== 'string' || !SHARE_ID.test(link) || typeof diagram !== 'string'
    || !/^(0|[1-9][0-9]{0,5})$/.test(diagram) || typeof enabled !== 'boolean') return false
  const doc = db.collection('shares').doc(link)
  return db.runTransaction(async tx => {
    const data = (await tx.get(doc)).data?.()
    if (!data) return false
    const record = fromData(link, data)
    if (!who.hd) return false
    const rules = policy((await tx.get(policyDoc(db, who.hd))).data?.() ?? {})
    if (rules.access !== 'delegated' || !listed(record) || record.mode !== 'team' || record.ownerUid !== who.uid || !record.diagramJson
      || !matchesTeam(record, who, at) || !signInIsFresh(who, at) || !mayRead(record, who.uid)
      || record.expiresAt.getTime() <= at || (record.version ?? 1) !== body.version
      || record.createdAt.getTime() !== body.createdAt || accessRevision(record, rules) !== body.accessRevision
      || !modelsOf(JSON.parse(record.diagramJson))[Number(diagram)]) return false
    const readers = permissions(record, rules)
    if (enabled) readers[diagram] = randomUUID()
    else delete readers[diagram]
    tx.update(doc, { mcpReaders: Object.keys(readers).length ? JSON.stringify({ revision: rules.revision, binding: readerBinding(record), diagrams: readers }) : db.deleteField })
    return true
  })
}
