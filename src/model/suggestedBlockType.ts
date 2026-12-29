import { isKindOf } from '../packs/resolve.ts'
import type { PackManifest, PaletteEntry } from '../packs/types.ts'
import type { ModelEdge } from './types.ts'

export type TypeHint = {
  confidence: 'high' | 'medium'
  choices: readonly PaletteEntry[]
}
type Context = { id: string; edges: readonly ModelEdge[] }

// Unlike importing an outline, drawing a block never requires guessing a default type.
// Explicit roles are stronger than the technology being used: "Redis Queue" is a queue.
const roles: Readonly<Record<string, string>> = {
  service: 'service', api: 'service', backend: 'service', database: 'database', db: 'database',
  cache: 'cache', queue: 'queue', job: 'job', cdn: 'cdn', app: 'client', client: 'client',
  'api gateway': 'apiGateway', 'load balancer': 'loadBalancer', 'search index': 'searchIndex',
  'event log': 'eventLog', 'event store': 'eventLog', 'file store': 'fileStore', 'object store': 'fileStore',
  'identity provider': 'identityProvider', 'external system': 'externalSystem', 'client app': 'client',
  'software system': 'softwareSystem', 'sql server': 'database',
}

const technologies: Readonly<Record<string, string>> = {
  postgres: 'database', postgresql: 'database', mysql: 'database', sqlite: 'database',
  mariadb: 'database', mongodb: 'database', dynamodb: 'database', cassandra: 'database',
  elasticsearch: 'searchIndex', opensearch: 'searchIndex', solr: 'searchIndex',
  auth0: 'identityProvider', okta: 'identityProvider', keycloak: 'identityProvider',
  cloudfront: 'cdn', memcached: 'cache', sqs: 'queue', rabbitmq: 'queue',
}

const ambiguous: Readonly<Record<string, readonly string[]>> = {
  redis: ['cache', 'database'], kafka: ['eventLog', 'queue'], topic: ['eventLog', 'queue'],
  gateway: ['apiGateway', 'externalSystem'], worker: ['service', 'job'], cron: ['job'],
  stripe: ['externalSystem'], twilio: ['externalSystem'], paypal: ['externalSystem'],
}

function words(name: string) {
  return name.normalize('NFKC').replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2')
    .replace(/(\p{Lu})(\p{Lu}\p{Ll})/gu, '$1 $2').toLowerCase()
    .match(/[\p{L}\p{N}]+/gu) ?? []
}

function lookup<T>(table: Readonly<Record<string, T>>, key: string): T | undefined {
  return Object.hasOwn(table, key) ? table[key] : undefined
}

// Only stated interactions provide context. The default call and the mere presence of
// a connection tell us nothing. "Takes" runs from the message source to its consumer.
function connectionChoices({ id, edges }: Context): string[] | undefined {
  let storage = false
  let messaging = false
  let sql = false
  for (const edge of edges) {
    const { interaction, protocol } = edge.props
    if (edge.to === id) {
      if (interaction === 'reads' || interaction === 'writes' || interaction === 'read-write') storage = true
      if (protocol === 'sql') sql = true
      if (interaction === 'sends') messaging = true
    }
    if (edge.from === id && interaction === 'takes') messaging = true
  }
  if (messaging && (storage || sql)) return []
  if (sql) return ['database']
  if (storage) return ['database', 'fileStore', 'cache']
  if (messaging) return ['queue', 'eventLog']
  return undefined
}

/** Low confidence, unavailable types and conflicting evidence all produce no hint. */
export function suggestedBlockType(name: string, packs: readonly PackManifest[], context?: Context): TypeHint | undefined {
  const tokens = words(name)
  if (!tokens.length) return
  const related = context && connectionChoices(context)
  const entries = packs.flatMap(pack => pack.palette ?? [])
  const available = entries.filter(entry => !entry.baseOnly && !['group', 'note', 'unclassified'].includes(entry.type))
  const hint = (confidence: TypeHint['confidence'], types: readonly string[]): TypeHint | undefined => {
    const choices = types.flatMap(type => {
      if (related && !related.some(base => isKindOf(packs, type, base))) return []
      const matches = available.filter(entry => entry.type === type)
      return matches.length === 1 ? matches : []
    })
    return choices.length ? { confidence, choices: choices.slice(0, 2) } : undefined
  }

  // Compare visible labels, never vendor-specific internal IDs shared by unrelated packs.
  const normalized = tokens.join(' ')
  const exact = available.filter(entry => words(entry.label).join(' ') === normalized)
  if (exact.length) return exact.length === 1 ? hint('high', [exact[0]!.type]) : undefined

  // A list of alternatives is not a role suffix. Keep the manual picker available.
  if (/[/|]|\b(?:or|vs)\b/i.test(name)) return
  const last = tokens.at(-1)!
  const phrase = tokens.length > 1 ? lookup(roles, tokens.slice(-2).join(' ')) : undefined
  const role = phrase ?? lookup(roles, last)
  if (role) {
    const preceding = tokens.slice(0, phrase ? -2 : -1)
    for (const [index, word] of preceding.entries()) {
      const other = lookup(roles, word) ?? lookup(roles, preceding.slice(index, index + 2).join(' '))
      if (other && other !== role) return
    }
    return hint('high', [role])
  }

  // Retain product names like OpenSearch or PostgreSQL across case boundaries.
  const products = name.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []
  const product = products.at(-1)!
  const tech = lookup(technologies, product) ?? lookup(technologies, last)
  const possible = lookup(ambiguous, product) ?? lookup(ambiguous, last)
  if ((tech || possible) && products.slice(0, -1).some(word =>
    lookup(technologies, word) || lookup(ambiguous, word) || lookup(roles, word))) return
  if (tech) return hint('high', [tech])

  return hint('medium', possible ?? related ?? [])
}
