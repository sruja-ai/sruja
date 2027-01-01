import { fitsSnapshot, snapshotOf } from './changes.ts'
import type { selected } from './diagrams.ts'
import { stillConsented } from './delegation.ts'
import { hostedInput, validDraft, validChange } from '../../../src/io/hostedDraft.ts'
import { digest, ownerGrant, type Context, type Grant, type Selection } from './oauth.ts'

export const drawTool = {
  name: 'draw_diagram',
  title: 'Draw a private draft',
  description: 'Creates a private Sruja architecture draft from the given blocks and connections, and returns a review link for the signed-in user. Use it when the user wants a new diagram. The draft expires after 24 hours. Nothing is published or approved, and existing diagrams stay unchanged. Not for credentials or personal data.',
  inputSchema: hostedInput,
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
}

const lifetime = 24 * 3600_000
const drafts = ({ db }: Context) => db.collection('mcp/drafts/waiting')
const failure = (text: string) => ({ isError: true, content: [{ type: 'text', text }] })

export async function createDraft(input: unknown, grant: Grant, context: Context, base?: NonNullable<Awaited<ReturnType<typeof selected>>>) {
  if (base && !fitsSnapshot(input, base, grant)) return failure('Check baseRevision, new IDs and visible connection endpoints. Read the diagram again before proposing a change.')
  if (!grant.drafts || (!base && !validDraft(input))) return failure('Check block IDs, connection endpoints, text lengths and supported fields.')
  const { db, at, editor } = context
  const body = JSON.stringify(input)
  // Retries in this connection return the same owner-only draft. No agent can replace a draft.
  const id = digest(JSON.stringify([grant.digest, body]))
  const doc = drafts(context).doc(id)
  const access = ownerGrant(db, grant.owner, grant.temporary)
  const quota = db.collection('mcp/draftCounts/waiting').doc(digest(grant.temporary ? 'temporary:' + grant.digest : grant.owner + ':' + Math.floor(at / 3600_000)))
  // `changed` is not `refused`: the connection is sound, but the diagram the proposal read is no longer the current one.
  const outcome = await db.runTransaction(async tx => {
    const current = (await tx.get(access)).data?.()
    if (current?.digest !== grant.digest || current.drafts !== true || grant.until <= at) return 'refused'
    if (!grant.temporary && grant.link && !await stillConsented(tx, grant, db, at)) return 'changed'
    if ((await tx.get(doc)).exists) return 'kept'
    const count = Number((await tx.get(quota)).data?.()?.count ?? 0)
    if (count >= (grant.temporary ? 3 : 20)) return 'refused'
    const until = grant.temporary ? grant.until : at + lifetime
    await tx.set(quota, { count: count + 1, expiresAt: new Date(until) })
    await tx.set(doc, { owner: grant.owner, temporary: !!grant.temporary, body, ...(!grant.temporary && grant.link && { snapshot: snapshotOf(grant) }), until, expiresAt: new Date(until) })
    return 'kept'
  })
  if (grant.temporary) return outcome === 'kept'
    ? { content: [{ type: 'text', text: 'Review and keep a copy in the browser that started this session before ' + new Date(grant.until).toISOString() + ' ' + editor + '/?mcp=1#temporary=' + id }] }
    : failure('Session unavailable or three draft limit reached.')
  if (outcome === 'changed') return failure('The diagram or its access changed while this proposal was made. Read the diagram again before proposing a change.')
  if (outcome !== 'kept') return failure('Check the connection or try again next hour. Up to 20 new drafts per account per hour.')
  return { content: [{ type: 'text', text: 'Open this private draft within 24 hours to review and keep a copy. Sign in with the same Sruja account. ' + editor + '/?mcp=1#draft=' + id }] }
}

export async function readDraft(id: string, owner: string, context: Context, temporary = false) {
  if (!/^[\w-]{43}$/.test(id)) return null
  const row = (await drafts(context).doc(id).get()).data?.()
  if (row?.owner !== owner || row.temporary !== temporary || typeof row.until !== 'number' || row.until <= context.at || typeof row.body !== 'string') return null
  const draft: unknown = JSON.parse(row.body)
  if (temporary && validChange(draft)) return { sampleChange: draft }
  if (!temporary && row.snapshot) {
    const snapshot = row.snapshot as Selection
    if (snapshot.owner !== owner) return null
    if (validChange(draft)) return { change: draft, snapshot }
    return validDraft(draft) ? { drawing: draft, snapshot } : null
  }
  return validDraft(draft) ? draft : null
}
