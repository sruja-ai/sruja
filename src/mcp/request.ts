import { isMcpCallback } from '../io/shareProtocol.ts'
import type { ChangeReview } from './changeReview.ts'
import { validChange, validDraft, type HostedDraft } from '../io/hostedDraft.ts'
import { checkActive, withDeadline } from '../io/requestDeadline.ts'
import { ownerOf, type AuthApi, type SignedIn } from '../io/firebaseAuth.ts'
import { shareServiceAddress, sharingOn } from '../io/shareRequest.ts'
import { mcpServiceAddress } from './serviceAddress.ts'

export class SignInNeeded extends Error {}
export class ConflictError extends Error {}

export type Approval = { request: string; callback: string; state: string }
export type TeamAccess = 'off' | 'owners' | 'delegated' | 'readers'
export type Choices = {
  links: { id: string; title: string; delegated?: boolean }[]
  active: boolean
  teamAccess?: TeamAccess
}
export type WorkspacePolicy = {
  domain: string
  access: TeamAccess
  decisions: boolean
  proposals: boolean
  canManage: boolean
  revision: string
}
export type PolicyUpdate = Pick<WorkspacePolicy, 'access' | 'decisions' | 'proposals' | 'revision'>

const TEAM_ACCESS: readonly TeamAccess[] = ['off', 'owners', 'delegated', 'readers']
const isTeamAccess = (value: unknown): value is TeamAccess => typeof value === 'string' && TEAM_ACCESS.includes(value as TeamAccess)

function validPolicy(value: unknown): WorkspacePolicy {
  if (!value || typeof value !== 'object') throw new Error('Policy unavailable')
  const { domain, access, decisions, proposals, canManage, revision } = value as Record<string, unknown>
  if (typeof domain !== 'string' || !domain.trim() || !isTeamAccess(access)
    || typeof decisions !== 'boolean' || typeof proposals !== 'boolean'
    || typeof canManage !== 'boolean' || typeof revision !== 'string') {
    throw new Error('Policy unavailable')
  }
  return { domain, access, decisions, proposals, canManage, revision }
}
export type Snapshot = {
  readerDecisions?: boolean
  proposalsAllowed?: boolean
  accessRevision?: string
  delegated?: boolean
  link: string
  version: number
  createdAt: number
  diagrams: {
    id: string; name: string; blocks: number; connections: number
    readersEnabled?: boolean
    decisions?: { key: string; target: string; label?: string; statement: string }[]
  }[]
}

export type DiagramSelection = { snapshot: Snapshot; diagram: string; decisionKeys: string[] }
export const MAX_RELATED = 5
export const MAX_DECISIONS = 20

export function restrictsDrafts(snapshot: Snapshot | undefined, related: DiagramSelection[]) {
  return snapshot?.proposalsAllowed === false || related.some(item => item.snapshot.proposalsAllowed === false)
}

function reference({ snapshot, diagram, decisionKeys }: DiagramSelection) {
  const { link, version, createdAt, delegated } = snapshot
  const choice = snapshot.diagrams.find(item => item.id === diagram)
  if (!choice) throw new Error('Choose a diagram')
  if ((delegated && !snapshot.readerDecisions && decisionKeys.length) || !decisionKeys.every(key => choice.decisions?.some(item => item.key === key))) {
    throw new Error('Choose decisions from this diagram')
  }
  return { link, version, createdAt, diagram, ...(delegated && { delegated: true }), ...(decisionKeys.length && { decisionKeys }) }
}

function references(primary: DiagramSelection, related: DiagramSelection[]) {
  const all = [primary, ...related]
  const keys = all.flatMap(item => item.decisionKeys)
  if (keys.length > MAX_DECISIONS || new Set(keys).size !== keys.length) throw new Error('Check selected decisions')
  for (const [index, { snapshot, diagram }] of all.entries()) {
    for (const other of all.slice(0, index)) {
      if (other.snapshot.link !== snapshot.link) continue
      if (other.diagram === diagram || other.snapshot.version !== snapshot.version || other.snapshot.createdAt !== snapshot.createdAt
        || !!other.snapshot.delegated !== !!snapshot.delegated) throw new Error('Choose distinct diagrams from the same published version')
    }
  }
  return { ...reference(primary), ...(related.length && { related: related.map(reference) }) }
}

/** Use exactly the destination displayed to the owner, without URL normalization or a preexisting query. */
export function approvalFor(request: string): Approval | null {
  const params = new URLSearchParams(request)
  const callback = params.get('redirect_uri')
  const state = params.get('state')
  if (!callback || !state?.trim() || state.length > 1024 || params.getAll('state').length !== 1 || params.getAll('redirect_uri').length !== 1) return null
  if (!isMcpCallback(callback)) return null
  return { request, callback, state }
}

