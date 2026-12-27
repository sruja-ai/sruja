import { isRecord, isText } from '../model/guards.ts'
import { sharePath } from './shareProtocol.ts'
import { askShareServiceFor, readRefusal, WAIT_ASK, WAIT_READ } from './shareRequest.ts'
import type { Refusal, Reply } from './shareRequest.ts'
import type { TeamsFinishHandoff } from './teamsFinishAddress.ts'
import { withToken } from './withToken.ts'

/*
 * Client requests for private Microsoft Teams review notifications (#1079).
 * Never stores secrets, tokens, or Entra object IDs in the browser.
 */

// Kept here, not in `shareRequest.ts`, because that file loads at startup for everyone and this one only when Teams is used.
const TEAMS_REFUSALS: readonly Refusal[] = [
  'teams-unmapped', 'teams-binding-unverified', 'teams-binding-revoked', 'teams-tenant-mismatch', 'teams-account-mismatch',
  'teams-guest', 'teams-bot', 'teams-disabled', 'teams-email-mismatch', 'teams-lookup-unavailable',
  'teams-limited', 'teams-refused', 'teams-not-installed', 'installation-inactive', 'installation-revoked',
  'installation-disconnected', 'installation-stale', 'ownership-changed', 'assignment-stale', 'reviewer-access-lost',
  'authorization-revoked', 'untrusted-service-url', 'installer-binding-missing', 'installer-binding-unverified', 'installer-owner-mismatch',
  'pre-send-guard-unavailable', 'pre-send-guard-error',
]

export type TeamsBindingState = { bound: false } | { bound: true; boundAt: string }

export type TeamsConnection =
  | { connected: false; revoked?: true; tenantId?: string; myBinding: TeamsBindingState }
  | { connected: true; installation?: { id: string; tenantId: string; at: string }; myBinding: TeamsBindingState }

export type TeamsNotice = { state: 'sent' | 'uncertain' | 'sending'; duplicate?: true }

export type TeamsFinishOutcome =
  | { kind: 'connected'; tenantId: string }
  | { kind: 'bound' }
  | { kind: 'refused'; purpose: TeamsFinishHandoff['purpose']; reason: Refusal; status?: number }
  | { kind: 'signed-out'; handoff: TeamsFinishHandoff }

const isTime = (value: unknown): value is string => isText(value) && Number.isFinite(Date.parse(value))

function readBinding(value: unknown): TeamsBindingState {
  if (isRecord(value) && value.bound === true && isTime(value.boundAt)) {
    return { bound: true, boundAt: value.boundAt }
  }
  return { bound: false }
}

function readConnection(body: unknown): TeamsConnection | null {
  if (!isRecord(body) || typeof body.connected !== 'boolean') return null
  const myBinding = readBinding(body.myBinding)
  if (!body.connected) {
    return {
      connected: false,
      ...(body.revoked === true ? { revoked: true as const } : {}),
      ...(isText(body.tenantId) ? { tenantId: body.tenantId } : {}),
      myBinding,
    }
  }
  const { installation } = body
  if (installation === undefined) return { connected: true, myBinding }
  if (!isRecord(installation) || !isText(installation.id) || !isText(installation.tenantId) || !isTime(installation.at)) {
    return null
  }
  return {
    connected: true,
    installation: { id: installation.id, tenantId: installation.tenantId, at: installation.at },
    myBinding,
  }
}

function readNotice(body: unknown): TeamsNotice | null {
  if (!isRecord(body) || (body.state !== 'sent' && body.state !== 'uncertain' && body.state !== 'sending')) return null
  return body.duplicate === true ? { state: body.state, duplicate: true } : { state: body.state }
}

function readAuthPage(body: unknown): { url: string } | null {
  if (!isRecord(body) || !isText(body.url)) return null
  try {
    const page = new URL(body.url)
    return page.protocol === 'https:' && page.hostname === 'login.microsoftonline.com' ? { url: body.url } : null
  } catch {
    return null
  }
}

function readConnected(body: unknown): { tenantId: string } | null {
  return isRecord(body) && body.connected === true && isRecord(body.installation) && isText(body.installation.tenantId)
    ? { tenantId: body.installation.tenantId }
    : null
}

