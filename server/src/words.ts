/*
 * The words the service checks and says: how the edit word is kept and compared, which hosts a webhook may name, and
 * the text of the notice a channel is told. Nothing here touches a request or a store.
 */

import type { Landing } from './records.ts'

/** The word as it is kept: its digest, which cannot be read back into the word. */
export async function digest(word: string): Promise<string> {
  const sum = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(word)))
  return [...sum].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

/** Whether two lines of text are the same, in the same time whatever in them is the same. */
export function same(one: string, another: string): boolean {
  let different = one.length ^ another.length
  for (let at = 0; at < Math.max(one.length, another.length); at++) different |= one.charCodeAt(at) ^ another.charCodeAt(at)
  return different === 0
}

/** The chat hosts a webhook may name, and the host suffixes a channel behind a tenant may sit under. */
export const HOOK_HOSTS = ['chat.googleapis.com', 'hooks.slack.com']
export const HOOK_SUFFIXES = ['.webhook.office.com', '.logic.azure.com']

/** Whether a webhook url is one the service will ever post to: it must parse as https, name no port, and its host must be named or sit under a named suffix. */
export function hookHostOk(url: string): boolean {
  try {
    const asked = new URL(url)
    // A channel is spoken to over https alone: an allowed host over plain http would send the webhook's secret
    // path, and whatever the publish says beside it, in the clear.
    if (asked.protocol !== 'https:') return false
    // The default port alone: URL parsing leaves `port` empty for it, so anything else is a connection the service
    // should not open on a host it trusts.
    if (asked.port !== '') return false
    const host = asked.hostname
    return HOOK_HOSTS.some((one) => host === one) || HOOK_SUFFIXES.some((one) => host.endsWith(one))
  } catch {
    return false
  }
}

/** The host of a webhook url, the whole of what any answer says of one beside the last four characters. */
export function hostOf(url: string): string {
  try {
    return new URL(url).hostname
  } catch {
    return ''
  }
}

/**
 * What a channel is told of one publish: the headline with who made it, the note, what changed — the summary's first
 * twenty lines, then a count of the rest — and the link to open the version at, last.
 */
export function hookMessage(input: { title: string; version: number; by: string; note: string; summary: string; link: string }): string {
  const lines = [`${input.title} — v${input.version} by ${input.by}`]
  if (input.note !== '') lines.push(input.note)
  const said = input.summary === '' ? [] : input.summary.split('\n')
  lines.push(...said.slice(0, 20))
  if (said.length > 20) lines.push(`and ${said.length - 20} more changes`)
  lines.push(`Open where it changed: ${input.link}`)
  return lines.join('\n')
}

/** The URL a watcher notice links to: the team link, plus `&d=` and `&b=` when a landing names where it changed. */
export function noticeLink(origin: string, name: string, landing?: Landing): string {
  const base = `${origin}/#s=${encodeURIComponent(name)}`
  if (!landing) return base
  return `${base}&d=${encodeURIComponent(landing.diagram)}${landing.block !== undefined ? `&b=${encodeURIComponent(landing.block)}` : ''}`
}

/**
 * The link a reviewer is told of: the exact version of one link instance, `#s=<id>&v=<version>&m=<linkMadeAt>`, in the same
 * shape the app's own version links take, so what it opens is checked against the time the link was made before anything is imported.
 */
export function reviewNoticeLink(origin: string, name: string, version: number, linkMadeAt: string): string {
  return `${origin}/#s=${encodeURIComponent(name)}&v=${version}&m=${encodeURIComponent(linkMadeAt)}`
}

/**
 * What a reviewer is told of one version, wherever they are told: the version number and the link, and nothing else — no diagram
 * data, note or address. Decisions are made in Sruja, never in reply to this.
 */
export function reviewNoticeMessage(version: number, link: string): string {
  return `Please review version ${version} in Sruja: ${link}`
}

const LANDING_ID = /^[A-Za-z0-9_-]{1,100}$/

/** Keeps only landings whose ids match plain diagram/block ids; anything else is dropped rather than failing publish. */
export function landingOf(raw: unknown): Landing | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const { diagram, block } = raw as { diagram?: unknown; block?: unknown }
  if (typeof diagram !== 'string' || !LANDING_ID.test(diagram)) return undefined
  if (block === undefined) return { diagram }
  if (typeof block !== 'string' || !LANDING_ID.test(block)) return undefined
  return { diagram, block }
}
