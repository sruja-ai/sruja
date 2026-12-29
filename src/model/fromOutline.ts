import type { PackManifest } from '../packs/types.ts'
import { freshConnectionProps } from './connectionDefaults.ts'
import { OUTLINE_SOURCE } from './evidence.ts'
import { withCall } from './connections.ts'
import type { Interaction } from './connections.ts'
import { idPrefix, nextId } from './defaults.ts'
import type { EvidenceRecord, Model, ModelEdge, ModelNode } from './types.ts'

/**
 * A system described in words, as a starter drawing (story 1): an outline where each deeper line is
 * the thing its line hands its work to. The kinds are guessed from the words of each line, and what
 * cannot be guessed is a service. The review then has a drawing to ask about at once.
 *
 * The outline is not a language of its own: it is lines of names, read as a tree, and nothing more.
 * What it builds is checked against the schema like any drawing, so a line that says something odd
 * is a service, and the drawing is still valid.
 */

/**
 * The word a name ends on is the thing the name names. When that word says the thing does the work
 * of the system itself, it decides alone, and every other word of the name is only what the thing is
 * for: "Payments service" is ours though it takes payment, "Email worker" ours though it sends email,
 * and a service in front of a vendor's name is still ours to draw. A worker whose name also says when
 * it runs — "Nightly worker" — is a job.
 */
const OUR_HEADS: readonly string[] = ['service', 'api', 'worker', 'server', 'backend', 'handler']

/** The words that say when a worker runs; with one of them in the name, the worker is a job. */
const WHEN_WORDS: readonly string[] = ['cron', 'batch', 'scheduler', 'nightly']

/** Each word of the trade that names a kind, most particular first. */
const WORDS: readonly { kind: string; words: readonly string[] }[] = [
  { kind: 'apiGateway', words: ['api gateway', 'gateway'] },
  { kind: 'loadBalancer', words: ['load balancer', 'balancer', 'edge'] },
  { kind: 'searchIndex', words: ['elasticsearch', 'opensearch', 'search index', 'solr', 'algolia'] },
  { kind: 'identityProvider', words: ['auth0', 'okta', 'cognito', 'keycloak', 'identity provider', 'idp', 'sso'] },
  { kind: 'cdn', words: ['cdn', 'cloudfront', 'akamai', 'fastly'] },
  { kind: 'eventLog', words: ['event log', 'kinesis', 'event store'] },
  { kind: 'fileStore', words: ['file store', 'blob', 'bucket', 'object store', 'files'] },
  { kind: 'database', words: ['database', 'db', 'store', 'postgres', 'mysql', 'sql', 'warehouse', 'dynamodb', 'mongo', 'mongodb', 'cassandra', 'spanner', 'bigquery', 'snowflake'] },
  { kind: 'cache', words: ['cache', 'redis', 'memcache'] },
  { kind: 'queue', words: ['queue', 'events', 'event bus', 'topic', 'kafka', 'sqs', 'pubsub', 'stream'] },
  { kind: 'job', words: ['job', 'cron', 'batch', 'scheduler', 'nightly'] },
  { kind: 'client', words: ['app', 'client', 'browser', 'mobile', 'web', 'dashboard'] },
  { kind: 'user', words: ['user', 'customer', 'person', 'admin', 'team', 'everyone'] },
  // The outside world only when a word says someone else runs it, or a third party by name. The words
  // of what our things carry are not here: nothing of ours is outside for taking payment or email.
  { kind: 'externalSystem', words: ['provider', 'vendor', 'partner', 'third-party', 'third party', 'external', 'stripe', 'twilio', 'sendgrid', 'mailgun', 'paypal', 'adyen'] },
]

/** A keyword of this many letters and more may begin a word: PostgreSQL, queues, databases. A shorter one must be the whole word, or "Approval" would be an app and "Webhook" the browser. */
const MAY_BEGIN = 5

/**
 * The kind of a thing, from the words of its name. What nothing names is a service.
 *
 * The word the name ends on is heard first, and when it says the thing does the work of the system
 * itself, nothing else in the name is asked. After that, a keyword is heard when it is one of the
 * words of the name. A keyword of five letters or more is also heard beginning one, so "PostgreSQL"
 * is a database and "queues" are queues. The letters of a word inside another are not: "Feedback
 * service" holds the letters db, and is not a store.
 */