function readBound(body: unknown): { bound: true } | null {
  return isRecord(body) && body.bound === true ? { bound: true } : null
}

async function askTeams<T>(path: string, init: RequestInit, read: (body: unknown) => T | null, wait: number): Promise<Reply<T>> {
  const response = await askShareServiceFor(path, init, wait)
  if (typeof response === 'string') return { ok: false, reason: response }
  if (!response.ok) return { ok: false, reason: await readRefusal(response, TEAMS_REFUSALS), status: response.status }
  const value = read(await response.json().catch(() => null))
  return value === null ? { ok: false, reason: 'bad-answer' } : { ok: true, value }
}

export function fetchTeamsConnection(id: string, token: string): Promise<Reply<TeamsConnection>> {
  return askTeams(`${sharePath(id)}/teams`, { headers: { Authorization: `Bearer ${token}` } }, readConnection, WAIT_ASK)
}

export function startTeamsConnect(id: string, tenantId: string, token: string): Promise<Reply<{ url: string }>> {
  return askTeams(
    `${sharePath(id)}/teams`,
    { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'connect', tenantId }) },
    readAuthPage,
    WAIT_ASK,
  )
}

export function finishTeamsConnect(link: string, code: string, state: string, token: string): Promise<Reply<{ tenantId: string }>> {
  return askTeams(
    `${sharePath(link)}/teams`,
    { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'finish', code, state }) },
    readConnected,
    WAIT_READ,
  )
}

export function startTeamsBind(id: string, token: string): Promise<Reply<{ url: string }>> {
  return askTeams(
    `${sharePath(id)}/teams`,
    { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'bind-start' }) },
    readAuthPage,
    WAIT_ASK,
  )
}

export function finishTeamsBind(link: string, code: string, state: string, token: string): Promise<Reply<{ bound: true }>> {
  return askTeams(
    `${sharePath(link)}/teams`,
    { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'bind-finish', code, state }) },
    readBound,
    WAIT_READ,
  )
}

export function teamsFinishOutcome(
  reply: Awaited<ReturnType<typeof withToken<{ tenantId: string } | { bound: true }>>>,
  handoff: TeamsFinishHandoff,
): TeamsFinishOutcome {
  if (reply === null) return { kind: 'signed-out', handoff }
  if (!reply.ok) {
    return { kind: 'refused', purpose: handoff.purpose, reason: reply.reason, ...(reply.status === undefined ? {} : { status: reply.status }) }
  }
  return 'tenantId' in reply.value ? { kind: 'connected', tenantId: reply.value.tenantId } : { kind: 'bound' }
}

export async function disconnectTeams(id: string, token: string): Promise<Reply<undefined>> {
  const response = await askShareServiceFor(`${sharePath(id)}/teams`, { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } }, WAIT_ASK)
  if (typeof response === 'string') return { ok: false, reason: response }
  return response.ok ? { ok: true, value: undefined } : { ok: false, reason: await readRefusal(response, TEAMS_REFUSALS), status: response.status }
}

export async function unbindTeamsAccount(id: string, token: string): Promise<Reply<undefined>> {
  const response = await askShareServiceFor(
    `${sharePath(id)}/teams`,
    { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'unbind' }) },
    WAIT_ASK,
  )
  if (typeof response === 'string') return { ok: false, reason: response }
  return response.ok ? { ok: true, value: undefined } : { ok: false, reason: await readRefusal(response, TEAMS_REFUSALS), status: response.status }
}

export function notifyReviewerInTeams(id: string, notice: { linkMadeAt: string; version: number; reviewer: string }, token: string): Promise<Reply<TeamsNotice>> {
  return askTeams(
    `${sharePath(id)}/teams`,
    { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'notify', ...notice }) },
    readNotice,
    WAIT_READ,
  )
}

export async function completeTeamsHandoff(finish: TeamsFinishHandoff): Promise<TeamsFinishOutcome> {
  const reply = await withToken<{ tenantId: string } | { bound: true }>((token) =>
    finish.purpose === 'connect'
      ? finishTeamsConnect(finish.link, finish.code, finish.state, token)
      : finishTeamsBind(finish.link, finish.code, finish.state, token),
  )
  return teamsFinishOutcome(reply, finish)
}
