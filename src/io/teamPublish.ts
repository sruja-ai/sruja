import type { Audience } from './linkAccess.ts'
import type { Landing } from './compare.ts'
import type { TeamHook, TeamLink, TeamShare } from './share.ts'
import { VERSION_HEADER, sharePath } from './shareProtocol.ts'
import { WAIT_ASK, WAIT_SEND, askShareServiceFor, readRefusal, type Reply } from './shareRequest.ts'

/**
 * Puts or replaces a team share: every publish is a version. `lastSeen` is the version this page last saw; where it
 * has seen none (a first make) it is null and no version is named. A publish that says an older one is refused with
 * `version` rather than silently lost. An update also names the audience the person was shown, where it is known, and is
 * refused with `audience` when the link is for other people by now. Needs a fresh Google sign-in and a Firebase ID token.
 */
export async function sendTeamShare(
  id: string,
  share: TeamShare & { audience?: Audience | 'personal'; expectedAudience?: Audience; note: string; summary: string; lastSeen: number | null; landing?: Landing },
  idToken: string,
): Promise<Reply<TeamLink & { version?: number; publishedAt?: string }> | { ok: false; reason: 'publish-access' }> {
  const response = await askShareServiceFor(
    sharePath(id),
    {
      method: 'PUT',
      // The last-seen version rides in If-Match, not the body: it guards the publish, it is not part of the diagram.
      headers: {
        Authorization: `Bearer ${idToken}`,
        'Content-Type': 'application/json',
        ...(share.lastSeen !== null ? { [VERSION_HEADER]: String(share.lastSeen) } : {}),
      },
      body: JSON.stringify({
        // On an update this is what the publisher was shown, not a change. An older service refuses it there.
        audience: share.lastSeen === null ? share.audience : share.expectedAudience,
        title: share.title,
        days: share.days,
        diagram: share.diagram,
        note: share.note,
        summary: share.summary,
        ...(share.landing !== undefined ? { landing: share.landing } : {}),
      }),
    },
    WAIT_SEND,
  )
  if (typeof response === 'string') return { ok: false, reason: response }
  if (!response.ok) {
    const reason = await readRefusal(response)
    // Expired or missing sign-in is 401. A 403 with one of these codes means that this account may not publish, or that a first publish was cancelled.
    if (response.status === 403 && (reason === 'word' || reason === 'restricted')) return { ok: false, reason: 'publish-access' }
    if (response.status === 400 && reason === 'word' && share.lastSeen !== null) return { ok: false, reason: 'bad-answer' }
    return { ok: false, reason }
  }
  const said = (await response.json().catch(() => null)) as Partial<TeamLink & { version?: number; publishedAt?: string }> | null
  return said?.id ? { ok: true, value: said as TeamLink & { version?: number; publishedAt?: string } } : { ok: false, reason: 'bad-answer' }
}

/** Tells a team link on one more channel, given its webhook url. The url is kept by the service alone. */
export async function addTeamHook(id: string, url: string, idToken: string): Promise<Reply<TeamHook>> {
  const response = await askShareServiceFor(
    `${sharePath(id)}/hooks`,
    { method: 'PUT', headers: { Authorization: `Bearer ${idToken}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ url }) },
    WAIT_ASK,
  )
  if (typeof response === 'string') return { ok: false, reason: response }
  if (!response.ok) return { ok: false, reason: await readRefusal(response) }
  const said = (await response.json().catch(() => null)) as Partial<TeamHook> | null
  if (!said || typeof said.n !== 'number' || typeof said.host !== 'string' || typeof said.last4 !== 'string') return { ok: false, reason: 'bad-answer' }
  // A channel just added is on, with nothing yet counted against it.
  return { ok: true, value: { n: said.n, host: said.host, last4: said.last4, failures: typeof said.failures === 'number' ? said.failures : 0, disabled: said.disabled === true } }
}

/** The channels a team link is told on, in the order they were added. Never their urls. */
export async function listTeamHooks(id: string, idToken: string): Promise<Reply<TeamHook[]>> {
  const response = await askShareServiceFor(`${sharePath(id)}/hooks`, { method: 'GET', headers: { Authorization: `Bearer ${idToken}` } }, WAIT_ASK)
  if (typeof response === 'string') return { ok: false, reason: response }
  if (!response.ok) return { ok: false, reason: await readRefusal(response) }
  const body = (await response.json().catch(() => null)) as { hooks?: TeamHook[] } | null
  return Array.isArray(body?.hooks) ? { ok: true, value: body.hooks } : { ok: false, reason: 'bad-answer' }
}

/** Takes one channel away. */
export async function removeTeamHook(id: string, n: number, idToken: string): Promise<Reply<undefined>> {
  const response = await askShareServiceFor(`${sharePath(id)}/hooks/${n}`, { method: 'DELETE', headers: { Authorization: `Bearer ${idToken}` } }, WAIT_ASK)
  if (typeof response === 'string') return { ok: false, reason: response }
  return response.ok ? { ok: true, value: undefined } : { ok: false, reason: await readRefusal(response) }
}

/** Sends a test message to one channel, so its url can be tried without a publish. */
export async function testTeamHook(id: string, n: number, idToken: string): Promise<Reply<undefined>> {
  const response = await askShareServiceFor(`${sharePath(id)}/hooks/${n}`, { method: 'POST', headers: { Authorization: `Bearer ${idToken}` } }, WAIT_ASK)
  if (typeof response === 'string') return { ok: false, reason: response }
  if (!response.ok) return { ok: false, reason: await readRefusal(response) }
  const said = (await response.json().catch(() => null)) as { sent?: unknown } | null
  return said?.sent === true ? { ok: true, value: undefined } : { ok: false, reason: 'bad-answer' }
}