export function kindOfWord(name: string): string {
  const said = name.toLowerCase()
  const words = said.split(/[^a-z0-9]+/).filter((word) => word !== '')
  const head = words[words.length - 1]
  if (head !== undefined && OUR_HEADS.some((own) => head === own || (own.length >= MAY_BEGIN && head.startsWith(own)))) {
    const runsWhen = head.startsWith('worker') && words.some((own) => WHEN_WORDS.includes(own))
    return runsWhen ? 'job' : 'service'
  }
  for (const { kind, words: named } of WORDS) {
    // A keyword with a space or a mark in it is heard anywhere in the name: "event store". A mark of
    // the hyphen is heard the same way, so "third-party" is heard however the name spells it.
    const held = named.some((word) =>
      /[ -]/.test(word) ? said.includes(word) : words.some((own) => own === word || (word.length >= MAY_BEGIN && own.startsWith(word))),
    )
    if (held) return kind
  }
  return 'service'
}

// Indexed by the destination line so a kind change can regenerate IDs without losing a choice.
export type OutlineInteractions = Readonly<Partial<Record<number, Interaction>>>

export type OutlineOutcome = { ok: true; model: Model } | { ok: false; trouble: string }

/**
 * What the outline names, in the order its lines say it: the name, how deep the line sits, and the
 * kind guessed for the name. The describe sheet shows this before anything is drawn, so every guess
 * can be looked at and changed while it is still only words.
 */
export function outlineKinds(text: string): { name: string; kind: string; depth: number }[] {
  return text
    .split('\n')
    .map((line) => ({ line, said: nameOf(line) }))
    .filter(({ said }) => said !== '')
    .map(({ line, said }) => ({ name: said, kind: kindOfWord(said), depth: depthOf(line) }))
}

/** How deep a line is: two spaces, or a tab, or a mark of the list, each one step. */
function depthOf(line: string): number {
  const stripped = line.replace(/^[\t ]+/, (lead) => lead.replace(/ {2}/g, '\t'))
  return (stripped.match(/^\t+/)?.[0].length ?? 0) + (/^\s*[-*•]\s*/.test(line) ? 1 : 0)
}

/** The name a line carries, without its depth or its mark of the list. */
function nameOf(line: string): string {
  return line.replace(/^[\t ]*/, '').replace(/^[-*•]\s*/, '').trim()
}

/**
 * Builds the drawing the outline says, with a kind guessed for every name. A kind the person has
 * already confirmed for a line is not guessed again: `overrides` says one kind per line of the
 * outline, in the order the lines stand, and where it says nothing — empty, or not said at all —
 * the guess stands.
 */
export function systemFromOutline(text: string, packs: readonly PackManifest[], overrides: readonly string[] = [], interactions: OutlineInteractions = {}): OutlineOutcome {
  const lines = text
    .split('\n')
    .map((line) => ({ line, said: nameOf(line) }))
    .filter(({ said }) => said !== '')

  if (lines.length === 0) return { ok: false, trouble: 'The outline says nothing yet. Write one thing a line, and put what it hands its work to on a deeper line.' }

  const nodes: ModelNode[] = []
  const edges: ModelEdge[] = []
  // The last thing said at each depth: a deeper line hands its work to the line above it.
  const stack: { depth: number; id: string; name: string; type: string }[] = []

  lines.forEach(({ line, said }, at) => {
    const depth = depthOf(line)
    const kind = overrides[at] || kindOfWord(said)
    // The ids come from the same table the rest of the app reads, so a kind that extends another
    // borrows its prefix, the way the palette does: a gateway is a service to the ids.
    const id = nextId({ ...emptyModelish(nodes, edges) }, idPrefix(packs, kind))
    const taken = new Set(nodes.map((n) => n.name))
    let name = said
    let withNumber = 2
    while (taken.has(name)) name = `${said} (${withNumber++})`
    // The kind is a guess from the words unless the person chose it in the sheet; a guess is recorded
    // as inferred, so the review asks for it to be confirmed before trusting it.
    const evidence: EvidenceRecord = overrides[at]
      ? { type: { origin: 'human', tool: OUTLINE_SOURCE } }
      : { '': { origin: 'inferred', tool: OUTLINE_SOURCE } }
    nodes.push({ id, type: kind, name, props: {}, evidence })
    const above = [...stack].reverse().find((one) => one.depth < depth)
    // A line says of its two ends what a line drawn by hand between the same kinds would say:
    // a queue is sent to, a cache read from, and a store left for the person to decide.
    if (above) {
      const suggested = freshConnectionProps(packs, above.type, kind)
      const interaction = interactions[at]
      const props = interaction ? withCall({ ...suggested, interaction }) : suggested
      edges.push({ id: `${above.id}->${id}`, from: above.id, to: id, props })
    }
    stack.push({ depth, id, name, type: kind })
  })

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
