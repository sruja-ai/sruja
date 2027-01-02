import { isRecord, isText } from '../model/guards.ts'
import { signalSlackConnection } from './slackConnectionChange.ts'
export { slackFinishIn } from './slackFinishAddress.ts'
import { sharePath } from './shareProtocol.ts'
import { askShareServiceFor, readRefusal, WAIT_ASK, WAIT_READ } from './shareRequest.ts'
import type { Refusal, Reply } from './shareRequest.ts'
import type { withToken } from './withToken.ts'

/*
 * What the app asks the share service about a link's Slack workspace, and what comes back: whether one is connected, the page Slack
 * owns where a person picks it, the owner's finishing of a connect in the window Slack sent back, and the answer to one private
 * notice to a reviewer.
 */

/** The Slack workspace a link is connected to, as a sender is told of it: its id and name, and never the token. */
export type SlackConnection = { connected: false; requestsFiles?: true; revoked?: true; available?: string } | { connected: true; previews?: true; workspace: { id: string; name: string; at: string } }

/** What became of a notice, or of an earlier one to the same assignment when `duplicate` is set. */
export type SlackNotice = { state: 'sent' | 'uncertain' | 'sending'; duplicate?: true; preview?: boolean }

/** The hand-off Slack's callback sends into the app, in the fragment alone: the link, Slack's code and the state the owner's connect started. */
export type SlackFinishHandoff = { link: string; code: string; state: string }

/**
 * What came of finishing a connect in the window Slack sent back. The words are chosen where they are read. With nobody signed in
 * the hand-off stays, so that signing in as the owner can finish it.
 */
export type SlackFinishOutcome = { kind: 'connected'; workspace: string; workspaceId?: string } | { kind: 'refused'; reason: Refusal; status?: number } | { kind: 'signed-out'; handoff: SlackFinishHandoff }

const isTime = (value: unknown): value is string => isText(value) && Number.isFinite(Date.parse(value))

function readConnection(body: unknown): SlackConnection | null {
  if (!isRecord(body) || typeof body.connected !== 'boolean') return null
  if (body.connected === false) return {
    connected: false, ...(body.requestsFiles === true ? { requestsFiles: true } : {}), ...(body.revoked === true ? { revoked: true } : {}), ...(isText(body.available) ? { available: body.available } : {}),
  }
  const { workspace } = body
  if (!isRecord(workspace) || !isText(workspace.id) || typeof workspace.name !== 'string' || !isTime(workspace.at)) return null
  return { connected: true, ...(body.previews === true ? { previews: true } : {}), workspace: { id: workspace.id, name: workspace.name, at: workspace.at } }
}

function readNotice(body: unknown): SlackNotice | null {
  if (!isRecord(body) || (body.state !== 'sent' && body.state !== 'uncertain' && body.state !== 'sending')) return null
  return body.duplicate === true ? { state: body.state, duplicate: true } : { state: body.state, ...(typeof body.preview === 'boolean' ? { preview: body.preview } : {}) }
}

function readConnected(body: unknown): { workspace: string; workspaceId?: string } | null {
  if (!isRecord(body) || body.connected !== true || !isRecord(body.workspace) || typeof body.workspace.name !== 'string') return null
  return isText(body.workspace.id) ? { workspace: body.workspace.name, workspaceId: body.workspace.id } : { workspace: body.workspace.name }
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

export function attachSlackWorkspace(id: string, token: string): Promise<Reply<{ workspace: string; workspaceId?: string }>> {
  return askSlack(sharePath(id) + '/slack', { method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'use-workspace' }) }, readConnected, WAIT_READ)
}

/** Starts a connect for the owner: the page of Slack's own where the workspace is picked, bound to this link. */
export function startSlackConnect(id: string, token: string): Promise<Reply<{ url: string }>> {
  return askSlack(`${sharePath(id)}/slack`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'connect' }) }, readConnectPage, WAIT_ASK)
}

/**
 * Finishes a connect in the window Slack sent back, from the session that started it. The service spends Slack's code only here, and
 * only for the owner whose connect it was: the workspace is not connected unless this account owns the link and Slack's approver holds
 * this account's address.
 */
export async function finishSlackConnect(link: string, code: string, state: string, token: string): Promise<Reply<{ workspace: string; workspaceId?: string }>> {
  const reply = await askSlack(`${sharePath(link)}/slack`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'finish', code, state }) }, readConnected, WAIT_READ)
  if (reply.ok) signalSlackConnection(link)
  return reply
}

/** What the service's answer to a finished connect came to, without its words. `handoff` is what to try again once the owner is signed in. */
export function slackFinishOutcome(reply: Awaited<ReturnType<typeof withToken<{ workspace: string; workspaceId?: string }>>>, handoff: SlackFinishHandoff): SlackFinishOutcome {
  if (reply === null) return { kind: 'signed-out', handoff }
  return reply.ok ? { kind: 'connected', workspace: reply.value.workspace, ...(reply.value.workspaceId ? { workspaceId: reply.value.workspaceId } : {}) } : { kind: 'refused', reason: reply.reason, ...(reply.status === undefined ? {} : { status: reply.status }) }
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
export function notifyReviewerInSlack(id: string, notice: { linkMadeAt: string; version: number; reviewer: string; preview?: true; animated?: true }, token: string): Promise<Reply<SlackNotice>> {
  return askSlack(`${sharePath(id)}/slack`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'notify', ...notice }) }, readNotice, notice.preview ? 40_000 : WAIT_READ)
}
