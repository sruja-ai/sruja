import { validChange, validDraft } from '../io/hostedDraft.ts'
import { checkActive, withDeadline } from '../io/requestDeadline.ts'
import { ownerOf, type AuthApi, type SignedIn } from '../io/firebaseAuth.ts'
import { shareServiceAddress, sharingOn } from '../io/shareRequest.ts'

export class SignInNeeded extends Error {}

export type Approval = { request: string; callback: string; state: string }
export type Choices = { links: { id: string; title: string }[]; active: boolean }
export type Snapshot = {
  link: string
  version: number
  createdAt: number
  diagrams: {
    id: string; name: string; blocks: number; connections: number
    decisions?: { key: string; target: string; label?: string; statement: string }[]
  }[]
}

const loopback = /^http:\/\/(?:localhost|127\.0\.0\.1|\[::1\]):([1-9]\d{0,4})\/(?:oauth\/)?callback(?:\/[A-Za-z0-9_-]{1,128})?$/

/** Use exactly the destination displayed to the owner, without URL normalization or a preexisting query. */
export function approvalFor(request: string): Approval | null {
  const params = new URLSearchParams(request)
  const callback = params.get('redirect_uri')
  const state = params.get('state')
  if (!callback || !state?.trim() || state.length > 1024 || params.getAll('state').length !== 1 || params.getAll('redirect_uri').length !== 1) return null
  const port = loopback.exec(callback)?.[1]
  if (callback !== 'https://claude.ai/api/mcp/auth_callback' && (!port || Number(port) > 65535 || new URL(callback).href !== callback)) return null
  return { request, callback, state }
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
    async draft(id: string) {
      const { draft, change, version, name, base } = await request<Record<string, unknown>>('draft?id=' + encodeURIComponent(id))
      if (validChange(change) && typeof name === 'string' && typeof version === 'number' && Number.isSafeInteger(version)) {
        return { change, version, name, base }
      }
      if (!validDraft(draft)) throw new Error('Invalid draft')
      return draft
    },
    async approve(approval: Approval, snapshot: Snapshot | undefined, diagram: string, drafts = false, decisionKeys: string[] = []) {
      const { link, version, createdAt, diagrams } = snapshot ?? { diagrams: [] }
      const choice = diagrams.find(item => item.id === diagram)
      if (snapshot ? !choice : !drafts) throw new Error('Choose a diagram')
      if (decisionKeys.length > 20 || new Set(decisionKeys).size !== decisionKeys.length || !decisionKeys.every(key => choice?.decisions?.some(item => item.key === key))) {
        throw new Error('Choose decisions from this diagram')
      }
      const result = await request<{ redirect: string }>('approve', {
        request: approval.request, ...(snapshot && { link, version, createdAt, diagram }), ...(drafts && { drafts }),
        ...(decisionKeys.length && { decisionKeys }),
      })
      const url = approvedRedirect(approval, result.redirect, new URL(service).origin)
      if (!url) throw new Error('Unexpected destination')
      return url
    },
    async revoke() {
      const result = await request<{ ok: boolean }>('revoke', {})
      if (result.ok !== true) throw new Error('Disconnect unavailable')
    },
  }
}
