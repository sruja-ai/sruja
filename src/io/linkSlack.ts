import { isRecord, isText } from '../model/guards.ts'
import { sharePath } from './shareProtocol.ts'
import { askShareServiceFor, readRefusal, WAIT_ASK, WAIT_READ } from './shareRequest.ts'
import type { Reply } from './shareRequest.ts'

/*
 * What the app asks the share service about a link's Slack workspace, and what comes back: whether one is connected,
 * the page Slack owns where a person picks it, and the answer to one private notice to a reviewer.
 */

/** The Slack workspace a link is connected to, as a sender is told of it: its id and name, and never the token. */
export type SlackConnection = { connected: false; revoked?: true } | { connected: true; workspace: { id: string; name: string; at: string } }

/** What became of a notice, or of an earlier one to the same assignment when `duplicate` is set. */
export type SlackNotice = { state: 'sent' | 'uncertain' | 'sending'; duplicate?: true }

const isTime = (value: unknown): value is string => isText(value) && Number.isFinite(Date.parse(value))

function readConnection(body: unknown): SlackConnection | null {
  if (!isRecord(body) || typeof body.connected !== 'boolean') return null
  if (body.connected === false) return body.revoked === true ? { connected: false, revoked: true } : { connected: false }
  const { workspace } = body
  if (!isRecord(workspace) || !isText(workspace.id) || typeof workspace.name !== 'string' || !isTime(workspace.at)) return null
  return { connected: true, workspace: { id: workspace.id, name: workspace.name, at: workspace.at } }
}

function readNotice(body: unknown): SlackNotice | null {
  if (!isRecord(body) || (body.state !== 'sent' && body.state !== 'uncertain' && body.state !== 'sending')) return null
  return body.duplicate === true ? { state: body.state, duplicate: true } : { state: body.state }
}

/** Only a page of Slack's own is opened for a connect: the service is trusted to say which, not to send the browser anywhere. */
function readConnectPage(body: unknown): { url: string } | null {
  if (!isRecord(body) || !isText(body.url)) return null
  try {
    const page = new URL(body.url)
    return page.protocol === 'https:' && page.hostname === 'slack.com' ? { url: body.url } : null
  } catch {
    return null
  }
}

/** One ask of the Slack routes, answered with what `read` makes of the body or `bad-answer`. */
async function askSlack<T>(path: string, init: RequestInit, read: (body: unknown) => T | null, wait: number): Promise<Reply<T>> {
  const response = await askShareServiceFor(path, init, wait)
  if (typeof response === 'string') return { ok: false, reason: response }
  if (!response.ok) return { ok: false, reason: await readRefusal(response), status: response.status }
  const value = read(await response.json().catch(() => null))
  return value === null ? { ok: false, reason: 'bad-answer' } : { ok: true, value }
}

/** Whether a Slack workspace is connected to the link, and which. Answered only to people who may ask for a review. */
export function fetchSlackConnection(id: string, token: string): Promise<Reply<SlackConnection>> {
  return askSlack(`${sharePath(id)}/slack`, { headers: { Authorization: `Bearer ${token}` } }, readConnection, WAIT_ASK)
}

/** Starts a connect for the owner: the page of Slack's own where the workspace is picked, bound to this link. */
export function startSlackConnect(id: string, token: string): Promise<Reply<{ url: string }>> {
  return askSlack(`${sharePath(id)}/slack`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'connect' }) }, readConnectPage, WAIT_ASK)
}

/** Forgets the workspace the owner connected. Notices already sent stand; no more can be sent. */
export async function disconnectSlack(id: string, token: string): Promise<Reply<undefined>> {
  const response = await askShareServiceFor(`${sharePath(id)}/slack`, { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } }, WAIT_ASK)
  if (typeof response === 'string') return { ok: false, reason: response }
  return response.ok ? { ok: true, value: undefined } : { ok: false, reason: await readRefusal(response), status: response.status }
}

/**
 * Asks that one reviewer of one version be told in Slack. Nothing is sent but on this explicit ask, and the service checks the
 * assignment and the reviewer's access again before it posts. After `no-answer`, `bad-answer` or `unknown` the notice may have gone.
 */
export function notifyReviewerInSlack(id: string, notice: { linkMadeAt: string; version: number; reviewer: string }, token: string): Promise<Reply<SlackNotice>> {
  return askSlack(`${sharePath(id)}/slack`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'notify', ...notice }) }, readNotice, WAIT_READ)
}