/** The hosted assistant that receives the approval, or null for a tool on this computer. It does not prove who asked. */
export function returnsTo({ callback }: Approval): 'Claude' | 'ChatGPT' | null {
  const { origin } = new URL(callback)
  return origin === 'https://claude.ai' ? 'Claude' : origin === 'https://chatgpt.com' ? 'ChatGPT' : null
}

export function approvedRedirect({ callback, state }: Approval, redirect: unknown, issuer: string): string | null {
  if (typeof redirect !== 'string' || !redirect.startsWith(callback + '?') || redirect.includes('#')) return null
  const params = new URL(redirect).searchParams
  if (params.size !== 3 || params.get('iss') !== issuer || params.get('state') !== state || !params.get('code')?.trim()) return null
  return redirect
}

/** Check the account on both sides of each asynchronous boundary, including token refresh in another tab. */
export function requestsFor(auth: AuthApi, user: SignedIn, signal: AbortSignal) {
  const service = shareServiceAddress()
  const check = () => {
    checkActive(signal)
    if (ownerOf(auth.current()) !== ownerOf(user) || !sharingOn(service)) throw new Error('Account unavailable')
  }
  const request = async <T>(path: string, body?: object): Promise<T> => {
    check()
    const token = await auth.idToken()
    check()
    if (!token) throw new SignInNeeded()
    return withDeadline(30_000, [signal], async timed => {
      const response = await fetch(service + '/mcp/' + path, {
        method: body ? 'POST' : 'GET',
        headers: { Authorization: 'Bearer ' + token, ...(body && { 'Content-Type': 'application/json' }) },
        body: body && JSON.stringify(body),
        signal: timed,
        credentials: 'omit', redirect: 'error', cache: 'no-store', referrerPolicy: 'no-referrer',
      })
      if (response.status === 401) throw new SignInNeeded()
      if (response.status === 409) throw new ConflictError('Version conflict')
      if (!response.ok) throw new Error('Request unavailable')
      const result = await response.json() as T
      check()
      return result
    })
  }
  return {
    choices: () => request<Choices>('choices'),
    async diagrams(link: string) {
      const result = await request<Snapshot>('diagrams?link=' + encodeURIComponent(link))
      if (result.link !== link || !Number.isSafeInteger(result.version) || !Number.isSafeInteger(result.createdAt)
        || !Array.isArray(result.diagrams)) throw new Error('Snapshot unavailable')
      return result
    },
    async draft(id: string): Promise<ChangeReview | (HostedDraft & { teamContext?: boolean })> {
      const { draft, change, version, name, base, teamContext } = await request<Record<string, unknown>>('draft?id=' + encodeURIComponent(id))
      if (validChange(change) && typeof name === 'string' && typeof version === 'number' && Number.isSafeInteger(version)) {
        return { change, version, name, base }
      }
      if (!validDraft(draft)) throw new Error('Invalid draft')
      return teamContext === true ? { ...draft, teamContext: true } : draft
    },
    async delegate(snapshot: Snapshot, diagram: string, enabled: boolean) {
      const { link, version, createdAt, accessRevision } = snapshot
      const current = snapshot.diagrams.find(item => item.id === diagram)?.readersEnabled
      if (snapshot.delegated || typeof accessRevision !== 'string' || typeof current !== 'boolean' || current === enabled) throw new Error('Choose an eligible diagram you own')
      const result = await request<{ ok: boolean }>('delegation', { link, version, createdAt, diagram, enabled, accessRevision })
      if (result.ok !== true) throw new Error('Could not confirm access')
    },
    async approve(approval: Approval, snapshot: Snapshot | undefined, diagram: string, drafts = false, decisionKeys: string[] = [], related: DiagramSelection[] = []) {
      if (drafts && restrictsDrafts(snapshot, related)) throw new Error('Team policy prevents drafts with this selection')
      if (related.length > MAX_RELATED || (!snapshot && (!drafts || diagram || decisionKeys.length || related.length))) {
        throw new Error('Choose a primary diagram')
      }
      const result = await request<{ redirect: string }>('approve', {
        request: approval.request, ...(snapshot && references({ snapshot, diagram, decisionKeys }, related)), ...(drafts && { drafts }),
      })
      const url = approvedRedirect(approval, result.redirect, new URL(mcpServiceAddress()).origin)
      if (!url) throw new Error('Unexpected destination')
      return url
    },
    async revoke() {
      const result = await request<{ ok: boolean }>('revoke', {})
      if (result.ok !== true) throw new Error('Disconnect unavailable')
    },
    async policy() {
      return validPolicy(await request<unknown>('policy'))
    },
    async updatePolicy(update: PolicyUpdate) {
      if (!isTeamAccess(update.access) || typeof update.decisions !== 'boolean'
        || typeof update.proposals !== 'boolean' || typeof update.revision !== 'string') {
        throw new Error('Invalid policy update')
      }
      const { access, decisions, proposals, revision } = update
      return validPolicy(await request<unknown>('policy', { access, decisions, proposals, revision }))
    },
  }
}
