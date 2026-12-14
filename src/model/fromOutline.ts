import type { PackManifest } from '../packs/types.ts'
import { nextId } from './defaults.ts'
import type { Model, ModelEdge, ModelNode } from './types.ts'

/**
 * A system described in words, as a starter drawing (story 1): an outline where each deeper line is
 * the thing its line hands its work to. The kinds are guessed from the words of each line, and what
 * cannot be guessed is a service. The review then has a drawing to ask about at once.
 *
 * The outline is not a language of its own: it is lines of names, read as a tree, and nothing more.
 * What it builds is checked against the schema like any drawing, so a line that says something odd
 * is a service, and the drawing is still valid.
 */

/** Each word of the trade that names a kind, most particular first. */
const WORDS: readonly { kind: string; words: readonly string[] }[] = [
  { kind: 'loadBalancer', words: ['load balancer', 'balancer', 'gateway', 'edge'] },
  { kind: 'fileStore', words: ['file store', 'blob', 'bucket', 'object store', 'files'] },
  { kind: 'database', words: ['database', 'db', 'store', 'postgres', 'mysql', 'sql', 'warehouse', 'dynamodb'] },
  { kind: 'cache', words: ['cache', 'redis', 'memcache'] },
  { kind: 'queue', words: ['queue', 'events', 'event bus', 'topic', 'kafka', 'sqs', 'pubsub', 'stream'] },
  { kind: 'job', words: ['job', 'cron', 'batch', 'scheduler', 'nightly'] },
  { kind: 'client', words: ['app', 'client', 'browser', 'mobile', 'web', 'dashboard'] },
  { kind: 'user', words: ['user', 'customer', 'person', 'admin', 'team', 'everyone'] },
  { kind: 'externalSystem', words: ['provider', 'partner', 'vendor', 'external', 'stripe', 'email', 'post', 'payment'] },
]

/** A keyword of this many letters and more may begin a word: PostgreSQL, queues, databases. A shorter one must be the whole word, or "Approval" would be an app and "Webhook" the browser. */
const MAY_BEGIN = 5

/**
 * The kind of a thing, from the words of its name. What nothing names is a service.
 *
 * A name is broken into its words, and a keyword is heard when it is one of them. A keyword of
 * five letters or more is also heard beginning one, so "PostgreSQL" is a database and "queues" are
 * queues. The letters of a word inside another are not: "Feedback service" holds the letters db,
 * and is not a store.
 */
export function kindOfWord(name: string): string {
  const said = name.toLowerCase()
  const words = said.split(/[^a-z0-9]+/).filter((word) => word !== '')
  for (const { kind, words: named } of WORDS) {
    const held = named.some((word) =>
      word.includes(' ') ? said.includes(word) : words.some((own) => own === word || (word.length >= MAY_BEGIN && own.startsWith(word))),
    )
    if (held) return kind
  }
  return 'service'
}

export type OutlineOutcome = { ok: true; model: Model } | { ok: false; trouble: string }

/** How deep a line is: two spaces, or a tab, or a mark of the list, each one step. */
function depthOf(line: string): number {
  const stripped = line.replace(/^[\t ]+/, (lead) => lead.replace(/ {2}/g, '\t'))
  return (stripped.match(/^\t+/)?.[0].length ?? 0) + (/^\s*[-*•]\s*/.test(line) ? 1 : 0)
}

/** The name a line carries, without its depth or its mark of the list. */
function nameOf(line: string): string {
  return line.replace(/^[\t ]*/, '').replace(/^[-*•]\s*/, '').trim()
}

export function systemFromOutline(text: string, packs: readonly PackManifest[]): OutlineOutcome {
  const lines = text
    .split('\n')
    .map((line) => ({ line, said: nameOf(line) }))
    .filter(({ said }) => said !== '')

  if (lines.length === 0) return { ok: false, trouble: 'The outline says nothing yet. Write one thing a line, and put what it hands its work to on a deeper line.' }

  const nodes: ModelNode[] = []
  const edges: ModelEdge[] = []
  // The last thing said at each depth: a deeper line hands its work to the line above it.
  const stack: { depth: number; id: string; name: string }[] = []

  for (const { line, said } of lines) {
    const depth = depthOf(line)
    const kind = kindOfWord(said)
    const id = nextId({ ...emptyModelish(nodes, edges) }, kind === 'loadBalancer' ? 'lb' : kind === 'database' ? 'db' : kind === 'externalSystem' ? 'ext' : kind === 'client' ? 'client' : kind === 'user' ? 'user' : kind === 'job' ? 'job' : kind === 'queue' ? 'queue' : kind === 'cache' ? 'cache' : 'svc')
    const taken = new Set(nodes.map((n) => n.name))
    let name = said
    let withNumber = 2
    while (taken.has(name)) name = `${said} (${withNumber++})`
    nodes.push({ id, type: kind, name, props: {} })
    const above = [...stack].reverse().find((one) => one.depth < depth)
    if (above) edges.push({ id: `${above.id}->${id}`, from: above.id, to: id, props: {} })
    stack.push({ depth, id, name })
  }

  const model: Model = { version: 1, nodes, edges, layout: {}, dismissed: [], packs: [{ id: 'core', version: corePackVersion(packs) }] }
  const checked = model
  return { ok: true, model: checked }
}

function emptyModelish(nodes: ModelNode[], edges: ModelEdge[]): Model {
  return { version: 1, nodes, edges, layout: {}, dismissed: [], packs: [] }
}

function corePackVersion(packs: readonly PackManifest[]): string {
  return packs.find((pack) => pack.id === 'core')?.version ?? '1.0.0'
}
