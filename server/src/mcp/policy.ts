import { randomUUID } from 'node:crypto'
import { fieldsOf } from '../../../src/io/directoryEntry.ts'
import { type Who, reply, type Allowed } from '../http.ts'
import { signInIsFresh } from '../routes/reader.ts'
import type { ShareDb } from '../shareDb.ts'
import { digest, type Context } from './oauth.ts'

type Access = 'off' | 'owners' | 'delegated' | 'readers'
type Settings = { access: Access; decisions: boolean; proposals: boolean }
export type Policy = Settings & { revision: string }

const modes = ['off', 'owners', 'delegated', 'readers']
const disabled: Settings = { access: 'off', decisions: false, proposals: false }
const valid = (data: Record<string, unknown>): data is Settings & Record<string, unknown> =>
  typeof data.access === 'string' && modes.includes(data.access) && typeof data.decisions === 'boolean' && typeof data.proposals === 'boolean'

export function policy(data: Record<string, unknown>): Policy {
  const settings = valid(data) && typeof data.generation === 'string' && data.generation
    ? { access: data.access, decisions: data.decisions, proposals: data.proposals } : disabled
  return { ...settings, revision: digest(JSON.stringify([data.generation, settings])) }
}

// Only server-provisioned Workspace UIDs can administer policy. No diagram field,
// publishing role or client-supplied Workspace name confers this authority.
export const policyDoc = (db: ShareDb, domain: string) => db.collection('mcpPolicies').doc(domain)
const admin = (data: Record<string, unknown>, uid: string) => Array.isArray(data.admins) && data.admins.includes(uid)
export const workspaceOf = (who: Who) => who.signInProvider === 'google.com' ? who.hd : undefined

export async function workspacePolicy(db: ShareDb, domain: string | undefined): Promise<Policy> {
  if (!domain) return policy({})
  return policy((await policyDoc(db, domain).get()).data?.() ?? {})
}

export const personalPolicy: Policy = { access: 'owners', decisions: true, proposals: true, revision: 'personal' }

export async function managePolicy(who: Who, context: Context, allowed: Allowed, input?: Record<string, unknown>) {
  const domain = workspaceOf(who)
  if (!domain || !signInIsFresh(who, context.at)) return reply(403, allowed)
  const ref = policyDoc(context.db, domain)
  if (!input) {
    const data = (await ref.get()).data?.() ?? {}
    return reply(200, allowed, { domain, ...policy(data), canManage: admin(data, who.uid) })
  }
  const revision = input.revision
  if (!valid(input) || typeof revision !== 'string') return reply(400, allowed)
  return context.db.runTransaction(async tx => {
    const data = fieldsOf((await tx.get(ref)).data?.())
    if (!admin(data, who.uid)) return reply(403, allowed)
    if (policy(data).revision !== revision) return reply(409, allowed)
    const next = { access: input.access, decisions: input.decisions, proposals: input.proposals,
      generation: randomUUID(), updatedBy: who.uid, updatedAt: new Date(context.at) }
    tx.update(ref, next)
    return reply(200, allowed, { domain, ...policy(next), canManage: true })
  })
}
