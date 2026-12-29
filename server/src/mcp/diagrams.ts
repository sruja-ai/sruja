import { managePolicy, personalPolicy, workspaceOf, workspacePolicy, type Policy } from './policy.ts'
import { accessRevision, delegate, delegationFor, listed, revision } from './delegation.ts'
import { readDraft } from './drafts.ts'
import { fieldsOf, listOf, modelsOf } from '../../../src/io/directoryEntry.ts'
import { SHARE_ID } from '../../../src/io/shareProtocol.ts'
import { mayRead } from '../accessRules.ts'
import { reply, type Allowed, type Who } from '../http.ts'
import type { ListedShare, ShareRecord, ShareStore, ShareSummary } from '../records.ts'
import { matchesTeam, signInForTeam, signInIsFresh, TEAM_SESSION_MS } from '../routes/reader.ts'
import type { Env } from '../service.ts'
import { approve, connection, digest, editor, jsonOf, ownerGrant, type Context, type DiagramScope, type Selection } from './oauth.ts'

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

function accessible(link: ShareSummary | ListedShare, uid: string, at: number) {
  return link.mode === 'team' && link.expiresAt.getTime() > at && mayRead(link, uid)
}

function eligible(link: ShareSummary | ListedShare, who: Who, at: number) {
  return accessible(link, who.uid, at) && matchesTeam(link, who, at) && signInIsFresh(who, at)
}

// Fetch each selected publication once. Every selected version must still be available,
// even when the caller only asks about the primary diagram.
export async function authorized(store: ShareStore, grant: Selection, { db, at }: Context, who?: Who) {
  const scopes = [grant, ...grant.related ?? []]
  const records = new Map<string, ShareRecord>()
  const policies = new Map<string, Policy>()
  const result = []
  for (const scope of scopes) {
    const record = records.get(scope.link) ?? await store.get(scope.link)
    if (!record?.diagramJson || !accessible(record, grant.owner, at)) return null
    const domain = record.teamDomain ?? ''
    const rules = record.personalTeam ? personalPolicy : policies.get(domain) ?? await workspacePolicy(db, domain)
    if (!record.personalTeam) policies.set(domain, rules)
    if (rules.access === 'off' || (!rules.decisions && scope.decisionKeys?.length) || (!rules.proposals && grant.drafts)
      || revision(record, rules) !== scope.revision
      || record.createdAt.getTime() !== scope.createdAt || (record.version ?? 1) !== scope.version
      || (who && (who.uid !== grant.owner || !eligible(record, who, at)))) return null
    if (scope.delegation) {
      if ((scope.decisionKeys?.length && rules.access !== 'readers') || delegationFor(record, scope.diagram, rules) !== scope.delegation) return null
    } else if (record.ownerUid !== grant.owner) return null
    records.set(scope.link, record)
    result.push({ record, scope })
  }
  return result
}

export type Authorized = NonNullable<Awaited<ReturnType<typeof authorized>>>[number]

export function projected({ record, scope }: Authorized) {
  const diagram = diagrams(record).find(candidate => candidate.id === scope.diagram)
  if (!diagram) return null
  const wanted = new Set(scope.decisionKeys)
  const decisions = diagram.options.filter(item => wanted.has(item.key)).map(({ target, statement }) => ({ target, statement }))
  if (decisions.length !== wanted.size) return null
  return { name: diagram.name, blocks: diagram.blocks, connections: diagram.connections, ...(decisions.length && { decisions }) }
}

export async function selected(store: ShareStore, grant: Selection, context: Context) {
  const items = await authorized(store, grant, context)
  return items?.[0] ? projected(items[0]) : null
}

