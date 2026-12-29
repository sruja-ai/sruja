import { readDraft } from './drafts.ts'
import { fieldsOf, listOf, modelsOf } from '../../../src/io/directoryEntry.ts'
import { SHARE_ID } from '../../../src/io/shareProtocol.ts'
import { mayRead } from '../accessRules.ts'
import { reply, type Allowed, type Who } from '../http.ts'
import type { ShareRecord, ShareStore, ShareSummary } from '../records.ts'
import { matchesTeam, signInForTeam, signInIsFresh, TEAM_SESSION_MS } from '../routes/reader.ts'
import type { Env } from '../service.ts'
import { approve, connection, digest, editor, jsonOf, ownerGrant, type Context, type Selection } from './oauth.ts'

const text = (value: unknown) => typeof value === 'string' ? value : ''

// Use position as an opaque selector within this immutable version. Published files may
// have missing or duplicate diagram IDs. Never spread a stored object into a tool result.
function diagrams(record: ShareRecord) {
  return modelsOf(JSON.parse(record.diagramJson!)).map(({ name, model }, index) => {
    const { nodes, edges, decisions } = fieldsOf(model)
    const blocks = listOf(nodes).flatMap(({ id, type, name }) =>
      text(id) && text(type) && type !== 'note' ? [{ id: text(id), type: text(type), name: text(name) }] : [])
    const ids = new Set(blocks.map(block => block.id))
    const connections = listOf(edges).flatMap(({ id, from, to, label }) =>
      ids.has(text(from)) && ids.has(text(to)) ? [{ id: text(id), from: text(from), to: text(to), label: text(label) }] : [])
    const names = new Map(blocks.map(block => [block.id, block.name.slice(0, 100)]))
    const targets = new Map([['diagram', 'Whole diagram']])
    const register = (id: string, label: string) => {
      if (id) targets.set(id, targets.has(id) ? '' : label)
    }
    for (const block of blocks) register(block.id, 'Block · ' + names.get(block.id))
    for (const edge of connections) register(edge.id, 'Connection · ' + names.get(edge.from) + ' → ' + names.get(edge.to))
    // Bind consent to the exact text shown. Keep only opaque keys on the grant, never the decision or its ADR.
    const options = listOf(decisions).flatMap(({ status, target, statement }, position) => {
      if (status !== 'accepted' || typeof target !== 'string' || !targets.get(target)
        || typeof statement !== 'string' || !statement.trim() || statement.length > 2048 || /https?:\/\//i.test(statement)) return []
      const key = digest(JSON.stringify([record.id, record.createdAt.getTime(), record.version ?? 1, index, position, target, statement]))
      return [{ key, target, label: targets.get(target), statement }]
    })
    return { options, id: String(index), name: text(name) || 'Diagram ' + (index + 1), blocks, connections }
  })
}

function owned(link: ShareSummary, uid: string, at: number) {
  return link.mode === 'team' && link.ownerUid === uid && link.expiresAt.getTime() > at && mayRead(link, uid)
}

function eligible(link: ShareSummary, who: Who, at: number) {
  return owned(link, who.uid, at) && matchesTeam(link, who, at) && signInIsFresh(who, at)
}

const revision = (record: ShareRecord) => JSON.stringify([record.ownershipEpoch ?? 0, record.access?.revision ?? ''])

export async function selected(store: ShareStore, grant: Selection, at: number) {
  const record = await store.get(grant.link)
  if (!record?.diagramJson || !owned(record, grant.owner, at) || revision(record) !== grant.revision
      || record.createdAt.getTime() !== grant.createdAt || (record.version ?? 1) !== grant.version) return null
  const diagram = diagrams(record).find(candidate => candidate.id === grant.diagram)
  if (!diagram) return null
  const wanted = new Set(grant.decisionKeys)
  const decisions = diagram.options.filter(item => wanted.has(item.key)).map(({ target, statement }) => ({ target, statement }))
  if (decisions.length !== wanted.size) return null
  return { name: diagram.name, blocks: diagram.blocks, connections: diagram.connections, ...(decisions.length && { decisions }) }
}

export async function consent(request: Request, url: URL, env: Env, allowed: Allowed, context: Context) {
  const { db, at } = context
  const store = env.RECORDS!
  if (allowed?.origin !== editor) return reply(403, null)
  const who = await signInForTeam(request, env, at)
  if (!who || who === 'refused') return reply(401, allowed, { error: 'sign-in' })
  if (request.method === 'GET' && url.pathname === '/mcp/draft') {
    if (!signInIsFresh(who, at)) return reply(401, allowed)
    const draft = await readDraft(text(url.searchParams.get('id')), who.uid, context)
    if (draft && 'change' in draft) {
      // Fetch the original only for the signed-in owner, never for the MCP client.
      const { snapshot, change } = draft
      const record = await store.get(snapshot.link)
      if (!record?.diagramJson || !eligible(record, who, at) || revision(record) !== snapshot.revision
        || record.createdAt.getTime() !== snapshot.createdAt || (record.version ?? 1) !== snapshot.version) return reply(409, allowed)
      const entry = modelsOf(JSON.parse(record.diagramJson))[Number(snapshot.diagram)]
      if (!entry?.model) return reply(409, allowed)
      return reply(200, allowed, { change, base: entry.model, version: snapshot.version, name: text(entry.name) || 'Diagram ' + (Number(snapshot.diagram) + 1) })
    }
    return draft ? reply(200, allowed, { draft }) : reply(404, allowed)
  }
  const doc = ownerGrant(db, who.uid)
  const post = request.method === 'POST'
  if (post && url.pathname === '/mcp/revoke') {
    await doc.delete()
    return reply(200, allowed, { ok: true })
  }
  if (request.method === 'GET' && url.pathname === '/mcp/choices') {
    const links = (await store.listFor(who.uid)).filter(link => eligible(link, who, at)).map(({ id, title }) => ({ id, title }))
    const grant = await connection(db, who.uid, at)
    // A linked provider may be unable to publish this diagram, but the same owner
    // must still be able to find and revoke an existing connection. Return no metadata.
    const active = grant && (grant.link ? await selected(store, grant, at) : grant.drafts)
    return reply(200, allowed, { links, active: Boolean(active) })
  }
  const list = request.method === 'GET' && url.pathname === '/mcp/diagrams'
  if (!list && !(post && url.pathname === '/mcp/approve')) return reply(405, allowed)
  const body = post ? await jsonOf(request) : {}
  const link = text(list ? url.searchParams.get('link') : body.link)
  const drafts = body.drafts === true
  const decisionKeys = body.decisionKeys === undefined ? [] : body.decisionKeys
  if (!Array.isArray(decisionKeys) || decisionKeys.length > 20 || (!link && decisionKeys.length)
    || !decisionKeys.every(key => typeof key === 'string') || new Set(decisionKeys).size !== decisionKeys.length) {
    return reply(400, allowed, { error: 'decisions' })
  }
  if (post && drafts && !link) {
    if (!signInIsFresh(who, at)) return reply(401, allowed)
    const selection = { owner: who.uid, drafts, link: '', version: 0, createdAt: 0, diagram: '', revision: '' }
    const redirect = await approve(text(body.request), selection, context, who.authTime! * 1000 + TEAM_SESSION_MS)
    return redirect ? reply(200, allowed, { redirect }) : reply(400, allowed, { error: 'request' })
  }
  const record = SHARE_ID.test(link) && await store.get(link)
  if (!record || !record.diagramJson || !eligible(record, who, at)) return reply(404, allowed, { error: 'link' })
  const version = record.version ?? 1
  const createdAt = record.createdAt.getTime()
  const choices = diagrams(record)
  if (list) {
    return reply(200, allowed, { link, version, createdAt, diagrams: choices.map(({ id, name, blocks, connections, options }) =>
      ({ id, name, blocks: blocks.length, connections: connections.length, ...(options.length && { decisions: options }) })) })
  }
  const choice = choices.find(({ id }) => id === body.diagram)
  if (version !== body.version || createdAt !== body.createdAt || !choice
    || !decisionKeys.every(key => choice.options.some(option => option.key === key))) {
    return reply(409, allowed, { error: 'changed' })
  }
  const selection = { ...(decisionKeys.length && { decisionKeys }), owner: who.uid, drafts, link, version, createdAt, diagram: text(body.diagram), revision: revision(record) }
  const deadline = Math.min(record.expiresAt.getTime(), who.authTime! * 1000 + TEAM_SESSION_MS)
  const redirect = await approve(text(body.request), selection, context, deadline)
  return redirect ? reply(200, allowed, { redirect }) : reply(400, allowed, { error: 'request' })
}
