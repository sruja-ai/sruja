import { expect } from 'vitest'
import { VERSION_HEADER } from '../../src/io/shareProtocol.ts'
import type { Who } from '../src/http.ts'
import { answer, type Env } from '../src/service.ts'
import { shareRecords } from '../src/shareRecords.ts'
import { digest, editor, scope } from '../src/mcp/oauth.ts'
import { mcp } from '../src/mcp/endpoint.ts'
import { aFakeDb } from './shareDb.ts'

/* The MCP endpoint stood in for, on the in-memory database, driven through the service's own routes. */

export const issuer = 'https://share.example'
export const resource = issuer + '/mcp'
export const link = 'link000000000001'
export const verifier = 'a'.repeat(43)
export const start = Date.UTC(2026, 11, 29)
export const client = 'http://127.0.0.1:4567/callback/nEMKfb-uUN4'
export const form = { 'Content-Type': 'application/x-www-form-urlencoded' }
export const signed = { Origin: editor, Authorization: 'Bearer alice' }
export const diagram = { diagrams: [
  { id: 'first', name: 'Private', model: { nodes: [{ id: 'other', type: 'service', name: 'Secret' }] } },
  { id: 'second', name: 'Checkout', model: {
    nodes: [
      { id: 'a', type: 'service', name: 'Orders', props: { token: 'Secret' } },
      { id: 'b', type: 'database', name: 'Store', notes: 'Secret' },
      { id: 'c', type: 'note', name: 'Secret' },
    ],
    decisions: [
      { id: 'd1', target: 'a', status: 'accepted', statement: 'Use a queue.', link: 'https://private.example', context: 'Secret' },
      { id: 'd2', target: 'ab', status: 'accepted', statement: 'Read the replica.', tradeoffs: 'Secret' },
      { id: 'd3', target: 'diagram', status: 'accepted', statement: 'Run in one region.' },
      { id: 'd4', target: 'c', status: 'accepted', statement: 'Secret note' },
      { id: 'd5', target: 'ac', status: 'accepted', statement: 'Secret edge' },
      { id: 'd6', target: 'removed', status: 'accepted', statement: 'Secret old target' },
      { id: 'd7', target: 'a', status: 'superseded', statement: 'Secret old choice' },
      { id: 'd8', target: 'diagram', status: 'accepted', statement: 'See https://private.example' },
    ],
    edges: [{ id: 'ab', from: 'a', to: 'b', label: 'reads', props: { team: 'Secret' } }, { id: 'ac', from: 'a', to: 'c' }],
  } },
] }

/** A synthetic Workspace account for every name, unless a test gives another sign-in. */
const workspaceSignIn = (uid: string): Who => ({ uid, hd: 'example.org', signInProvider: 'google.com', authTime: start / 1000 })

export function world(signIn: (uid: string) => Who = workspaceSignIn) {
  let at = start
  const db = aFakeDb()
  const setup = db.collection('mcpPolicies').doc('example.org').set({
    admins: ['admin'], access: 'delegated', generation: 'first', decisions: true, proposals: true,
  })
  const env: Env = {
    SHARES: { head: async () => null, get: async () => null, put: async () => {}, delete: async () => {} },
    MCP: { db, issuer, handle: mcp }, ALLOWED_ORIGINS: editor, RECORDS: shareRecords(db, () => new Date(at)),
    verifyFirebase: async uid => signIn(uid),
    clientAddress: () => '192.0.2.1',
  }
  async function call(path: string, body?: unknown, headers: Record<string, string> = {}, method = body === undefined ? 'GET' : 'POST') {
    await setup
    const request = new Request(issuer + path, {
      method, headers: { 'Content-Type': 'application/json', ...headers },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    })
    const response = await answer(request, env, () => at)
    const value = await response.text()
    return { status: response.status, headers: response.headers, body: value ? JSON.parse(value) : null }
  }
  const publish = (version?: number) => call('/s/' + link, { title: 'Shop', days: 30, diagram },
    { ...signed, ...(version ? { [VERSION_HEADER]: String(version) } : {}) }, 'PUT')
  const register = (uri: string) => call('/mcp/register', { redirect_uris: [uri] })
  const choices = () => call('/mcp/choices', undefined, signed)
  const read = (token: string, method = 'tools/call', params: unknown = { name: 'read_diagram' }) =>
    call('/mcp', { method, id: 5, params, jsonrpc: '2.0' }, { Authorization: 'Bearer ' + token })
  async function begin(redirect_uri = client) {
    const { client_id } = (await register(redirect_uri)).body
    const params = { client_id, redirect_uri, response_type: 'code', resource, scope, state: 'state value', code_challenge_method: 'S256', code_challenge: digest(verifier) }
    const request = new URLSearchParams(params).toString()
    const approve = (changes = {}) => call('/mcp/approve', { request, link, version: 1, createdAt: start, diagram: '1', ...changes }, signed)
    return { params, request, approve }
  }
  async function pending() {
    expect((await publish()).status).toBe(201)
    const { params, approve } = await begin()
    const callback = new URL((await approve()).body.redirect)
    const code = callback.searchParams.get('code')!
    const exchange = (changes = {}) => call('/mcp/token', new URLSearchParams({
      grant_type: 'authorization_code', code, code_verifier: verifier, client_id: params.client_id, redirect_uri: client, resource, ...changes,
    }).toString(), form)
    return { callback, code, exchange }
  }
  return { env, db, call, publish, register, choices, read, begin, pending, advance: (ms: number) => { at += ms } }
}

export const proposal = {
  title: 'Orders', proposal: 'Keep each receipt.',
  blocks: [{ id: 'api', type: 'service', name: 'Orders' }, { id: 'db', type: 'database', name: 'Ledger' }],
  connections: [{ from: 'api', to: 'db', interaction: 'writes' }],
}

export async function redeem(w: Pick<ReturnType<typeof world>, 'call'>, request: string, redirect: string) {
  const code = new URL(redirect).searchParams.get('code')!
  return w.call('/mcp/token', new URLSearchParams({
    grant_type: 'authorization_code', code, code_verifier: verifier, client_id: new URLSearchParams(request).get('client_id')!,
    redirect_uri: client, resource,
  }).toString(), form)
}