async function choose(store: ShareStore, who: Who, at: number, input: Record<string, unknown>, workspace: Policy, drafts: boolean) {
  const link = text(input.link)
  const record = SHARE_ID.test(link) && await store.get(link)
  if (!record || !record.diagramJson || !eligible(record, who, at)) return null
  const rules = record.personalTeam ? personalPolicy : workspace
  if (rules.access === 'off' || (drafts && !rules.proposals)) return null
  const diagram = text(input.diagram)
  const delegated = record.ownerUid !== who.uid
  const delegation = delegated ? delegationFor(record, diagram, rules) : undefined
  if (delegated !== (input.delegated === true) || (delegated && !delegation)) return null
  const version = record.version ?? 1
  const createdAt = record.createdAt.getTime()
  const choice = diagrams(record).find(item => item.id === diagram)
  const keys = input.decisionKeys ?? []
  if (version !== input.version || createdAt !== input.createdAt || !choice || !Array.isArray(keys)
    || (((delegated && rules.access !== 'readers') || !rules.decisions) && keys.length) || !keys.every(key => choice.options.some(item => item.key === key))) return null
  const scope: DiagramScope = { link, version, createdAt, diagram, revision: revision(record, rules),
    ...(delegation && { delegation }), ...(keys.length && { decisionKeys: keys }) }
  return { scope, until: record.expiresAt.getTime() }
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
    if (draft && 'snapshot' in draft) {
      // Fetch the original only for the signed-in owner, never for the MCP client.
      const { snapshot } = draft
      const record = (await authorized(store, snapshot, context, who))?.[0]?.record
      if (!record?.diagramJson) return reply(409, allowed)
      if ('drawing' in draft) return reply(200, allowed, { draft: draft.drawing, teamContext: true })
      const { change } = draft
      const entry = modelsOf(JSON.parse(record.diagramJson))[Number(snapshot.diagram)]
      if (!entry?.model) return reply(409, allowed)
      return reply(200, allowed, { change, base: entry.model, version: snapshot.version, name: text(entry.name) || 'Diagram ' + (Number(snapshot.diagram) + 1) })
    }
    return draft ? reply(200, allowed, { draft }) : reply(404, allowed)
  }
  const doc = ownerGrant(db, who.uid)
  const post = request.method === 'POST'
  if (url.pathname === '/mcp/policy' && (post || request.method === 'GET')) {
    return managePolicy(who, context, allowed, post ? await jsonOf(request) : undefined)
  }
  if (post && url.pathname === '/mcp/delegation') {
    return await delegate(await jsonOf(request), who, context) ? reply(200, allowed, { ok: true }) : reply(409, allowed)
  }
  if (post && url.pathname === '/mcp/revoke') {
    await doc.delete()
    return reply(200, allowed, { ok: true })
  }
  const workspace = await workspacePolicy(db, workspaceOf(who))
  if (request.method === 'GET' && url.pathname === '/mcp/choices') {
    const links: { id: string; title: string; delegated?: boolean }[] = (await store.listFor(who.uid))
      .filter(link => link.ownerUid === who.uid && (link.personalTeam || workspace.access !== 'off') && eligible(link, who, at)).map(({ id, title }) => ({ id, title }))
    if ((workspace.access === 'readers' || workspace.access === 'delegated') && who.hd && who.signInProvider === 'google.com' && signInIsFresh(who, at)) {
      for (const row of await store.listedIn(who.hd)) {
        if (row.ownerUid !== who.uid && (workspace.access === 'readers' || row.mcpPolicyRevision === workspace.revision) && eligible(row, who, at)) links.push({ id: row.id, title: row.title, delegated: true })
      }
    }
    const grant = await connection(db, who.uid, at)
    // A linked provider may be unable to publish this diagram, but the same owner
    // must still be able to find and revoke an existing connection. Return no metadata.
    const active = grant && (grant.link ? await selected(store, grant, context) : grant.drafts)
    return reply(200, allowed, { links, active: Boolean(active), ...(workspaceOf(who) && { teamAccess: workspace.access }) })
  }
  const list = request.method === 'GET' && url.pathname === '/mcp/diagrams'
  if (!list && !(post && url.pathname === '/mcp/approve')) return reply(405, allowed)
  const body = post ? await jsonOf(request) : {}
  const link = text(list ? url.searchParams.get('link') : body.link)
  const drafts = body.drafts === true
  if (list) {
    const record = SHARE_ID.test(link) && await store.get(link)
    if (!record || !record.diagramJson || !eligible(record, who, at)) return reply(404, allowed)
    const rules = record.personalTeam ? personalPolicy : workspace
    if (rules.access === 'off') return reply(404, allowed)
    const delegated = record.ownerUid !== who.uid
    const choices = diagrams(record).flatMap(({ id, name, blocks, connections, options }) => {
      const enabled = !!delegationFor(record, id, rules)
      if (delegated && !enabled) return []
      return [{ id, name, blocks: blocks.length, connections: connections.length,
        ...(!delegated && rules.access === 'delegated' && listed(record) && { readersEnabled: enabled }),
        ...((!delegated || rules.access === 'readers') && rules.decisions && options.length && { decisions: options }) }]
    })
    if (!choices.length) return reply(404, allowed)
    return reply(200, allowed, { link, version: record.version ?? 1, createdAt: record.createdAt.getTime(), diagrams: choices,
      ...(!rules.proposals && { proposalsAllowed: false }),
      ...(delegated ? { delegated: true, ...(rules.access === 'readers' && rules.decisions && { readerDecisions: true }) } : listed(record) && rules.access === 'delegated' && { accessRevision: accessRevision(record, rules) }) })
  }
  const related = body.related === undefined ? [] : body.related
  if (!Array.isArray(related) || related.length > 5 || (!link && (related.length || body.delegated))) return reply(400, allowed)
  const inputs = [body, ...related.map(fieldsOf)]
  const ids = new Set<string>()
  let count = 0
  for (const item of inputs) {
    const keys = item.decisionKeys === undefined ? [] : item.decisionKeys
    const id = JSON.stringify([item.link, item.diagram])
    if (ids.has(id) || !Array.isArray(keys) || (!link && keys.length) || keys.length !== new Set(keys).size
      || !keys.every(key => typeof key === 'string')) return reply(400, allowed)
    ids.add(id)
    count += keys.length
  }
  if (count > 20) return reply(400, allowed)
  if (drafts && !link) {
    if (!signInIsFresh(who, at)) return reply(401, allowed)
    const selection = { owner: who.uid, drafts, link: '', version: 0, createdAt: 0, diagram: '', revision: '' }
    const redirect = await approve(text(body.request), selection, context, who.authTime! * 1000 + TEAM_SESSION_MS)
    return redirect ? reply(200, allowed, { redirect }) : reply(400, allowed, { error: 'request' })
  }
  const scopes: DiagramScope[] = []
  let deadline = who.authTime! * 1000 + TEAM_SESSION_MS
  for (const input of inputs) {
    const chosen = await choose(store, who, at, input, workspace, drafts)
    if (!chosen) return reply(409, allowed, { error: 'changed' })
    deadline = Math.min(deadline, chosen.until)
    scopes.push(chosen.scope)
  }
  const selection = { owner: who.uid, drafts, ...scopes[0]!, ...(scopes.length > 1 && { related: scopes.slice(1) }) }
  const redirect = await approve(text(body.request), selection, context, deadline)
  return redirect ? reply(200, allowed, { redirect }) : reply(400, allowed, { error: 'request' })
}
